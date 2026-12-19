import {
  RAISED_READER_LIMITS,
  raisedShapesData,
  type RAISED_SHAPES,
} from '@/agent/contract/raisedShapes';
import type { RaisedShapeSummary, RaisedShapesData } from '@/agent/contract/raisedShapes';
import { DEFAULT_GROUP_OP, isRaisedShapeKind } from '@/shared/types/bin';
import type { BinParams, Cutout, GroupOp } from '@/shared/types/bin';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { hasCutSize, subtractFront, unitCopies } from '@/shared/utils/cutoutCutPlan';
import type { CutoutCutUnit } from '@/shared/utils/cutoutCutPlan';
import { cutoutEntryProfile, entryChamferWidth, entryEdgeStations } from '@/shared/utils/cutoutFit';
import { cutoutOutlineRing, ringBounds } from '@/shared/utils/cutoutOutline';
import { resolveScoop } from '@/shared/utils/cutoutScoopHelpers';
import { hasAnyFloorRaise } from '@/shared/utils/floorRaisePlan';
import {
  RAISED_ROOT_OVERLAP_MM,
  floorRaiseGrid,
  raiseUnder,
  raisedBuildList,
  raisedBuildUnits,
} from '@/shared/utils/raisedBuildPlan';
import type { FloorRaiseGrid } from '@/shared/utils/raisedBuildPlan';
import {
  floorPatternShutsRaisedShapes,
  raisedShapeMaxHeightMm,
  raisedShapesFloor,
} from '@/shared/utils/raisedShapes';
import { isSlottedBody } from '@/shared/utils/slotFreeWalls';

type RaisedShape = (typeof RAISED_SHAPES)[number];
type Raisable = Cutout & { readonly shape: RaisedShape };

const bounded = (value: number, lo: number, hi: number): number =>
  Number.isFinite(value) ? Math.min(hi, Math.max(lo, value)) : lo;
const mm = (value: number | undefined): number => bounded(value ?? 0, 0, 10_000);
const at = (value: number): number => bounded(value, -10_000, 10_000);
const turn = (value: number): number => {
  const degrees = Number.isFinite(value) ? value % 360 : 0;
  return degrees < 0 ? degrees + 360 : degrees;
};

type Facts = Pick<
  RaisedShapeSummary,
  'height' | 'heightMin' | 'floor' | 'topRound' | 'flare' | 'groupOp' | 'front' | 'repeat'
>;

function summaryOf(copy: Raisable, facts: Facts): RaisedShapeSummary {
  return {
    id: copy.id.slice(0, 64),
    shape: copy.shape,
    x: at(copy.x),
    y: at(copy.y),
    width: mm(copy.width),
    depth: mm(copy.depth),
    rotation: turn(copy.rotation),
    height: mm(facts.height),
    heightMin: facts.heightMin === null ? null : mm(facts.heightMin),
    floor: facts.floor === null ? null : mm(facts.floor),
    topRound: mm(facts.topRound),
    flare: mm(facts.flare),
    hidden: copy.hidden === true,
    group: typeof copy.groupId === 'string' ? copy.groupId.slice(0, 64) : null,
    groupOp: facts.groupOp,
    front: facts.front,
    repeat: facts.repeat,
  };
}

const raisable = (c: Cutout): c is Raisable => isRaisedShapeKind(c.shape);

const repeatOf = (index: number, of: number): RaisedShapeSummary['repeat'] =>
  of > 1 ? { index: index + 1, of } : null;

// A damaged repeat reads as the one stored shape, so the read still lists it.
function copiesOf(shape: Raisable): Raisable[] {
  try {
    return expandCutoutArray(shape).filter(raisable);
  } catch {
    return [shape];
  }
}

function storedShapes(shape: Raisable): RaisedShapeSummary[] {
  const copies = copiesOf(shape);
  return copies.map((copy, i) =>
    summaryOf(
      { ...copy, id: shape.id },
      {
        height: mm(copy.cutDepth),
        heightMin: null,
        floor: null,
        topRound: Math.max(mm(copy.scoopRadiusW), mm(copy.scoopRadiusD)),
        flare: mm(copy.chamferWidth),
        groupOp: typeof copy.groupId === 'string' ? (copy.groupOp ?? DEFAULT_GROUP_OP) : null,
        front: false,
        repeat: repeatOf(i, copies.length),
      }
    )
  );
}

interface Frame {
  readonly room: number;
  readonly grid: FloorRaiseGrid | undefined;
  readonly innerW: number;
  readonly innerD: number;
}

function floorsUnder(frame: Frame, copy: readonly Cutout[]): { lo: number; hi: number } {
  if (!frame.grid) return { lo: 0, hi: 0 };
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const member of copy) {
    const ring = hasCutSize(member) ? cutoutOutlineRing(member) : null;
    if (!ring) continue;
    const b = ringBounds(ring);
    xMin = Math.min(xMin, b.minX);
    xMax = Math.max(xMax, b.maxX);
    yMin = Math.min(yMin, b.minY);
    yMax = Math.max(yMax, b.maxY);
  }
  if (!(xMax >= xMin && yMax >= yMin)) return { lo: 0, hi: 0 };
  // The grid is on the cavity-centred frame, and the shapes on the front-left corner.
  const box = {
    xMin: xMin - frame.innerW / 2,
    xMax: xMax - frame.innerW / 2,
    yMin: yMin - frame.innerD / 2,
    yMax: yMax - frame.innerD / 2,
  };
  return { lo: raiseUnder(frame.grid, box, Math.min), hi: raiseUnder(frame.grid, box, Math.max) };
}

// An edge that one shape owns follows its edge flags; where two shapes of a union join, the larger radius rounds it.
function roundOf(c: Cutout, depth: number, op: GroupOp | null): number {
  if (op !== null && op !== 'union') return 0;
  const { w, d, edges } = resolveScoop(c, depth);
  const across = edges.left || edges.right ? w : 0;
  const along = edges.front || edges.back ? d : 0;
  return Math.max(across, along);
}

/** The flare's width where it meets the floor, on the entry profile that the worker lofts. */
function flareAtFloor(c: Cutout, depth: number): number {
  const edge = entryChamferWidth({ ...c, cutDepth: depth });
  if (!(edge > RAISED_ROOT_OVERLAP_MM)) return 0;
  // The edge runs from its foot on the post to its mouth at the root, the overlap under the floor.
  const rise = 1 - RAISED_ROOT_OVERLAP_MM / edge;
  const stations = entryEdgeStations(cutoutEntryProfile(c));
  let grow = 1;
  for (let k = 1; k < stations.length; k++) {
    const a = stations[k - 1];
    const b = stations[k];
    if (rise <= b.rise) {
      grow = a.grow + ((rise - a.rise) / (b.rise - a.rise)) * (b.grow - a.grow);
      break;
    }
  }
  return Math.round(edge * grow * 1000) / 1000;
}

/**
 * One unit of the worker's build list, copy by copy. The worker caps every
 * member and copy of a unit at the room above its highest floor, which it
 * measures on the solids after the boolean. Those match the shapes' own bounds
 * for a single shape, and for a group over one floor height only.
 */
function unitShapes(unit: Cutout[], frame: Frame): RaisedShapeSummary[] {
  const first = unit[0];
  const cut: CutoutCutUnit =
    first.groupId === null
      ? { kind: 'single', cutout: first, through: false }
      : {
          kind: 'group',
          groupId: first.groupId,
          members: unit,
          op: first.groupOp ?? DEFAULT_GROUP_OP,
        };
  let copies: Cutout[][];
  try {
    copies = unitCopies(cut);
  } catch {
    copies = [unit];
  }
  const op = cut.kind === 'group' ? cut.op : null;
  const front = cut.kind === 'group' ? subtractFront(cut) : null;
  const floors = copies.map((copy) => floorsUnder(frame, copy));
  const exact = cut.kind === 'single' || floors.every(({ lo, hi }) => lo === hi);
  const highest = Math.max(0, ...floors.map(({ lo }) => lo));
  const worst = exact ? highest : Math.max(0, ...floors.map(({ hi }) => hi));
  const heightOf = (c: Cutout): number =>
    Math.min(c.cutDepth - RAISED_ROOT_OVERLAP_MM, frame.room - highest);
  // A union group rounds at the top of its shortest shapes only.
  const shortest = Math.min(...unit.filter(hasCutSize).map(heightOf));
  return copies.flatMap((copy, i) =>
    copy.filter(raisable).map((placed, j) => {
      const sized = hasCutSize(placed);
      const height = sized ? heightOf(placed) : 0;
      const depth = height + RAISED_ROOT_OVERLAP_MM;
      const rounds = sized && height <= shortest + 1e-6;
      return summaryOf(
        { ...placed, id: unit[j].id },
        {
          height,
          heightMin:
            exact || !sized
              ? null
              : Math.min(placed.cutDepth - RAISED_ROOT_OVERLAP_MM, frame.room - worst),
          floor: exact && sized ? floors[i].lo : null,
          topRound: rounds ? roundOf(placed, depth, op) : 0,
          flare: sized ? flareAtFloor(placed, depth) : 0,
          groupOp: op,
          front: front !== null && unit[j] === front,
          repeat: repeatOf(i, copies.length),
        }
      );
    })
  );
}

// A change names a shape by its id, so each stored shape keeps its first copy in the read
// before the later copies of a long repeat take the room.
function listedFirst(summaries: readonly RaisedShapeSummary[]): RaisedShapeSummary[] {
  const first = (s: RaisedShapeSummary): boolean => s.repeat === null || s.repeat.index === 1;
  const kept = new Set<number>();
  for (const firsts of [true, false]) {
    summaries.forEach((s, i) => {
      if (kept.size < RAISED_READER_LIMITS.SHAPES && first(s) === firsts) kept.add(i);
    });
  }
  return summaries.filter((_, i) => kept.has(i));
}

/**
 * The raised shapes of a bin for read_my_cutouts, as the worker builds them,
 * with each copy of a repeat. Undefined for a bin that neither stands them
 * nor stores any.
 */
export function readRaisedShapes(
  params: BinParams,
  isCutout: (value: unknown) => value is Cutout
): RaisedShapesData | undefined {
  const stored = Array.isArray(params.raisedShapes) ? params.raisedShapes : [];
  const shapes = stored
    .filter(isCutout)
    .filter(raisable)
    .map((c) => ({ ...c, groupId: typeof c.groupId === 'string' ? c.groupId : null }));
  let stand: boolean;
  let frame: Frame;
  try {
    stand = raisedShapesFloor(params) && !floorPatternShutsRaisedShapes(params);
    const room = raisedShapeMaxHeightMm(params);
    const { innerW, innerD } = cutoutInterior(params);
    // The floor-raise feature does not support a cell mask, so a custom footprint builds no raised floor.
    const slabs =
      stand &&
      !isPartialMask(params.cellMask) &&
      !isSlottedBody(params) &&
      hasAnyFloorRaise(params);
    const grid = slabs ? floorRaiseGrid(params, innerW, innerD, 0, room) : undefined;
    frame = { room: mm(room), grid, innerW, innerD };
  } catch {
    // Settings that the rules cannot read say nothing of raised shapes, and the pockets still read.
    return undefined;
  }
  if (!stand && shapes.length === 0) return undefined;
  try {
    const data = raisedRead(shapes, stand, frame);
    // A damaged record, such as a group operation that the worker cannot build, must not reject the pockets' read.
    return raisedShapesData.safeParse(data).success ? data : undefined;
  } catch {
    return undefined;
  }
}

function raisedRead(shapes: Raisable[], stand: boolean, frame: Frame): RaisedShapesData {
  const builtOf = new Map<Cutout, Cutout>();
  for (const shape of stand ? shapes : []) {
    const built = raisedBuildList([shape], { floorZ: 0, ceilingZ: frame.room }).at(0);
    if (built) builtOf.set(shape, built);
  }
  const unitOf = new Map<Cutout, Cutout[]>();
  for (const unit of raisedBuildUnits([...builtOf.values()])) {
    for (const member of unit) unitOf.set(member, unit);
  }
  const listed = new Set<Cutout[]>();
  const summaries = shapes.flatMap((shape) => {
    const built = builtOf.get(shape);
    const unit = built === undefined ? undefined : unitOf.get(built);
    if (unit === undefined) return storedShapes(shape);
    if (listed.has(unit)) return [];
    listed.add(unit);
    return unitShapes(unit, frame);
  });
  return {
    stand,
    maxHeightMm: frame.room,
    total: Math.min(summaries.length, 100_000),
    shapes: listedFirst(summaries),
  };
}
