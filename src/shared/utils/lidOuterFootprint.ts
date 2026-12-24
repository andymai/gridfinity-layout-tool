import { bodyOverhang } from '@/shared/utils/bodyShape';
import { LID_FIT_CLEARANCE } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { overhangExpansion } from '@/shared/utils/overhang';
import type { OverhangExpansion } from '@/shared/utils/overhang';

/**
 * Outer size (mm) of a lid that seats on the bin, with the share of it that the
 * bin's overhang adds and how far that moves the centre. A lid sized without
 * the overhang does not go over the lip. A sliding lid is sized by its own plan.
 */
export interface LidOuterFootprint extends OverhangExpansion {
  readonly widthMm: number;
  readonly depthMm: number;
}

export function lidOuterFootprint(
  params: Pick<
    BinParams,
    'width' | 'depth' | 'gridUnitMm' | 'gridUnitMmY' | 'overhang' | 'cellMask'
  >
): LidOuterFootprint {
  const expansion = overhangExpansion(bodyOverhang(params));
  const pitchY = params.gridUnitMmY ?? params.gridUnitMm;
  return {
    ...expansion,
    widthMm: params.width * params.gridUnitMm - 2 * LID_FIT_CLEARANCE + expansion.addW,
    depthMm: params.depth * pitchY - 2 * LID_FIT_CLEARANCE + expansion.addD,
  };
}
