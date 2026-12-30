import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import type { OutlineBounds } from '@/shared/utils/cutoutOutline';
import { partsOf } from '@/features/bin-designer/utils/toolSetMembership';
import type { GeneratedToolSet } from '@/shared/toolSets/generateToolSet';
import { shiftCutout, TOOL_SET_ENTRY_MM } from '@/shared/toolSets/generateToolSet';
import type { OpenBin } from '@/shared/toolSets/uprightLayout';
import { getRotatedBounds } from '../geometryCore';
import { computeGrowToFit } from '../growBinToFit';
import { getOffBoardCutoutIds } from '../offBoardCutouts';
import { binBoard } from '../packIntoBin';
import { MIN_MATERIAL_MM } from '../pocketChecks';

/** Room between a set and the bin wall or the bin's other pockets. */
const SET_MARGIN_MM = 3;
/** Plastic kept under the deepest pocket, above the bin's own floor. */
const MIN_FLOOR_UNDER_MM = 1;
/** Kept around a round hole's cut: its lead-in and the thinnest wall that prints. */
const HOLE_EDGE_MM = TOOL_SET_ENTRY_MM + MIN_MATERIAL_MM;

// The generator writes each coordinate to 0.01 mm. An offset on that grain moves
// every point by the same amount, so a design link can find the offset again.
const toGrain = (mm: number): number => Math.round(mm * 100) / 100;

export interface ToolSetPlacement {
  /** Where the set's origin goes on the board. */
  readonly dx: number;
  readonly dy: number;
  /** The bin size to grow to first, when the set needs more room. */
  readonly size: { readonly width: number; readonly depth: number } | null;
  /** The height to raise the bin to, when the deepest pocket needs it. */
  readonly height: number | null;
}

/** A plain box standing in for the room a set needs, for sizing the bin. */
function envelope(width: number, depth: number): Cutout {
  return {
    id: 'tool-set-envelope',
    shape: 'rectangle',
    x: 0,
    y: 0,
    width,
    depth,
    cutDepth: 1,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
  };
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
  return binDimensions(params).wallHeight - params.cutoutConfig.topOffset;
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

/** The bin as a set's layout reads it. Beside other pockets it has no open room to fill. */
export function openBin(params: BinParams, others: readonly Cutout[]): OpenBin {
  const { innerW, innerD } = cutoutInterior(params);
  return {
    cellMm: { width: params.gridUnitMm, depth: params.gridUnitMmY ?? params.gridUnitMm },
    room: others.some((c) => c.hidden !== true)
      ? null
      : { width: innerW - 2 * SET_MARGIN_MM, depth: innerD - 2 * SET_MARGIN_MM },
  };
}

/**
 * Where a new set goes and how the bin grows for it, or null when no size the
 * bin can take holds it. An empty bin is sized to the set and the set is
 * centred. With pockets already there, the set goes to their right, or behind
 * them when the bin cannot grow that wide.
 */
export function planToolSetPlacement(
  params: BinParams,
  set: GeneratedToolSet,
  halfGridMode: boolean
): ToolSetPlacement | null {
  const height = heightFor(params, set.deepestCutMm);
  if (height === undefined) return null;
  const existing = params.cutouts.filter((c) => c.hidden !== true);

  if (existing.length === 0) {
    const room = envelope(set.width + 2 * SET_MARGIN_MM, set.depth + 2 * SET_MARGIN_MM);
    const size = computeGrowToFit(params, [room], halfGridMode);
    const grown = size ? { ...params, ...size } : params;
    const board = cutoutInterior(grown);
    const dx = toGrain(Math.max(0, (board.innerW - set.width) / 2));
    const dy = toGrain(Math.max(0, (board.innerD - set.depth) / 2));
    return landsOnFloor(grown, set, dx, dy) ? { dx, dy, size, height } : null;
  }

  const taken = cutBoxes(existing, entryBeside(set));
  const maxX = Math.max(...taken.map((b) => b.maxX));
  const minY = Math.min(...taken.map((b) => b.minY));
  const maxY = Math.max(...taken.map((b) => b.maxY));
  const spots = [
    { dx: toGrain(maxX + SET_MARGIN_MM), dy: toGrain(Math.max(SET_MARGIN_MM, minY)) },
    { dx: SET_MARGIN_MM, dy: toGrain(maxY + SET_MARGIN_MM) },
  ];
  for (const spot of spots) {
    const room = envelope(spot.dx + set.width + SET_MARGIN_MM, spot.dy + set.depth + SET_MARGIN_MM);
    const size = computeGrowToFit(params, [...existing, room], halfGridMode);
    const grown = size ? { ...params, ...size } : params;
    if (landsOnFloor(grown, set, spot.dx, spot.dy)) return { ...spot, size, height };
  }
  return null;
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
 * run into other pockets or off the floor; then where a new set would go. Null
 * when neither holds it.
 */
export function planToolSetRebuild(
  params: BinParams,
  setId: string,
  set: GeneratedToolSet,
  halfGridMode: boolean
): ToolSetPlacement | null {
  const members = partsOf(params.cutouts, setId, params.cutoutToolSets);
  const kept = params.cutouts.filter((c) => !members.includes(c));
  const keptParams = { ...params, cutouts: kept };
  if (members.length === 0) return planToolSetPlacement(keptParams, set, halfGridMode);
  const { x, y } = anchorOf(members);
  const atAnchor = set.cutouts.map((c) => shiftCutout(c, x, y));
  const setBoxes = cutBoxes(atAnchor, holeEdge);
  const keptBoxes = cutBoxes(
    kept.filter((c) => c.hidden !== true),
    edgeBeside(set)
  );
  const clashes = setBoxes.some((a) => keptBoxes.some((b) => boxesOverlap(a, b, 0)));
  const size = computeGrowToFit(keptParams, [...kept, ...atAnchor.map(withHoleEdge)], halfGridMode);
  const grown = size ? { ...keptParams, ...size } : keptParams;
  const height = heightFor(keptParams, set.deepestCutMm);
  // Alone in the bin, a set of round holes moves before it makes the bin larger.
  const movesFirst = size !== null && keptBoxes.length === 0 && set.cutouts.some(isHole);
  if (!clashes && !movesFirst && height !== undefined && landsOnFloor(grown, set, x, y)) {
    return { dx: x, dy: y, size, height };
  }
  return planToolSetPlacement(keptParams, set, halfGridMode);
}
