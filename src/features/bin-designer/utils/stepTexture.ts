import type { BinParams } from '../types';
import type { TexturePattern } from '../types/texture';
import { compartmentInterior } from '@/shared/utils/compartmentCavities';
import { resolveFloorTexture, textureShape, TEXTURE_PAD_MM } from '@/shared/utils/textureShape';
import { isSocketlessBase } from '@/shared/types/bin';
import { resolveOverhang } from '@/shared/utils/overhang';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';
import { reliefSolid } from '@/shared/utils/reliefSolid';
import {
  lidReliefHeights,
  lidTopFace,
  planLidRelief,
  resolveLidTexture,
} from '@/shared/utils/lidTexturePlan';
import { resolveWallTexture, WALL_TEXTURE_TIP_MM } from '@/shared/utils/wallTexturePlan';
import type { BinExportParts } from './binExportParts';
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

/** The same for a face of a pit in a lid, which also adds an edge to the top round it. */
const LID_FACE_BYTES: Readonly<Record<TexturePattern, number>> = { diamond: 3400, ribs: 8500 };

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

/** The same for the lid, without what its holes and its text leave out. */
function lidTextureStepMb(params: BinParams): number {
  const texture = resolveLidTexture(params);
  const face = texture && lidTopFace(params);
  const plan = face && planLidRelief(texture, face, { obstacles: [] });
  if (!plan) return 0;
  const { points, faces } = reliefSolid([{ plan, heights: lidReliefHeights(texture) }]);
  const inLid = faces.filter((face) => face.some((i) => points[i][2] > 0));
  return (inLid.length * LID_FACE_BYTES[texture.pattern]) / 1e6;
}

/** The part of a STEP file that is texture (MB), or `null` when no part in it has one. */
export function textureStepMb(params: BinParams, parts: BinExportParts = 'all'): number | null {
  const lid = parts === 'bin' ? 0 : lidTextureStepMb(params);
  if (parts === 'lid') return lid > 0 ? lid : null;
  const size = floorTextureStepMb(params) + wallTextureStepMb(params) + lid;
  return size > 0 || wallTextureHoleSides(params).length > 0 ? size : null;
}

export function withoutTexture(params: BinParams): BinParams {
  const { floorTexture, wallTexture, ...rest } = params;
  const { texture, ...lid } = params.lid;
  if (!floorTexture && !wallTexture && !texture) return params;
  return texture ? { ...rest, lid } : rest;
}
