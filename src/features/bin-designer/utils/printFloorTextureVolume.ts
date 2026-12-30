import type { BinParams } from '../types';
import type { CompartmentInterior } from '@/shared/utils/compartmentCavities';
import {
  floorTextureRegions,
  maskedFloorRects,
  resolveFloorTexture,
  TEXTURE_BORDER_MM,
  TEXTURE_PAD_MM,
  textureShape,
} from '@/shared/utils/floorTexturePlan';
import { interiorFilletRadiusMm } from '@/shared/utils/interiorFillet';
import type { ScoopRamp } from './printScoopVolume';
import { planRelief, reliefVolume, type ReliefObstacle } from '@/shared/utils/textureRelief';

/** Material that the floor texture adds (mm³), before the drainage holes go through it. */
export function floorTextureVolume(
  params: BinParams,
  interior: CompartmentInterior,
  floorMm: number,
  ramps: readonly ScoopRamp[]
): number {
  const texture = resolveFloorTexture(params);
  if (!texture || interior.innerW <= 0 || interior.innerD <= 0) return 0;
  const { sizeMm, heightMm } = textureShape(texture);
  const covered = [...maskedFloorRects(params), ...ramps.map(({ foot }) => foot)];
  const obstacles = covered.map((rect): ReliefObstacle => ({ kind: 'rect', ...rect }));
  return floorTextureRegions(params, interior, floorMm).reduce((sum, { outline }) => {
    const plan = planRelief({
      outline,
      obstacles,
      pattern: texture.pattern,
      sizeMm,
      gapMm: TEXTURE_BORDER_MM + interiorFilletRadiusMm(params),
    });
    return plan ? sum + reliefVolume(plan, TEXTURE_PAD_MM, heightMm) : sum;
  }, 0);
}
