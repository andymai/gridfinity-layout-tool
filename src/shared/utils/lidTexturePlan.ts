/**
 * The texture on the top of a lid: pits or grooves in the plate, with a flat
 * strip between them. Most lids print with that face on the bed, where points
 * that stand up would hold nothing. A bin can also stand on the strips.
 */

import type { BinParams, TexturePattern } from '@/shared/types/bin';
import { isSlideLid } from '@/shared/types/bin';
import { TEXTURE_BORDER_MM } from './floorTexturePlan';
import { shouldGenerateLid } from './lidCompatibility';
import {
  LID_CUTOUT_WALL_MARGIN_MM,
  lidCutoutHostFace,
  lidCutoutWindow,
  STACK_INSET_BOT,
} from './lidCutoutPlan';
import { lidOuterFootprint } from './lidOuterFootprint';
import { reliefTopInset, type ReliefHeights } from './reliefSolid';
import { textureSquareMm } from './textureShape';
import { planRelief, type ReliefPlan, type ReliefSpec } from './textureRelief';
import {
  cutTextureDepthMm,
  LEAST_TEXTURE_PATCH,
  WALL_TEXTURE_BACK_MM,
  WALL_TEXTURE_WALL_MM,
} from './wallTexturePlan';

/** A plate as thick as this gives each size of texture its full depth (mm). */
export const LID_TEXTURE_PLATE_MM = WALL_TEXTURE_WALL_MM;

/** Width of the flat strip between two pits, which is two lines of a common nozzle (mm). */
const STRIP_MM = 0.8;
/** Thickness of the cutter outside the lid (mm). */
const CUTTER_PAD_MM = 0.2;

export interface LidTexture {
  readonly pattern: TexturePattern;
  /** Side of one square of the lattice (mm). */
  readonly sizeMm: number;
  readonly depthMm: number;
  readonly straightEdges: boolean;
}

/** The flat top that carries the texture, in the frame of the lid. */
export interface LidTopFace {
  readonly widthMm: number;
  readonly depthMm: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly topZ: number;
}

/** Null where a stack grid covers the top, or where a glued baseplate goes on it. */
export function lidTopFace(params: BinParams): LidTopFace | null {
  const { lid, gridUnitMm } = params;
  const { topZ } = lidCutoutHostFace(params);
  if (isSlideLid(lid)) {
    const window = lidCutoutWindow(params);
    return (
      window && {
        widthMm: window.spanW + 2 * LID_CUTOUT_WALL_MARGIN_MM,
        depthMm: window.spanD + 2 * LID_CUTOUT_WALL_MARGIN_MM,
        centerX: window.offsetX,
        centerY: window.offsetY,
        topZ,
      }
    );
  }
  if (lid.stackableTop) {
    if (!lid.stackLipOnly || lid.separateStackPlate) return null;
    return {
      widthMm: params.width * gridUnitMm - 2 * STACK_INSET_BOT,
      depthMm: params.depth * (params.gridUnitMmY ?? gridUnitMm) - 2 * STACK_INSET_BOT,
      centerX: 0,
      centerY: 0,
      topZ,
    };
  }
  const { widthMm, depthMm, offsetX, offsetY } = lidOuterFootprint(params);
  const rim = lid.tray.enabled ? 2 * lid.tray.wallMm : 0;
  return {
    widthMm: widthMm - rim,
    depthMm: depthMm - rim,
    centerX: offsetX,
    centerY: offsetY,
    topZ,
  };
}

/** Thickness of the plate under the top: the floor of a tray, or the whole plate (mm). */
export const lidPlateMm = (params: BinParams): number =>
  Math.round(lidCutoutHostFace(params).thickness * 100) / 100;

export function resolveLidTexture(params: BinParams): LidTexture | null {
  const { texture } = params.lid;
  if (!texture || !shouldGenerateLid(params) || lidTopFace(params) === null) return null;
  const sizeMm = textureSquareMm(texture);
  const depthMm = cutTextureDepthMm(sizeMm, lidCutoutHostFace(params).thickness);
  if (depthMm === null) return null;
  const { pattern, straightEdges = false } = texture;
  return { pattern, sizeMm, depthMm, straightEdges };
}

/** Heights of the cutter, measured down from the top of the lid. */
export function lidReliefHeights({ pattern, sizeMm, depthMm }: LidTexture): ReliefHeights {
  const slope = reliefTopInset(pattern) * sizeMm;
  const padZ = (-depthMm * STRIP_MM) / (2 * slope - STRIP_MM);
  return { bottomZ: padZ - CUTTER_PAD_MM, padZ, topZ: depthMm };
}

/** Depths of the planes that must be solid, and of those that must be clear (mm). */
export function lidReliefDepths(texture: LidTexture): {
  readonly solid: readonly number[];
  readonly clear: readonly number[];
} {
  const { bottomZ, topZ } = lidReliefHeights(texture);
  return { solid: [0, topZ + WALL_TEXTURE_BACK_MM], clear: [0, bottomZ] };
}

/** The squares of the pits, in millimetres from the middle of the face. */
export function planLidRelief(
  { pattern, sizeMm, straightEdges }: LidTexture,
  { widthMm, depthMm }: LidTopFace,
  marks: Pick<ReliefSpec, 'obstacles' | 'sections'>
): ReliefPlan | null {
  const [x, y] = [widthMm / 2, depthMm / 2];
  return planRelief({
    ...marks,
    outline: [
      [-x, -y],
      [x, -y],
      [x, y],
      [-x, y],
    ],
    pattern,
    sizeMm,
    straightEdges,
    gapMm: TEXTURE_BORDER_MM,
    leastPatch: LEAST_TEXTURE_PATCH,
  });
}
