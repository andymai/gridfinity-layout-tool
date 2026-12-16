import type { MeasuredDrawerMm } from '@/core/types';

export const OVERFLOW_EPSILON_MM = 0.05;

/** How far the grid passes the measured drawer on each axis, in mm; null when it fits or nothing is measured. */
export function gridOverflowMm(
  gridMm: { readonly width: number; readonly depth: number },
  measuredMm: MeasuredDrawerMm | undefined
): { width: number; depth: number } | null {
  if (measuredMm === undefined) return null;
  const width = gridMm.width - measuredMm.width;
  const depth = gridMm.depth - measuredMm.depth;
  return width > OVERFLOW_EPSILON_MM || depth > OVERFLOW_EPSILON_MM ? { width, depth } : null;
}
