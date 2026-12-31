import type { BinParams } from '@/features/bin-designer/types';
import { designTexturePlans } from '@/features/bin-designer/utils/printFloorTextureVolume';
import { wallTexturePlans } from '@/features/bin-designer/utils/printWallTextureVolume';
import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import { resolveLowFront } from '@/shared/utils/lowFrontPlan';
import { lidTopFace, planLidRelief, resolveLidTexture } from '@/shared/utils/lidTexturePlan';

function lidTextureShows(params: BinParams): boolean {
  const texture = resolveLidTexture(params);
  const face = lidTopFace(params);
  if (texture === null || face === null) return false;
  return planLidRelief(texture, face, { obstacles: [] }) !== null;
}

/**
 * The low front, its label and the textures that the design has on, but that
 * its other settings leave out of the print. Each is the path of its setting.
 */
export function idleSettings(params: BinParams): readonly string[] {
  const { lowFront, floorTexture, wallTexture, lid } = params;
  const idle: string[] = [];
  if (lowFront && resolveLowFront(params) === null) idle.push('lowFront');
  else if (planLowFrontLabel(params).problem !== null) idle.push('lowFront.label');
  if (floorTexture && designTexturePlans(params).length === 0) idle.push('floorTexture');
  if (wallTexture && wallTexturePlans(params).length === 0) idle.push('wallTexture');
  if (lid.enabled && lid.texture && !lidTextureShows(params)) idle.push('lid.texture');
  return idle;
}
