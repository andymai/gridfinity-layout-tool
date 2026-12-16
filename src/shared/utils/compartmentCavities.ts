/**
 * The cavity of each compartment in plan, and whether the worker can cut them
 * from the body. A grid that it cannot cut gets divider walls instead, under
 * the stricter cell rule of `dividersFit`.
 */

import type { BinParams, DividerOverride } from '@/shared/types/bin';
import { buildOverrideLookup, hasDividerLean, overrideKey } from '@/shared/types/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { isPartialMask } from './cellMask';
import { dividersFit } from './compartmentGrid';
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
 * Find the bounding row/column range of a compartment by its ID.
 * Returns null if the compartment ID is not found in the grid.
 */
export function findCompartmentBounds(
  compId: number,
  cols: number,
  rows: number,
  cells: readonly number[]
): { minCol: number; maxCol: number; minRow: number; maxRow: number } | null {
  let minCol = cols;
  let maxCol = -1;
  let minRow = rows;
  let maxRow = -1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (cells[r * cols + c] === compId) {
        minCol = Math.min(minCol, c);
        maxCol = Math.max(maxCol, c);
        minRow = Math.min(minRow, r);
        maxRow = Math.max(maxRow, r);
      }
    }
  }
  if (maxCol === -1) return null;
  return { minCol, maxCol, minRow, maxRow };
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
    const bounds = findCompartmentBounds(id, cols, rows, cells);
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
  const { cols, rows, cells } = params.compartments;
  const compIds = new Set(cells);
  for (const id of compIds) {
    const bounds = findCompartmentBounds(id, cols, rows, cells);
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
    const bounds = findCompartmentBounds(id, cols, rows, cells);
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

/**
 * Cavity corners with shared-edge overrides applied. Sign convention
 * mirrors `buildTiltedWallSegment`: `offsetStart` shifts the lower-
 * coordinate endpoint, `offsetEnd` the higher-coordinate one. Both
 * compartments either side of a divider apply the same offsets so the
 * centerline displaces consistently and each side keeps its `half` inset.
 */
export function cavityCorners(
  params: BinParams,
  innerW: number,
  innerD: number,
  id: number,
  lookup: Map<string, DividerOverride>
): CavityCorners | null {
  const { cols, rows, thickness, cells } = params.compartments;
  const bounds = findCompartmentBounds(id, cols, rows, cells);
  if (!bounds) return null;
  const { minCol, maxCol, minRow, maxRow } = bounds;
  const cellW = innerW / cols;
  const cellD = innerD / rows;
  const half = thickness / 2;
  const xMin = -innerW / 2 + minCol * cellW + (minCol > 0 ? half : 0);
  const xMax = -innerW / 2 + (maxCol + 1) * cellW - (maxCol < cols - 1 ? half : 0);
  const yMin = -innerD / 2 + minRow * cellD + (minRow > 0 ? half : 0);
  const yMax = -innerD / 2 + (maxRow + 1) * cellD - (maxRow < rows - 1 ? half : 0);
  const bl: [number, number] = [xMin, yMin];
  const br: [number, number] = [xMax, yMin];
  const tr: [number, number] = [xMax, yMax];
  const tl: [number, number] = [xMin, yMax];
  // A corner is on the bin perimeter when both of its edges are exterior.
  // Override displacement only touches interior edges, so exterior corners
  // are never shifted (safe to round).
  const left = minCol === 0;
  const right = maxCol === cols - 1;
  const front = minRow === 0;
  const back = maxRow === rows - 1;
  const exterior = {
    bl: left && front,
    br: right && front,
    tr: right && back,
    tl: left && back,
  };
  if (maxCol < cols - 1) {
    const ov = lookup.get(overrideKey(id, cells[minRow * cols + (maxCol + 1)]));
    if (ov) {
      br[0] += ov.offsetStart;
      tr[0] += ov.offsetEnd;
    }
  }
  if (minCol > 0) {
    const ov = lookup.get(overrideKey(id, cells[minRow * cols + (minCol - 1)]));
    if (ov) {
      bl[0] += ov.offsetStart;
      tl[0] += ov.offsetEnd;
    }
  }
  if (maxRow < rows - 1) {
    const ov = lookup.get(overrideKey(id, cells[(maxRow + 1) * cols + minCol]));
    if (ov) {
      tl[1] += ov.offsetStart;
      tr[1] += ov.offsetEnd;
    }
  }
  if (minRow > 0) {
    const ov = lookup.get(overrideKey(id, cells[(minRow - 1) * cols + minCol]));
    if (ov) {
      bl[1] += ov.offsetStart;
      br[1] += ov.offsetEnd;
    }
  }
  return { bl, br, tr, tl, exterior };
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
    if (Math.min(br[0], tr[0]) - Math.max(bl[0], tl[0]) < minDim) return false;
    if (Math.min(tl[1], tr[1]) - Math.max(bl[1], br[1]) < minDim) return false;
  }
  return true;
}

/** The interior that the compartments divide, in mm. */
export interface CompartmentInterior {
  readonly innerW: number;
  readonly innerD: number;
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
    compartmentsAreRectangular(params) &&
    compartmentCavitiesAreViable(params, innerW, innerD) &&
    compartmentCornersRoundCleanly(params, innerW, innerD) &&
    (!hasDividerOverrides(params) ||
      (compartmentEdgesAreSinglePair(params) &&
        compartmentCavitiesAreViableWithOverrides(params, innerW, innerD)))
  );
}

/** Whether a hollow bin with this interior gets the dividers of its grid, either way. */
export function compartmentsCanBeBuilt(params: BinParams, interior: CompartmentInterior): boolean {
  return (
    compartmentsBakeIntoShell(params, interior) ||
    dividersFit(params.compartments, interior.innerW, interior.innerD)
  );
}
