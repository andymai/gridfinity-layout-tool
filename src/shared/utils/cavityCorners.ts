/** The four corners of each compartment's cavity in plan, where four describe it. */

import type { CompartmentConfig, DividerOverride } from '@/shared/types/bin';
import type { ConvexRegion } from '@/shared/utils/convexRegion';
import { boundsOf, gapBetween, regionHolds } from '@/shared/utils/convexRegion';
import { crossingHalfSpan, getCompartmentBounds } from '@/shared/utils/compartmentGrid';
import { buildOverrideLookup, overrideKey } from '@/shared/utils/dividerOverrides';

export interface CavityCorners {
  bl: [number, number];
  br: [number, number];
  tr: [number, number];
  tl: [number, number];
  /**
   * Whether each corner sits on the bin perimeter (both adjacent edges are
   * exterior). Only these corners get rounded; interior corners are divider
   * junctions and stay sharp.
   */
  exterior: { bl: boolean; br: boolean; tr: boolean; tl: boolean };
}

/**
 * True iff every compartment's edges touch at most one distinct neighbor
 * compartment per edge. Required for the cut-path cavity drawer, which
 * emits quadrilaterals; multi-pair edges (a wide compartment with
 * different neighbors below each cell) would need a polyline edge and
 * fall back to the additive-fuse path.
 */
function edgesAreSinglePair(config: CompartmentConfig): boolean {
  const { cols, rows, cells } = config;
  const edgeIsSinglePair = (from: number, to: number, indexFn: (i: number) => number): boolean => {
    let first: number | null = null;
    for (let i = from; i <= to; i++) {
      const n = cells[indexFn(i)];
      if (first === null) first = n;
      else if (n !== first) return false;
    }
    return true;
  };
  for (const id of new Set(cells)) {
    const bounds = getCompartmentBounds(config, id);
    if (!bounds) continue;
    const { minCol, maxCol, minRow, maxRow } = bounds;
    if (maxRow < rows - 1 && !edgeIsSinglePair(minCol, maxCol, (c) => (maxRow + 1) * cols + c))
      return false;
    if (minRow > 0 && !edgeIsSinglePair(minCol, maxCol, (c) => (minRow - 1) * cols + c))
      return false;
    if (maxCol < cols - 1 && !edgeIsSinglePair(minRow, maxRow, (r) => r * cols + (maxCol + 1)))
      return false;
    if (minCol > 0 && !edgeIsSinglePair(minRow, maxRow, (r) => r * cols + (minCol - 1)))
      return false;
  }
  return true;
}

/**
 * Whether every compartment is a rectangle (its cells fully fill its
 * bounding box). Required precondition for the multi-cavity-cut shell
 * path; non-rectangular compartments fall back to the additive-fuse path.
 */
function areRectangular(config: CompartmentConfig): boolean {
  const { cols, cells } = config;
  const compIds = new Set(cells);
  for (const id of compIds) {
    const bounds = getCompartmentBounds(config, id);
    if (!bounds) continue;
    const { minCol, maxCol, minRow, maxRow } = bounds;
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        if (cells[r * cols + c] !== id) return false;
      }
    }
  }
  return true;
}

/** Two cavities that share a divider stand its thickness apart only up to rounding. */
const ROUNDING_MM = 1e-6;

/** One side of a cavity as a line across its grid axis: `across = at + slope * along`. */
interface CavitySide {
  readonly at: number;
  readonly slope: number;
}

function crossing(column: CavitySide, row: CavitySide): [number, number] {
  const x = (column.at + column.slope * row.at) / (1 - column.slope * row.slope);
  return [x, row.at + row.slope * x];
}

/**
 * Cavity corners with shared-edge overrides applied. Sign convention
 * mirrors `buildTiltedWallSegment`: `offsetStart` shifts the lower-
 * coordinate endpoint, `offsetEnd` the higher-coordinate one. Each side keeps
 * half the thickness square to its divider, as a wall built on its own does:
 * the same inset along the grid would thin an angled divider by its cosine.
 */
export function cavityCorners(
  config: CompartmentConfig,
  innerW: number,
  innerD: number,
  id: number,
  lookup: Map<string, DividerOverride>
): CavityCorners | null {
  const { cols, rows, thickness, cells } = config;
  const bounds = getCompartmentBounds(config, id);
  if (!bounds) return null;
  const { minCol, maxCol, minRow, maxRow } = bounds;
  const cellW = innerW / cols;
  const cellD = innerD / rows;
  const x0 = -innerW / 2 + minCol * cellW;
  const x1 = -innerW / 2 + (maxCol + 1) * cellW;
  const y0 = -innerD / 2 + minRow * cellD;
  const y1 = -innerD / 2 + (maxRow + 1) * cellD;
  const onLeft = minCol === 0;
  const onRight = maxCol === cols - 1;
  const onFront = minRow === 0;
  const onBack = maxRow === rows - 1;

  /** `inward` is the direction across the line that leads into this cavity. */
  const divider = (
    line: number,
    [start, end]: readonly [number, number],
    neighbor: number,
    inward: 1 | -1
  ): CavitySide => {
    const ov = lookup.get(overrideKey(id, neighbor));
    const offset = ov?.offsetStart ?? 0;
    const drift = (ov?.offsetEnd ?? 0) - offset;
    const slope = drift / (end - start);
    const inset = crossingHalfSpan(thickness, end - start, drift);
    return { at: line + offset - slope * start + inward * inset, slope };
  };
  const wall = (at: number): CavitySide => ({ at, slope: 0 });

  const left = onLeft ? wall(x0) : divider(x0, [y0, y1], cells[minRow * cols + minCol - 1], 1);
  const right = onRight ? wall(x1) : divider(x1, [y0, y1], cells[minRow * cols + maxCol + 1], -1);
  const front = onFront ? wall(y0) : divider(y0, [x0, x1], cells[(minRow - 1) * cols + minCol], 1);
  const back = onBack ? wall(y1) : divider(y1, [x0, x1], cells[(maxRow + 1) * cols + minCol], -1);

  return {
    bl: crossing(left, front),
    br: crossing(right, front),
    tr: crossing(right, back),
    tl: crossing(left, back),
    exterior: {
      bl: onLeft && onFront,
      br: onRight && onFront,
      tr: onRight && onBack,
      tl: onLeft && onBack,
    },
  };
}

export const cavityOutline = ({ bl, br, tr, tl }: CavityCorners): ConvexRegion => [bl, br, tr, tl];

/** Whether any cavity corner sits on the bin perimeter (and so gets rounded). */
export function hasExteriorCorner(exterior: CavityCorners['exterior']): boolean {
  return exterior.bl || exterior.br || exterior.tr || exterior.tl;
}

/**
 * Width and depth of a cavity, taken as the smaller of each pair of opposing
 * edges so override displacement can't inflate the span used for fillet
 * clamping or clearance checks.
 */
export function cavitySpan(corners: CavityCorners): { cavW: number; cavD: number } {
  const { bl, br, tr, tl } = corners;
  return {
    cavW: Math.min(br[0] - bl[0], tr[0] - tl[0]),
    cavD: Math.min(tl[1] - bl[1], tr[1] - br[1]),
  };
}

/** The sides of the largest upright rectangle that a cavity holds all along. */
export interface CavityExtents {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

export function cavityExtents({ bl, br, tr, tl }: CavityCorners): CavityExtents {
  return {
    xMin: Math.max(bl[0], tl[0]),
    xMax: Math.min(br[0], tr[0]),
    yMin: Math.max(bl[1], br[1]),
    yMax: Math.min(tl[1], tr[1]),
  };
}

/**
 * Where the lines of the dividers round a compartment meet. Null where a side
 * has more than one divider, so that no single line bounds it, and where two
 * dividers are so near to parallel that their lines don't meet in the bin.
 */
export function cornersBetweenDividers(
  config: CompartmentConfig,
  innerW: number,
  innerD: number,
  id: number
): CavityCorners | null {
  if (!areRectangular(config) || !edgesAreSinglePair(config)) return null;
  const lookup = buildOverrideLookup(config.dividerOverrides);
  const corners = cavityCorners(config, innerW, innerD, id, lookup);
  const meet =
    corners !== null &&
    cavityOutline(corners).every(
      ([x, y]) => Math.abs(x) <= innerW / 2 + ROUNDING_MM && Math.abs(y) <= innerD / 2 + ROUNDING_MM
    );
  return meet ? corners : null;
}

/**
 * The corners of every cavity, where one four-sided opening each leaves the
 * dividers standing. Null for any other grid: its dividers must be built.
 */
export function fourSidedCavities(
  config: CompartmentConfig,
  innerW: number,
  innerD: number
): ReadonlyMap<number, CavityCorners> | null {
  const { dividerOverrides } = config;
  const moved = dividerOverrides !== undefined && dividerOverrides.length > 0;
  if (!areRectangular(config) || (moved && !edgesAreSinglePair(config))) return null;
  const lookup = buildOverrideLookup(dividerOverrides);
  const cavities = new Map<number, CavityCorners>();
  for (const id of new Set(config.cells)) {
    const corners = cavityCorners(config, innerW, innerD, id, lookup);
    if (corners) cavities.set(id, corners);
  }
  return moved && !cavitiesLeaveDividers([...cavities.values()], config) ? null : cavities;
}

/**
 * Extreme offsets fold a cavity over, or turn one of its corners inwards: the
 * outline then no longer holds all of its own corners. And where dividers of both directions
 * change their angle at one junction, or run nearly parallel, the lines of two
 * cavities across the corner from each other can cross: cutting them would open
 * a passage between the two, or leave a divider thinner than it is set.
 */
function cavitiesLeaveDividers(
  cavities: readonly CavityCorners[],
  { thickness }: CompartmentConfig
): boolean {
  const open = cavities.every((corners) => {
    const { xMin, xMax, yMin, yMax } = cavityExtents(corners);
    const outline = cavityOutline(corners);
    return (
      xMax - xMin >= thickness * 2 &&
      yMax - yMin >= thickness * 2 &&
      outline.every((corner) => regionHolds(outline, corner))
    );
  });
  if (!open) return false;
  const outlines = cavities.map((corners) => {
    const outline = cavityOutline(corners);
    return { outline, ...boundsOf(outline) };
  });
  const least = thickness - ROUNDING_MM;
  return outlines.every((a, i) =>
    outlines
      .slice(i + 1)
      .every(
        (b) =>
          b.x0 - a.x1 >= least ||
          a.x0 - b.x1 >= least ||
          b.y0 - a.y1 >= least ||
          a.y0 - b.y1 >= least ||
          gapBetween(a.outline, b.outline) >= least
      )
  );
}
