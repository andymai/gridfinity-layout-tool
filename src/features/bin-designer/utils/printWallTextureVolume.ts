import type { BinParams } from '../types';
import { isKumikoPattern, WALL_PATTERN_SIDES } from '../types';
import { MAX_PLATE_THICKNESS_MM } from '../types/base';
import { binDimensions, collarHeightMm } from '@/shared/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';
import { lowFrontReachMm, resolveLowFront, type LowFrontPlan } from '@/shared/utils/lowFrontPlan';
import { overhangExpansion, resolveOverhang } from '@/shared/utils/overhang';
import { TEXTURE_BORDER_MM } from '@/shared/utils/floorTexturePlan';
import { getSlotFreeWalls, isSlottedBody } from '@/shared/utils/slotFreeWalls';
import { getEffectiveSlotDimensions, resolveBinFloorMm } from '@/shared/utils/slotMath';
import { resolveWallPatternSides } from '@/shared/utils/wallPatternSides';
import { reliefVolume } from '@/shared/utils/reliefSolid';
import type { ReliefObstacle, ReliefPlan } from '@/shared/utils/textureRelief';
import { wallOpeningRects } from '@/shared/utils/wallOpenings';
import { evenWallSlots } from '@/shared/utils/wallSlots';
import {
  planWallRelief,
  resolveWallTexture,
  WALL_TEXTURE_BACK_MM,
  WALL_TEXTURE_TIP_MM,
  wallTextureFaces,
  type WallSide,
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

function wallDims(params: BinParams): WallTextureDims {
  const { outerW, outerD, wallHeight } = binDimensions(params);
  const overhang = resolveOverhang(isPartialMask(params.cellMask) ? undefined : params.overhang);
  const { addW, addD } = overhangExpansion(overhang);
  return {
    innerW: outerW + addW - 2 * params.wallThickness,
    innerD: outerD + addD - 2 * params.wallThickness,
    innerOffsetX: 0,
    innerOffsetY: 0,
    wallMm: wallHeight + collarHeightMm(params),
    taper: overhang.taper,
  };
}

/**
 * The divider slots of one wall, where the wall behind them is too thin for the
 * texture. A custom shape gets no slots, and a custom grid is left out.
 */
function slotObstacles(
  params: BinParams,
  { side, lengthMm }: WallTextureFace,
  dims: WallTextureDims,
  depthMm: number
): readonly ReliefObstacle[] {
  const { slotConfig, dividerPieces, wallThickness } = params;
  const cut = isSlottedBody(params) && !isPartialMask(params.cellMask);
  if (!cut || slotConfig.layout === 'custom') return [];
  const { slotWidth, slotDepth } = getEffectiveSlotDimensions(
    wallThickness,
    dividerPieces.thickness,
    dividerPieces.clearance
  );
  if (wallThickness - slotDepth >= depthMm + WALL_TEXTURE_BACK_MM) return [];
  // Nobody sees a slot from outside, so the texture needs no border beside it.
  const half = slotWidth / 2 - TEXTURE_BORDER_MM;
  return evenWallSlots(params, side, dims)
    .filter((at) => Math.abs(at) < lengthMm / 2)
    .map((at) => ({
      kind: 'rect',
      x0: at - half,
      x1: at + half,
      y0: resolveBinFloorMm(params) + TEXTURE_BORDER_MM,
      y1: dims.wallMm,
    }));
}

/** The textured walls that also have a hole pattern. A wall with divider slots gets no holes. */
export function wallTextureHoleSides(params: BinParams): readonly WallSide[] {
  const { wallPattern, wallThickness } = params;
  const texture = resolveWallTexture(params);
  if (!texture || !wallPattern.enabled) return [];
  if (isKumikoPattern(wallPattern.pattern) && wallThickness > MAX_PLATE_THICKNESS_MM) return [];
  const holes = resolveWallPatternSides(wallPattern);
  const free = getSlotFreeWalls(params);
  return WALL_PATTERN_SIDES.filter((side) => texture.sides[side] && holes[side] && free[side]);
}

/**
 * The relief on each textured wall. The worker reads what is in the way from
 * the finished mesh, and this takes it from the design. A wall with a hole
 * pattern has little room left, so it counts as smooth.
 */
export function wallTexturePlans(params: BinParams): readonly ReliefPlan[] {
  const texture = resolveWallTexture(params);
  if (!texture) return [];
  const dims = wallDims(params);
  const lowFront = resolveLowFront(params);
  const holes = wallTextureHoleSides(params);
  const plain = params.base.solid || isPartialMask(params.cellMask);
  return wallTextureFaces(params, texture, dims).flatMap((face) => {
    if (holes.includes(face.side)) return [];
    const along = face.inY !== 0 ? -face.inY : face.inX;
    const span = face.inY !== 0 ? dims.innerW : dims.innerD;
    const openings = plain
      ? []
      : wallOpeningRects(params, face.side, span, dims.wallMm, params.style === 'slotted');
    const obstacles = openings.map(({ minU, maxU, minZ, maxZ }): ReliefObstacle => {
      const [x0, x1] = along > 0 ? [minU, maxU] : [-maxU, -minU];
      return { kind: 'rect', x0, x1, y0: minZ, y1: maxZ };
    });
    obstacles.push(...slotObstacles(params, face, dims, texture.depthMm));
    if (lowFront) obstacles.push(...lowFrontObstacle(lowFront, face, dims.wallMm));
    return planWallRelief(texture, face, dims.wallMm, { obstacles }) ?? [];
  });
}

/** Material that the wall texture takes away, and the area that it covers. */
export function wallTextureCut(params: BinParams): {
  readonly volumeMm3: number;
  readonly areaMm2: number;
} {
  const depthMm = resolveWallTexture(params)?.depthMm ?? 0;
  return wallTexturePlans(params).reduce(
    ({ volumeMm3, areaMm2 }, plan) => ({
      volumeMm3: volumeMm3 + reliefVolume(plan, depthMm, WALL_TEXTURE_TIP_MM),
      areaMm2: areaMm2 + reliefVolume(plan, 1, 1),
    }),
    { volumeMm3: 0, areaMm2: 0 }
  );
}
