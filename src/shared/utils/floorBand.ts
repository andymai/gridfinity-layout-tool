import type { BinParams } from '@/shared/types/bin';
import { isNestingBase, isSocketlessBase } from '@/shared/types/bin';
import { GRIDFINITY } from '@/shared/constants/bin';
import { binDimensions, collarHeightMm } from '@/shared/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';
import { resolveFloorRaises } from '@/shared/utils/floorRaisePlan';
import { computeInteriorHeight } from '@/shared/utils/scoopCalculations';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { isLiteFloorOpen, resolveBinFloorMm } from '@/shared/utils/slotMath';
import { resolveFloorTexture, textureShape } from '@/shared/utils/textureShape';

/** The raise that every compartment has: the lowest floor of the bin sets it. */
function sharedRaiseMm(params: BinParams, floorMm: number, wallHeight: number): number {
  if (params.style !== 'standard' || isPartialMask(params.cellMask) || isNestingBase(params.base)) {
    return 0;
  }
  const raises = resolveFloorRaises(
    params,
    floorMm,
    computeInteriorHeight(wallHeight, params.base.stackingLip, GRIDFINITY.LIP_SMALL_TAPER)
  );
  return Math.min(...params.compartments.cells.map((id) => raises.get(id) ?? 0));
}

/**
 * Top of the lowest floor, or of the texture on it, above the underside of the
 * body. Null where no level floor closes the bin: a solid or slanted body, or
 * a lightweight base that opens it.
 */
export function floorTopMm(params: BinParams): number | null {
  const { base } = params;
  const solid = base.solid || (base.tile === true && !isSocketlessBase(base.style));
  if (solid || isLiteFloorOpen(params) || resolveSlant(params) !== null) return null;
  const { floorZ, wallHeight } = binDimensions(params);
  const floorMm = resolveBinFloorMm(params);
  const texture = resolveFloorTexture(params);
  const top =
    // A Nesting body has its floor on the bed, below the skirt.
    (isNestingBase(base) ? 0 : floorZ) +
    floorMm +
    sharedRaiseMm(params, floorMm, wallHeight) +
    (texture ? textureShape(texture).heightMm : 0);
  // Finer than the split's own tolerance, or the band stops beside the floor.
  return Math.round(top * 1e5) / 1e5;
}

/**
 * Tallest accent band that the bin can carry: its nominal height and any wall
 * collar. At least 1 mm, and finite for a corrupt size, so that a slider can use it.
 */
export function accentBandMaxMm(params: BinParams): number {
  const max = params.height * params.heightUnitMm + collarHeightMm(params);
  return Number.isFinite(max) ? Math.max(1, max) : 1;
}

/**
 * The design with a bottom band in `floor` mode set to the top of its floor. A bin
 * with no level floor keeps the last height and the mode, up to its own height.
 */
export function withFloorBand(params: BinParams): BinParams {
  const band = params.featureColors.bottomAccent;
  if (band?.heightMode !== 'floor') return params;
  const heightMm = Math.min(floorTopMm(params) ?? band.heightMm, accentBandMaxMm(params));
  if (heightMm === band.heightMm) return params;
  return {
    ...params,
    featureColors: { ...params.featureColors, bottomAccent: { ...band, heightMm } },
  };
}
