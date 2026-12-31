import type { BinParams } from '../types';
import { isFeatureActive } from '@/shared/constraints';
import { compartmentInterior, type CompartmentInterior } from '@/shared/utils/compartmentCavities';
import {
  floorTextureRegions,
  maskedFloorRects,
  TEXTURE_BORDER_MM,
} from '@/shared/utils/floorTexturePlan';
import { resolveFloorTexture, TEXTURE_PAD_MM, textureShape } from '@/shared/utils/textureShape';
import { interiorFilletRadiusMm } from '@/shared/utils/interiorFillet';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';
import { scoopRamps, type ScoopRamp } from './printScoopVolume';
import { reliefVolume } from '@/shared/utils/reliefSolid';
import { planRelief, type ReliefObstacle, type ReliefPlan } from '@/shared/utils/textureRelief';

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
      straightEdges: texture.straightEdges,
      gapMm: TEXTURE_BORDER_MM + interiorFilletRadiusMm(params),
    });
    return plan ? [plan] : [];
  });
}

/** The same plans from the design alone, for a caller that has measured nothing yet. */
export function designTexturePlans(params: BinParams): readonly ReliefPlan[] {
  const interior = compartmentInterior(params);
  const walls = 2 * params.wallThickness;
  const ramps = isFeatureActive(params, 'scoop')
    ? scoopRamps(params, interior.innerW + walls, interior.innerD + walls)
    : [];
  return floorTexturePlans(params, interior, resolveBinFloorMm(params), ramps);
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
