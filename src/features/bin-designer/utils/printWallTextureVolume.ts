import type { BinParams } from '../types';
import { isPartialMask } from '@/shared/utils/cellMask';
import { lowFrontReachMm, type LowFrontPlan } from '@/shared/utils/lowFrontPlan';
import { resolveWallPatternSides } from '@/shared/utils/wallPatternSides';
import { reliefVolume, type ReliefObstacle } from '@/shared/utils/textureRelief';
import { wallOpeningRects } from '@/shared/utils/wallOpenings';
import {
  planWallRelief,
  resolveWallTexture,
  WALL_TEXTURE_TIP_MM,
  wallTextureFaces,
  type WallTextureDims,
  type WallTextureFace,
} from '@/shared/utils/wallTexturePlan';

/** What a low front takes from the wall behind `face`, as an outline round it. */
function lowFrontObstacle(
  plan: LowFrontPlan,
  { side, inX, inY }: WallTextureFace,
  wallMm: number
): readonly ReliefObstacle[] {
  const { sillZ, stepZ, spanMm, widthMm } = plan;
  if (side === plan.side) {
    const [x0, x1] = [-widthMm / 2, widthMm / 2];
    return [{ kind: 'rect', x0, x1, y0: sillZ, y1: wallMm }];
  }
  const alongX = inY !== 0;
  if (alongX === (plan.side === 'front' || plan.side === 'back')) return [];
  const atLowEnd = plan.side === 'front' || plan.side === 'left' ? -1 : 1;
  const along = (alongX ? -inY : inX) * atLowEnd;
  const outer = along * (spanMm / 2);
  const heights = [sillZ + 1e-6, stepZ, wallMm];
  const edge = heights.map((z) => [outer - along * lowFrontReachMm(plan, z), z] as const);
  return [{ kind: 'ring', points: [[outer, sillZ], ...edge, [outer, wallMm]] }];
}

export interface WallTextureCut {
  readonly volumeMm3: number;
  readonly areaMm2: number;
}

/**
 * Material that the wall texture takes away. The worker reads what is in
 * the way from the finished mesh, and this takes it from the design. A wall with
 * a hole pattern has little room left, so it counts as smooth.
 */
export function wallTextureCut(
  params: BinParams,
  dims: WallTextureDims,
  lowFront: LowFrontPlan | null
): WallTextureCut {
  const cut = { volumeMm3: 0, areaMm2: 0 };
  const texture = resolveWallTexture(params);
  if (!texture) return cut;
  const holes = params.wallPattern.enabled ? resolveWallPatternSides(params.wallPattern) : null;
  const plain = params.base.solid || isPartialMask(params.cellMask);
  for (const face of wallTextureFaces(params, texture, dims)) {
    if (holes?.[face.side]) continue;
    const along = face.inY !== 0 ? -face.inY : face.inX;
    const span = face.inY !== 0 ? dims.innerW : dims.innerD;
    const openings = plain
      ? []
      : wallOpeningRects(params, face.side, span, dims.wallMm, params.style === 'slotted');
    const obstacles = openings.map(({ minU, maxU, minZ, maxZ }): ReliefObstacle => {
      const [x0, x1] = along > 0 ? [minU, maxU] : [-maxU, -minU];
      return { kind: 'rect', x0, x1, y0: minZ, y1: maxZ };
    });
    if (lowFront) obstacles.push(...lowFrontObstacle(lowFront, face, dims.wallMm));
    const plan = planWallRelief(texture, face, dims.wallMm, { obstacles });
    if (!plan) continue;
    cut.volumeMm3 += reliefVolume(plan, texture.depthMm, WALL_TEXTURE_TIP_MM);
    cut.areaMm2 += reliefVolume(plan, 1, 1);
  }
  return cut;
}
