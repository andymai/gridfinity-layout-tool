import { LID_FIT_CLEARANCE } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { isPartialMask } from './cellMask';
import { overhangExpansion, resolveOverhang } from './overhang';
import type { OverhangExpansion } from './overhang';

/**
 * Outer size (mm) of a lid that seats on the bin, with the share of it that the
 * bin's overhang adds and how far that moves the centre. A lid sized without
 * the overhang does not go over the lip. A custom shape takes no overhang, as
 * in the body builder. A sliding lid is sized by its own plan.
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
  const expansion = overhangExpansion(
    resolveOverhang(isPartialMask(params.cellMask) ? undefined : params.overhang)
  );
  const pitchY = params.gridUnitMmY ?? params.gridUnitMm;
  return {
    ...expansion,
    widthMm: params.width * params.gridUnitMm - 2 * LID_FIT_CLEARANCE + expansion.addW,
    depthMm: params.depth * pitchY - 2 * LID_FIT_CLEARANCE + expansion.addD,
  };
}
