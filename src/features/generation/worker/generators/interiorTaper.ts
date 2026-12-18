import type { BinParams } from '@/shared/types/bin';
import type { BinDimensions } from './pipeline/types';
import type { InteriorTaper } from './cutoutBuilder';

/**
 * The envelope an interior clip follows when the outer wall tapers, or
 * undefined for a straight wall. The wall height must match the box builder's,
 * which extrudes to `wallHeight + collarHeight`.
 */
export function interiorTaperOf(params: BinParams, dim: BinDimensions): InteriorTaper | undefined {
  const { taper } = dim.overhang;
  if (!taper) return undefined;
  return {
    outerW: dim.innerW + 2 * params.wallThickness,
    outerD: dim.innerD + 2 * params.wallThickness,
    wallHeight: dim.wallHeight + dim.collarHeight,
    wallThickness: params.wallThickness,
    taper,
  };
}
