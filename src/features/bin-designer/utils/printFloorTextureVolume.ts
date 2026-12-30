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
import {
  planRelief,
  reliefVolume,
  type ReliefObstacle,
  type ReliefPlan,
} from '@/shared/utils/textureRelief';

/** The relief on each compartment's floor, as the worker lays it out. */
export function floorTexturePlans(
  params: BinParams,
  interior: CompartmentInterior,
  floorMm: number,
  ramps: readonly ScoopRamp[]
): readonly ReliefPlan[] {
  const texture = resolveFloorTexture(params);
  if (!texture || interior.innerW <= 0 || interior.innerD <= 0) return [];
  const covered = [...maskedFloorRects(params), ...ramps.map(({ foot }) => foot)];
  const obstacles = covered.map((rect): ReliefObstacle => ({ kind: 'rect', ...rect }));
  return floorTextureRegions(params, interior, floorMm).flatMap(({ outline }) => {
    const plan = planRelief({
      outline,
      obstacles,
      pattern: texture.pattern,
      sizeMm: textureShape(texture).sizeMm,
      gapMm: TEXTURE_BORDER_MM + interiorFilletRadiusMm(params),
    });
    return plan ? [plan] : [];
  });
}

/** Material that the floor texture adds (mm³), before the drainage holes go through it. */
export function floorTextureVolume(...args: Parameters<typeof floorTexturePlans>): number {
  const texture = resolveFloorTexture(args[0]);
  if (!texture) return 0;
  const { heightMm } = textureShape(texture);
  return floorTexturePlans(...args).reduce(
    (sum, plan) => sum + reliefVolume(plan, TEXTURE_PAD_MM, heightMm),
    0
  );
}
