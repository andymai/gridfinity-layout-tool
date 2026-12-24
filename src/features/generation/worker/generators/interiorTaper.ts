import type { BinParams } from '@/shared/types/bin';
import type { BinDimensions } from './pipeline/types';
import type { ResolvedTaper } from './overhang';

/** Everything the interior clip needs to follow a tapered outer wall. */
export interface InteriorTaper {
  /** Overhang-expanded outer footprint at the rim, in mm. */
  readonly outerW: number;
  readonly outerD: number;
  /** Wall height the band is clamped against: it must match the box builder's. */
  readonly wallHeight: number;
  readonly wallThickness: number;
  readonly taper: ResolvedTaper;
}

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
