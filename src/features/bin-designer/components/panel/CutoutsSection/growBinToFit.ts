/**
 * "Grow the bin to fit" — the companion to `clampCutoutToBoard`.
 *
 * Cutout W/H are typed as real measurements, so a value past the current
 * footprint is kept rather than truncated and the board grows to meet
 * it instead. Growing extends the interior toward +X/+Y, which leaves every
 * cutout's stored `x`/`y` (relative to the interior's bottom-left) untouched —
 * the same thing the width/depth steppers already do.
 *
 * Sizes are searched, not solved: each candidate is measured through the real
 * `cutoutInterior`, so wall thickness, tolerance, per-side overhang and
 * non-square grid pitch can't drift out of sync with a hand-inverted formula.
 */

import {
  DESIGNER_CONSTRAINTS,
  fitsFootprint,
  hasPatternSizeLimit,
} from '@/features/bin-designer/constants';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { getRotatedBounds } from './geometryCore';
import { OFF_BOARD_EPSILON } from './offBoardCutouts';

/** The detector's own tolerance, so a flush edge can't grow the bin. */
const EPSILON = OFF_BOARD_EPSILON;

/** Grid units (width × depth) a bin must be to hold every cutout. */
export interface GrowTarget {
  readonly width: number;
  readonly depth: number;
}

/**
 * Smallest step ≥ `from` whose interior reaches `requiredMm`, or `null` past
 * `max`. `measure` takes grid units and returns interior mm.
 */
function growAxis(
  from: number,
  requiredMm: number,
  step: number,
  max: number,
  measure: (units: number) => number
): number | null {
  for (let units = from; units <= max; units += step) {
    if (measure(units) >= requiredMm - EPSILON) return units;
  }
  return null;
}

/**
 * Bin size that would bring every cutout back inside the board, or `null` when
 * growing alone can't do it — which the caller surfaces by hiding the action
 * rather than growing partway and leaving the warning up.
 *
 * `null` cases:
 * - A custom (masked) footprint. Reshaping the mask decides its own filled
 *   cells, so a larger bin does not imply a larger usable region.
 * - A cutout hanging past the origin side (negative bounds, reachable via
 *   rotation or path vertices). Only the far edges move when the bin grows.
 * - A footprint that needs more than `MAX_DIMENSION` grid units on a side
 *   (`MAX_PATTERN_DIMENSION` with a pattern on), or more than `MAX_FOOTPRINT`
 *   in all.
 *
 * `step` follows the user's half-grid mode: 1u when off, 0.5u when on. A width
 * that is already fractional keeps its fraction either way — growing is not the
 * place to quietly re-round a dimension the user chose.
 */
export function computeGrowToFit(
  params: BinParams,
  cutouts: readonly Cutout[],
  halfGridMode: boolean
): GrowTarget | null {
  let maxX = 0;
  let maxY = 0;
  for (const cutout of cutouts) {
    for (const instance of expandCutoutArray(cutout)) {
      const b = getRotatedBounds(instance);
      if (b.minX < -EPSILON || b.minY < -EPSILON) return null;
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
  }
  return growToReach(params, maxX, maxY, halfGridMode);
}

/**
 * {@link computeGrowToFit} for an interior that must reach (`maxX`, `maxY`) mm
 * from its bottom-left.
 */
export function growToReach(
  params: BinParams,
  maxX: number,
  maxY: number,
  halfGridMode: boolean
): GrowTarget | null {
  if (isPartialMask(params.cellMask)) return null;
  const { innerW, innerD } = cutoutInterior(params);
  if (maxX <= innerW + EPSILON && maxY <= innerD + EPSILON) return null;

  const step = halfGridMode ? 0.5 : 1;
  const max = hasPatternSizeLimit(params)
    ? DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION
    : DESIGNER_CONSTRAINTS.MAX_DIMENSION;
  const width = growAxis(params.width, maxX, step, max, (units) =>
    units === params.width ? innerW : cutoutInterior({ ...params, width: units }).innerW
  );
  const depth = growAxis(params.depth, maxY, step, max, (units) =>
    units === params.depth ? innerD : cutoutInterior({ ...params, depth: units }).innerD
  );
  if (width === null || depth === null || !fitsFootprint(width, depth)) return null;
  return { width, depth };
}
