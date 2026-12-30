import type { BinParams } from '../types';
import type { TexturePattern } from '../types/texture';
import { compartmentInterior } from '@/shared/utils/compartmentCavities';
import { resolveFloorTexture, textureShape, TEXTURE_PAD_MM } from '@/shared/utils/floorTexturePlan';
import { isSocketlessBase } from '@/shared/types/bin';
import { resolveOverhang } from '@/shared/utils/overhang';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';
import { reliefSolid } from '@/shared/utils/textureRelief';
import { socketFeet } from './printBaseVolume';
import { floorTexturePlans } from './printFloorTextureVolume';
import { floorPatternOpening } from './printPatternSavings';

/**
 * Text that a STEP file has for each face of the relief, and for each time that
 * the edge of a drainage hole crosses one square of it. Fitted on real exports:
 * `floorTexture.kernel.test` compares the two.
 */
const STEP_BYTES: Readonly<Record<TexturePattern, { face: number; crossing: number }>> = {
  diamond: { face: 2450, crossing: 7200 },
  ribs: { face: 3250, crossing: 5700 },
};

/** The part of a STEP file that is the floor texture (MB), or 0 without one. */
export function floorTextureStepMb(params: BinParams): number {
  const texture = resolveFloorTexture(params);
  if (!texture) return 0;
  const { sizeMm, heightMm } = textureShape(texture);
  const interior = compartmentInterior(params);
  const floorMm = resolveBinFloorMm(params);
  const heights = { bottomZ: 0, padZ: TEXTURE_PAD_MM, topZ: heightMm };
  const plans = floorTexturePlans(params, interior, floorMm, []);
  if (plans.length === 0) return 0;
  const { faces } = reliefSolid(plans.map((plan) => ({ plan, heights })));

  const { innerW, innerD } = interior;
  const feet = isSocketlessBase(params.base.style)
    ? []
    : socketFeet(params, resolveOverhang(params.overhang)).own;
  const holes = floorPatternOpening(params, innerW, innerD, floorMm, feet, false);
  const covered = 1 - Math.min(1, holes.areaMm2 / (innerW * innerD));
  const { face, crossing } = STEP_BYTES[texture.pattern];
  return (faces.length * covered * face + (holes.edgeMm / sizeMm) * crossing) / 1e6;
}

export function withoutTexture(params: BinParams): BinParams {
  if (params.floorTexture === undefined) return params;
  const { floorTexture: _floorTexture, ...rest } = params;
  return rest;
}
