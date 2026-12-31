import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants';
import type { LayoutPrintBed } from '@/features/bin-designer/hooks/useLayoutPrintBed';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import { solidFillOffsetMm } from '@/shared/utils/cutoutFill';
import { binBedFit, binNeedsSplit } from '@/shared/utils/binSplitFit';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import type { OutlineBounds } from '@/shared/utils/cutoutOutline';
import { partsOf } from '@/features/bin-designer/utils/toolSetMembership';
import type { GeneratedToolSet } from '@/shared/toolSets/generateToolSet';
import { shiftCutout, TOOL_SET_ENTRY_MM } from '@/shared/toolSets/generateToolSet';
import type { BinCost, Size } from '@/shared/toolSets/uprightLayout';
import { getRotatedBounds } from '../geometryCore';
import { computeGrowToFit, growToReach } from '../growBinToFit';
import { getOffBoardCutoutIds, OFF_BOARD_EPSILON } from '../offBoardCutouts';
import { binBoard, maskNotches } from '../packIntoBin';
import { MIN_MATERIAL_MM } from '../pocketChecks';

/** Room between a set and the bin wall or the bin's other pockets. */
const SET_MARGIN_MM = 3;
/** Plastic kept under the deepest pocket, above the bin's own floor. */
const MIN_FLOOR_UNDER_MM = 1;
/** Kept around a round hole's cut: its lead-in and the thinnest wall that prints. */
const HOLE_EDGE_MM = TOOL_SET_ENTRY_MM + MIN_MATERIAL_MM;
/**
 * The window looks for a place on each change, so past this many boxes each
 * repeat counts as one block, and past this many blocks they all do.
 */
const MAX_BOXES = 200;
/** More than the cells of any bin, so how a bin fits the bed comes before its size. */
const OFF_BED_COST = 1e6;

// The generator writes each coordinate to 0.01 mm. An offset on that grain moves
// every point by the same amount, so a design link can find the offset again.
const toGrain = (mm: number): number => Math.round(mm * 100) / 100;

export interface ToolSetPlacement {
  /** Where the set's origin goes on the board. */
  readonly dx: number;
  readonly dy: number;
  /** The bin size to grow to first, when the set needs more room. */
  readonly size: Size | null;
  /** The height to raise the bin to, when the deepest pocket needs it. */
  readonly height: number | null;
}

/** How a bin may grow for a set. */
export interface GrowRules extends LayoutPrintBed {
  readonly halfGridMode: boolean;
}

const isHole = (c: Cutout): boolean => c.shape === 'circle';
const holeEdge = (c: Cutout): number => (isHole(c) ? HOLE_EDGE_MM : 0);
/** A pocket's lead-in, for a set of round holes: those keep a full wall to it. */
const entryBeside =
  (set: GeneratedToolSet) =>
  (c: Cutout): number =>
    set.cutouts.some(isHole) ? (c.chamferWidth ?? 0) : 0;

/** The same for a rebuilt set, where the hole of another set keeps its full wall too. */
const edgeBeside =
  (set: GeneratedToolSet) =>
  (c: Cutout): number =>
    !set.cutouts.some(isHole) && isHole(c) && c.toolSetPart !== undefined
      ? HOLE_EDGE_MM + TOOL_SET_ENTRY_MM
      : entryBeside(set)(c);

/** A round hole with the wall that it needs, for the checks that read a cutout's own box. */
function withHoleEdge(c: Cutout): Cutout {
  if (!isHole(c)) return c;
  const pad = (c.clearance ?? 0) + HOLE_EDGE_MM;
  const [width, depth] = [c.width + 2 * pad, c.depth + 2 * pad];
  return { ...c, x: c.x - pad, y: c.y - pad, width, depth };
}

/** Every copy a cutout cuts, as boxes grown by its clearance and by `extra`. */
export function cutBoxes(
  cutouts: readonly Cutout[],
  extra: (c: Cutout) => number = () => 0
): OutlineBounds[] {
  return cutouts.flatMap((c) =>
    expandCutoutArray(c).map((copy) => {
      const b = getRotatedBounds(copy);
      const pad = (c.clearance ?? 0) + extra(c);
      return { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
    })
  );
}

export function boxesOverlap(a: OutlineBounds, b: OutlineBounds, gap: number): boolean {
  return (
    a.minX < b.maxX + gap && b.minX < a.maxX + gap && a.minY < b.maxY + gap && b.minY < a.maxY + gap
  );
}

function fillDepth(params: BinParams): number {
  return binDimensions(params).wallHeight - solidFillOffsetMm(params);
}

/**
 * The lowest height, in height units, whose fill holds a pocket `cutMm` deep
 * with the fill's top recess kept as it is; null when the fill already does,
 * and undefined when no height up to the maximum does.
 */
function heightFor(params: BinParams, cutMm: number): number | null | undefined {
  const needed = cutMm + MIN_FLOOR_UNDER_MM;
  if (fillDepth(params) >= needed) return null;
  for (let h = Math.ceil(params.height); h <= DESIGNER_CONSTRAINTS.MAX_HEIGHT; h++) {
    if (fillDepth({ ...params, height: h }) >= needed) return h;
  }
  return undefined;
}

/** Whether every cut of the set, moved to (dx, dy), lands on the bin's real floor. */
function landsOnFloor(params: BinParams, set: GeneratedToolSet, dx: number, dy: number): boolean {
  const placed = set.cutouts.map((c) => withHoleEdge(shiftCutout(c, dx, dy)));
  return getOffBoardCutoutIds(placed, binBoard(params)).size === 0;
}

/** How a bin lies on the bed. Read with splitting on: with it off, an overrun does not show. */
export function onBed(params: BinParams, bed: LayoutPrintBed): 'flat' | 'diagonal' | 'overruns' {
  const bin = { ...params, splitToFitBed: undefined };
  const fit = binBedFit(bin, bed.printBedSize, bed.printBedDepth);
  if (binNeedsSplit(bin, fit)) return 'overruns';
  return fit.diagonal ? 'diagonal' : 'flat';
}

const BED_RANK = { flat: 0, diagonal: 1, overruns: 2 } as const;

/** 0 when the bin keeps its size, else its cells: on the bed first, and of equals the squarest. */
function growCost(params: BinParams, size: Size | null, rules: GrowRules): number {
  if (size === null) return 0;
  const { width, depth } = size;
  const rank = BED_RANK[onBed({ ...params, width, depth }, rules)];
  return rank * OFF_BED_COST + width * depth + Math.abs(width - depth) / 1000;
}

const around = (boxes: readonly OutlineBounds[]): OutlineBounds => ({
  minX: Math.min(...boxes.map((b) => b.minX)),
  minY: Math.min(...boxes.map((b) => b.minY)),
  maxX: Math.max(...boxes.map((b) => b.maxX)),
  maxY: Math.max(...boxes.map((b) => b.maxY)),
});

function takenBoxes(
  others: readonly Cutout[],
  extra: (c: Cutout) => number
): readonly OutlineBounds[] {
  const byCutout = others.filter((c) => c.hidden !== true).map((c) => cutBoxes([c], extra));
  const copies = byCutout.flat();
  if (copies.length <= MAX_BOXES) return copies;
  const blocks = byCutout.map(around);
  return blocks.length <= MAX_BOXES ? blocks : [around(blocks)];
}

interface Spot extends Pick<ToolSetPlacement, 'dx' | 'dy' | 'size'> {
  readonly cost: number;
}

/**
 * The places for a set of a size, the cheapest first and then from the front.
 * Pushed to the front and to the left, a set stops at the margin or at a taken
 * box, so the back edge of each box is the only place to look behind it.
 */
function spotFinder(
  params: BinParams,
  others: readonly Cutout[],
  extra: (c: Cutout) => number,
  rules: GrowRules
): (set: Size) => Spot[] {
  const { innerW, innerD } = cutoutInterior(params);
  const notches = params.cellMask ? maskNotches(params.cellMask, innerW, innerD) : [];
  const taken = [...takenBoxes(others, extra), ...notches].sort((a, b) => a.minX - b.minX);
  const fronts = [...new Set([SET_MARGIN_MM, ...taken.map((b) => toGrain(b.maxY + SET_MARGIN_MM))])]
    .filter((dy) => dy >= SET_MARGIN_MM)
    .sort((a, b) => a - b);

  const gap = SET_MARGIN_MM - OFF_BOARD_EPSILON;
  return ({ width, depth }) => {
    const spots: Spot[] = [];
    let narrowest = Infinity;
    for (const dy of fronts) {
      let dx = SET_MARGIN_MM;
      for (const b of taken) {
        const beside = b.maxY + gap <= dy || b.minY - gap >= dy + depth;
        if (beside || b.maxX + gap <= dx) continue;
        if (b.minX - gap >= dx + width) break;
        dx = toGrain(b.maxX + SET_MARGIN_MM);
      }
      // Farther back and no farther left, it can only need the same bin or a larger one.
      if (dx >= narrowest) continue;
      narrowest = dx;
      const reach = [dx + width + SET_MARGIN_MM, dy + depth + SET_MARGIN_MM] as const;
      const size = growToReach(params, ...reach, rules.halfGridMode);
      const holds =
        size !== null ||
        (reach[0] <= innerW + OFF_BOARD_EPSILON && reach[1] <= innerD + OFF_BOARD_EPSILON);
      spots.push({ dx, dy, size, cost: holds ? growCost(params, size, rules) : Infinity });
    }
    return spots.sort((a, b) => (a.cost === b.cost ? 0 : a.cost - b.cost));
  };
}

/** What each layout of a set of round holes costs the open bin, beside its `others`. */
export function openBinCost(
  params: BinParams,
  others: readonly Cutout[],
  rules: GrowRules
): BinCost {
  const spotsFor = spotFinder(params, others, (c) => c.chamferWidth ?? 0, rules);
  return (set) => spotsFor(set).at(0)?.cost ?? Infinity;
}

/**
 * Where a new set goes and how the bin grows for it, or null when no size the
 * bin can take holds it. The set goes to the first free place from the front
 * left, and the bin grows only when it has none, by as few cells as it can. In
 * an empty bin the set is centred.
 */
export function planToolSetPlacement(
  params: BinParams,
  set: GeneratedToolSet,
  rules: GrowRules
): ToolSetPlacement | null {
  const height = heightFor(params, set.deepestCutMm);
  if (height === undefined) return null;
  const spots = spotFinder(params, params.cutouts, entryBeside(set), rules)(set);
  const grown = (size: Size | null): BinParams => (size ? { ...params, ...size } : params);
  const size = spots.at(0)?.size ?? null;
  if (params.cutouts.every((c) => c.hidden === true)) {
    const board = cutoutInterior(grown(size));
    const dx = toGrain(Math.max(0, (board.innerW - set.width) / 2));
    const dy = toGrain(Math.max(0, (board.innerD - set.depth) / 2));
    if (landsOnFloor(grown(size), set, dx, dy)) return { dx, dy, size, height };
  }
  const spot = spots.find((s) => landsOnFloor(grown(s.size), set, s.dx, s.dy));
  return spot ? { dx: spot.dx, dy: spot.dy, size: spot.size, height } : null;
}

/** The corner a rebuilt set keeps: where the old one's cut began. */
function anchorOf(members: readonly Cutout[]): { x: number; y: number } {
  let x = Infinity;
  let y = Infinity;
  for (const c of members) {
    const b = getRotatedBounds(c);
    x = Math.min(x, b.minX - (c.clearance ?? 0));
    y = Math.min(y, b.minY - (c.clearance ?? 0));
  }
  return { x: Math.max(0, x), y: Math.max(0, y) };
}

/**
 * Where a rebuilt set goes: where the old one began, unless the new sizes would
 * run into other pockets or off the floor, or grow the bin more there than
 * elsewhere; then where a new set would go. Null when neither holds it.
 */
export function planToolSetRebuild(
  params: BinParams,
  setId: string,
  set: GeneratedToolSet,
  rules: GrowRules
): ToolSetPlacement | null {
  const members = partsOf(params.cutouts, setId, params.cutoutToolSets);
  const kept = params.cutouts.filter((c) => !members.includes(c));
  const keptParams = { ...params, cutouts: kept };
  const elsewhere = planToolSetPlacement(keptParams, set, rules);
  const height = heightFor(keptParams, set.deepestCutMm);
  if (members.length === 0 || height === undefined) return elsewhere;
  const { x, y } = anchorOf(members);
  const atAnchor = set.cutouts.map((c) => shiftCutout(c, x, y));
  const setBoxes = cutBoxes(atAnchor, holeEdge);
  const keptBoxes = cutBoxes(
    kept.filter((c) => c.hidden !== true),
    edgeBeside(set)
  );
  const clashes = setBoxes.some((a) => keptBoxes.some((b) => boxesOverlap(a, b, 0)));
  const size = computeGrowToFit(keptParams, atAnchor.map(withHoleEdge), rules.halfGridMode);
  const grown = size ? { ...keptParams, ...size } : keptParams;
  const stays =
    !clashes &&
    landsOnFloor(grown, set, x, y) &&
    (elsewhere === null ||
      growCost(params, size, rules) <= growCost(params, elsewhere.size, rules));
  return stays ? { dx: x, dy: y, size, height } : elsewhere;
}
