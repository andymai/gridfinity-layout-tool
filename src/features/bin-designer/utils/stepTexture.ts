import type { BinParams } from '../types';
import type { TexturePattern } from '../types/texture';
import { compartmentInterior } from '@/shared/utils/compartmentCavities';
import { resolveFloorTexture, textureShape, TEXTURE_PAD_MM } from '@/shared/utils/textureShape';
import { isSocketlessBase } from '@/shared/types/bin';
import { resolveOverhang } from '@/shared/utils/overhang';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';
import { reliefSolid } from '@/shared/utils/textureRelief';
import { resolveWallTexture, WALL_TEXTURE_TIP_MM } from '@/shared/utils/wallTexturePlan';
import { socketFeet } from './printBaseVolume';
import { designTexturePlans } from './printFloorTextureVolume';
import { floorPatternOpening } from './printPatternSavings';
import { wallTextureHoleSides, wallTexturePlans } from './printWallTextureVolume';

/**
 * Text that a STEP file has for each face of the relief, and for each time that
 * the edge of a drainage hole crosses one square of it. Fitted on real exports:
 * the kernel tests of both textures compare the two.
 */
const STEP_BYTES: Readonly<Record<TexturePattern, { face: number; crossing: number }>> = {
  diamond: { face: 2450, crossing: 7200 },
  ribs: { face: 3250, crossing: 5700 },
};

/** The part of a STEP file that is the floor texture (MB), or 0 without one. */
function floorTextureStepMb(params: BinParams): number {
  const texture = resolveFloorTexture(params);
  if (!texture) return 0;
  const { sizeMm, heightMm } = textureShape(texture);
  const heights = { bottomZ: 0, padZ: TEXTURE_PAD_MM, topZ: heightMm };
  const plans = designTexturePlans(params);
  if (plans.length === 0) return 0;
  const { faces } = reliefSolid(plans.map((plan) => ({ plan, heights })));

  const { innerW, innerD } = compartmentInterior(params);
  const feet = isSocketlessBase(params.base.style)
    ? []
    : socketFeet(params, resolveOverhang(params.overhang)).own;
  const holes = floorPatternOpening(params, innerW, innerD, resolveBinFloorMm(params), feet, false);
  const covered = 1 - Math.min(1, holes.areaMm2 / (innerW * innerD));
  const { face, crossing } = STEP_BYTES[texture.pattern];
  return (faces.length * covered * face + (holes.edgeMm / sizeMm) * crossing) / 1e6;
}

/** The same for the walls, without the few points between the holes of a pattern. */
function wallTextureStepMb(params: BinParams): number {
  const texture = resolveWallTexture(params);
  if (!texture) return 0;
  const heights = { bottomZ: -1, padZ: texture.depthMm, topZ: WALL_TEXTURE_TIP_MM };
  const { faces } = reliefSolid(wallTexturePlans(params).map((plan) => ({ plan, heights })));
  return (faces.length * STEP_BYTES[texture.pattern].face) / 1e6;
}

/** The part of a STEP file that is texture (MB), or `null` for a bin that has none. */
export function textureStepMb(params: BinParams): number | null {
  const size = floorTextureStepMb(params) + wallTextureStepMb(params);
  return size > 0 || wallTextureHoleSides(params).length > 0 ? size : null;
}

export function withoutTexture(params: BinParams): BinParams {
  if (params.floorTexture === undefined && params.wallTexture === undefined) return params;
  const { floorTexture: _floorTexture, wallTexture: _wallTexture, ...rest } = params;
  return rest;
}
