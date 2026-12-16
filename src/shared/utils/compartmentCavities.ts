/**
 * The cavity of each compartment in plan, and whether the worker can cut them
 * from the body. A grid that it cannot cut gets divider walls instead, under
 * the stricter cell rule of `dividersFit`.
 */

import type { BinParams, DividerOverride } from '@/shared/types/bin';
import { buildOverrideLookup, hasDividerLean, overrideKey } from '@/shared/types/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { isPartialMask } from './cellMask';
import { crossingHalfSpan, dividersFit, getCompartmentBounds } from './compartmentGrid';
import type { InteriorSize } from './compartmentGrid';
import { isSlottedBody } from './slotFreeWalls';

const { BOX_CORNER_RADIUS } = GRIDFINITY_SPEC;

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
 * Whether the bin's compartments produce internal divider walls (>1 distinct
 * compartment ID). Single-compartment bins (`cells: [0]` or all identical)
 * don't need walls — the inner cavity is a single region.
 */
export function hasMultipleCompartments(params: BinParams): boolean {
  const { cells } = params.compartments;
  if (cells.length === 0) return false;
  return new Set(cells).size > 1;
}

/** Whether any divider override is present in the compartment grid. */
export function hasDividerOverrides(params: BinParams): boolean {
  return (params.compartments.dividerOverrides?.length ?? 0) > 0;
}

/**
 * True iff every compartment's edges touch at most one distinct neighbor
 * compartment per edge. Required for the cut-path cavity drawer, which
 * emits quadrilaterals; multi-pair edges (a wide compartment with
 * different neighbors below each cell) would need a polyline edge and
 * fall back to the additive-fuse path.
 */
export function compartmentEdgesAreSinglePair(params: BinParams): boolean {
  const { cols, rows, cells } = params.compartments;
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
    const bounds = getCompartmentBounds(params.compartments, id);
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
export function compartmentsAreRectangular(params: BinParams): boolean {
  const { cols, cells } = params.compartments;
  const compIds = new Set(cells);
  for (const id of compIds) {
    const bounds = getCompartmentBounds(params.compartments, id);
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

/**
 * Tight precondition check for the multi-cavity-cut shell path. Verifies
 * that every per-compartment cavity rectangle would have positive width and
 * depth after inset by `thickness/2` on shared boundaries. If any cavity
 * would collapse, the upstream cut would fail in OCCT — better to fall
 * through to the additive-fuse path now than crash buildBinBox later.
 */
export function compartmentCavitiesAreViable(
  params: BinParams,
  innerW: number,
  innerD: number
): boolean {
  if (innerW <= 0 || innerD <= 0) return false;
  const { cols, rows, thickness, cells } = params.compartments;
  if (cols < 1 || rows < 1 || cells.length !== cols * rows) return false;
  const cellW = innerW / cols;
  const cellD = innerD / rows;
  const half = thickness / 2;
  // Minimum viable cavity dimension: 2× wall thickness so each compartment
  // still has usable interior after the inset (same heuristic the additive
  // path uses in `buildCompartmentWallsInScope`).
  const minDim = thickness * 2;
  const compIds = new Set(cells);
  for (const id of compIds) {
    const bounds = getCompartmentBounds(params.compartments, id);
    if (!bounds) return false;
    const { minCol, maxCol, minRow, maxRow } = bounds;
    const compW =
      (maxCol - minCol + 1) * cellW - (minCol > 0 ? half : 0) - (maxCol < cols - 1 ? half : 0);
    const compD =
      (maxRow - minRow + 1) * cellD - (minRow > 0 ? half : 0) - (maxRow < rows - 1 ? half : 0);
    if (compW < minDim || compD < minDim) return false;
  }
  return true;
}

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
  params: BinParams,
  innerW: number,
  innerD: number,
  id: number,
  lookup: Map<string, DividerOverride>
): CavityCorners | null {
  const { cols, rows, thickness, cells } = params.compartments;
  const bounds = getCompartmentBounds(params.compartments, id);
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

/**
 * Whether every bin-perimeter cavity corner can be rounded with the full
 * inner-shell radius (`BOX_CORNER_RADIUS − wallThickness`). On thin walls a
 * corner compartment narrower than twice that radius can only be partially
 * rounded, so its sharp residue still pokes past the outer arc and reopens
 * the corner gap — such bins must fall back to the additive-fuse path
 * (whose rounded hollow shell has no corner gap). Thick-walled bins are
 * always safe: a sharp cavity corner never reaches past the arc, so cell
 * size is irrelevant.
 */
export function compartmentCornersRoundCleanly(
  params: BinParams,
  innerW: number,
  innerD: number
): boolean {
  const targetR = BOX_CORNER_RADIUS - params.wallThickness;
  // Sharp corners only over-cut below BOX_CORNER_RADIUS·(1 − 1/√2); above
  // that threshold there is no gap to fix regardless of compartment size.
  if (targetR <= BOX_CORNER_RADIUS / Math.SQRT2) return true;
  const need = 2 * targetR;
  const lookup = buildOverrideLookup(params.compartments.dividerOverrides);
  for (const id of new Set(params.compartments.cells)) {
    const corners = cavityCorners(params, innerW, innerD, id, lookup);
    if (!corners) continue;
    if (!hasExteriorCorner(corners.exterior)) continue;
    const { cavW, cavD } = cavitySpan(corners);
    if (cavW < need || cavD < need) return false;
  }
  return true;
}

/**
 * Verify every override-displaced cavity remains a non-degenerate quad
 * (left strictly left of right, bottom strictly below top, with at least
 * `thickness * 2` clearance). Extreme offsets can otherwise produce a
 * self-intersecting bowtie that BREP silently drops; falling back to the
 * additive-fuse path lets that path's clip-to-interior salvage *some*
 * mesh for pathological inputs.
 */
export function compartmentCavitiesAreViableWithOverrides(
  params: BinParams,
  innerW: number,
  innerD: number
): boolean {
  const overrides = params.compartments.dividerOverrides;
  if (!overrides || overrides.length === 0) return true;
  const lookup = buildOverrideLookup(overrides);
  const minDim = params.compartments.thickness * 2;
  for (const id of new Set(params.compartments.cells)) {
    const corners = cavityCorners(params, innerW, innerD, id, lookup);
    if (!corners) continue;
    const { bl, br, tr, tl } = corners;
    // Two dividers that run nearly parallel cross far outside the bin, or nowhere.
    const inside = [bl, br, tr, tl].every(
      ([x, y]) => Math.abs(x) <= innerW / 2 + 1e-6 && Math.abs(y) <= innerD / 2 + 1e-6
    );
    if (!inside) return false;
    if (Math.min(br[0], tr[0]) - Math.max(bl[0], tl[0]) < minDim) return false;
    if (Math.min(tl[1], tr[1]) - Math.max(bl[1], br[1]) < minDim) return false;
  }
  return true;
}

/**
 * Whether `cavityCorners` gives the true outline of every compartment, so one
 * four-sided opening each leaves the dividers standing.
 */
export function compartmentsAreFourSided(
  params: BinParams,
  innerW: number,
  innerD: number
): boolean {
  return (
    compartmentsAreRectangular(params) &&
    (!hasDividerOverrides(params) ||
      (compartmentEdgesAreSinglePair(params) &&
        compartmentCavitiesAreViableWithOverrides(params, innerW, innerD)))
  );
}

/** The interior that the compartments divide, in mm. */
export interface CompartmentInterior extends InteriorSize {
  readonly interiorHeight: number;
  /** How far the walls rise above the interior's top. */
  readonly collarHeight: number;
}

/**
 * Whether the worker cuts one cavity per compartment from a solid body, which
 * leaves the dividers standing. It avoids the fuse T-junction at the cavity
 * floor that BambuStudio flags as non-manifold, so every grid takes it whose
 * dividers are upright, full-height residue between rectangles.
 */
export function compartmentsBakeIntoShell(
  params: BinParams,
  { innerW, innerD, interiorHeight, collarHeight }: CompartmentInterior
): boolean {
  // A cut pocket reaches the rim: it can express neither a divider that stops
  // below the interior's top nor one that stops below a collar.
  const { dividerHeight } = params.compartments;
  const dividersReachTop =
    collarHeight === 0 && (typeof dividerHeight !== 'number' || dividerHeight >= interiorHeight);
  return (
    dividersReachTop &&
    !isSlottedBody(params) &&
    !isPartialMask(params.cellMask) &&
    !hasDividerLean(params.compartments) &&
    hasMultipleCompartments(params) &&
    compartmentsAreFourSided(params, innerW, innerD) &&
    compartmentCavitiesAreViable(params, innerW, innerD) &&
    compartmentCornersRoundCleanly(params, innerW, innerD)
  );
}

/** Whether a hollow bin with this interior gets the dividers of its grid, either way. */
export function compartmentsCanBeBuilt(params: BinParams, interior: CompartmentInterior): boolean {
  return (
    compartmentsBakeIntoShell(params, interior) ||
    dividersFit(params.compartments, interior.innerW, interior.innerD)
  );
}
