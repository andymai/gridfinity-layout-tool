import type { BinParams } from '@/features/bin-designer/types';
import type { CutStart } from '@/shared/components/preview/cutView/cutPlacement';

/** A cut nearer to a divider than this runs along it and shows a slab. */
const DIVIDER_REACH_MM = 3;

function startAlong(
  lengthMm: number,
  unitMm: number,
  parts: number,
  prefer: 'near' | 'far'
): number {
  const middle = lengthMm / 2;
  const partMm = lengthMm / Math.max(1, parts);
  const clearOfDividers = (mm: number): boolean => {
    const line = Math.round(mm / partMm);
    return line <= 0 || line >= parts || Math.abs(mm - line * partMm) > DIVIDER_REACH_MM;
  };
  const centers = (count: number, step: number): number[] =>
    Array.from({ length: Math.floor(count) }, (_, i) => (i + 0.5) * step);
  const nearestToMiddle = (a: number, b: number): number =>
    Math.abs(a - middle) - Math.abs(b - middle) || (prefer === 'near' ? a - b : b - a);
  const nearest = (places: number[]): number | undefined => places.sort(nearestToMiddle).at(0);
  return (
    nearest(centers(lengthMm / unitMm, unitMm).filter(clearOfDividers)) ??
    nearest(centers(parts, partMm)) ??
    middle
  );
}

/**
 * Where a bin's cut starts: through the middle of a foot and of the pockets
 * above it, as near to the bin's own middle as that allows. Of two equal
 * places it takes the one that leaves more of the bin.
 */
export function cutStart({
  width,
  depth,
  gridUnitMm,
  gridUnitMmY = gridUnitMm,
  compartments,
}: Pick<BinParams, 'width' | 'depth' | 'gridUnitMm' | 'gridUnitMmY' | 'compartments'>): CutStart {
  return {
    x: startAlong(width * gridUnitMm, gridUnitMm, compartments.cols, 'far'),
    y: startAlong(depth * gridUnitMmY, gridUnitMmY, compartments.rows, 'near'),
  };
}
