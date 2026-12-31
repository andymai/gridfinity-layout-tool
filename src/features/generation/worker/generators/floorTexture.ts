/**
 * The raised texture on the floor of a bin, as a solid of its own.
 *
 * The foot of the pad lies inside the floor. A preview needs no boolean for
 * that, because the floor hides it. An export needs one closed surface.
 *
 * In a mesh, the drainage holes come from a section of the bin just below its
 * floor. That covers each hole pattern without a second description of it.
 */

import { translate } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { BinParams } from '@/shared/types/bin';
import type { RegionBounds } from '@/shared/utils/convexRegion';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { cutoutOutlineRing } from '@/shared/utils/cutoutOutline';
import { hasDividerLean } from '@/shared/utils/dividerOverrides';
import {
  floorTextureRegions,
  maskedFloorRects,
  TEXTURE_BORDER_MM,
} from '@/shared/utils/floorTexturePlan';
import { resolveFloorTexture, TEXTURE_PAD_MM, textureShape } from '@/shared/utils/textureShape';
import { raisedBuildList } from '@/shared/utils/raisedBuildPlan';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { reliefSolid, type ReliefSolid } from '@/shared/utils/reliefSolid';
import { planRelief, type ReliefObstacle } from '@/shared/utils/textureRelief';
import { buildFloorPattern } from './floorPatternBuilder';
import { rampKeepOuts, standingFeatureKeepOuts } from './floorPatterns';
import { computeFloorTextLayout, floorFixtureRects, toRect } from './floorTextLayout';
import { taperInsetAt } from './overhang';
import { reliefManifold } from './reliefSolids';
import type { BinDimensions } from './pipeline/types';

/** How deep the pad reaches into the floor, on a floor that is thick enough (mm). */
const ROOT_MM = 0.4;
/** The section that finds the holes lies this far below the floor (mm). */
const SECTION_DROP_MM = 0.05;
/** The texture stops this far from the edge of a hole, so the two never share a wall (mm). */
const HOLE_MARGIN_MM = 0.1;

/** The texture at one floor height, in bin coordinates: Z=0 at the underside of the bin. */
export interface TextureLevel {
  readonly solid: ReliefSolid;
  readonly floorZ: number;
  readonly topZ: number;
}

export interface TextureSource {
  readonly params: BinParams;
  readonly dim: BinDimensions;
  /** Limits the texture to one piece of a split bin, in bin coordinates. */
  readonly within?: RegionBounds;
  /** Middle of a mesh that no longer stands in bin coordinates. */
  readonly origin?: { readonly x: number; readonly y: number };
}

function floorObstacles(params: BinParams, dim: BinDimensions, heightMm: number): ReliefObstacle[] {
  const floorZ = dim.floorThickness;
  const standing = hasDividerLean(params.compartments)
    ? standingFeatureKeepOuts(params, dim, { z0: floorZ, z1: floorZ + heightMm })
    : rampKeepOuts(params, dim);
  const caption = computeFloorTextLayout(params, dim)?.ink;
  const rects = [...standing.map((k) => toRect(k, dim)), ...floorFixtureRects(params, dim)].map(
    ({ minU, maxU, minZ, maxZ }): RegionBounds => ({ x0: minU, x1: maxU, y0: minZ, y1: maxZ })
  );
  if (caption) {
    rects.push({ x0: caption.minX, x1: caption.maxX, y0: caption.minY, y1: caption.maxY });
  }
  const shapes = raisedBuildList(params.raisedShapes, { floorZ, ceilingZ: dim.interiorHeight })
    .flatMap(expandCutoutArray)
    .flatMap((shape): ReliefObstacle[] => {
      const ring = cutoutOutlineRing(shape);
      return ring
        ? [{ kind: 'ring', points: ring.map(([x, y]) => [x - dim.innerW / 2, y - dim.innerD / 2]) }]
        : [];
    });
  return [
    ...[...rects, ...maskedFloorRects(params)].map((r): ReliefObstacle => ({ kind: 'rect', ...r })),
    ...shapes,
  ];
}

export function textureLevels({
  params,
  dim,
  within,
  origin,
}: TextureSource): readonly TextureLevel[] {
  const texture = resolveFloorTexture(params);
  if (!texture || dim.innerW <= 0 || dim.innerD <= 0) return [];
  const { sizeMm, heightMm } = textureShape(texture);
  const obstacles = floorObstacles(params, dim, heightMm);
  const slant = resolveSlant(params);
  const taper = dim.overhang.taper;
  const rootMm = Math.min(ROOT_MM, dim.floorThickness / 2);

  const byRaise = new Map<number, ReturnType<typeof floorTextureRegions>>();
  for (const region of floorTextureRegions(params, dim, dim.floorThickness)) {
    byRaise.set(region.raiseMm, [...(byRaise.get(region.raiseMm) ?? []), region]);
  }
  return [...byRaise].flatMap(([raiseMm, regions]): TextureLevel[] => {
    const floorZ = dim.floorThickness + raiseMm;
    const heights = {
      bottomZ: floorZ - rootMm,
      padZ: floorZ + TEXTURE_PAD_MM,
      topZ: floorZ + heightMm,
    };
    // A slanted bin leans with its height, and the level of the floor stays level.
    const lean = (z: number): readonly [number, number] => {
      if (!slant) return [0, 0];
      const shift = slant.k * slant.sign * z;
      return slant.axis === 'x' ? [shift, 0] : [0, shift];
    };
    const [low, high] = [lean(heights.bottomZ), lean(heights.topZ)];
    const [dx, dy] = [dim.innerOffsetX, dim.innerOffsetY];
    const piece = within && {
      x0: within.x0 - dx - Math.min(low[0], high[0]),
      x1: within.x1 - dx - Math.max(low[0], high[0]),
      y0: within.y0 - dy - Math.min(low[1], high[1]),
      y1: within.y1 - dy - Math.max(low[1], high[1]),
    };
    const inset = (side: number): number =>
      taper ? taperInsetAt(taper, side, floorZ, dim.wallHeight + dim.collarHeight) : 0;
    const walls: ReliefObstacle[] = taper
      ? [
          {
            x0: -dim.innerW,
            x1: -dim.innerW / 2 + inset(taper.left),
            y0: -dim.innerD,
            y1: dim.innerD,
          },
          {
            x0: dim.innerW / 2 - inset(taper.right),
            x1: dim.innerW,
            y0: -dim.innerD,
            y1: dim.innerD,
          },
          {
            x0: -dim.innerW,
            x1: dim.innerW,
            y0: -dim.innerD,
            y1: -dim.innerD / 2 + inset(taper.front),
          },
          {
            x0: -dim.innerW,
            x1: dim.innerW,
            y0: dim.innerD / 2 - inset(taper.back),
            y1: dim.innerD,
          },
        ].map((r) => ({ kind: 'rect', ...r }))
      : [];
    const plans = regions.flatMap(({ outline }) => {
      const plan = planRelief({
        outline,
        obstacles: [...obstacles, ...walls],
        pattern: texture.pattern,
        sizeMm,
        straightEdges: texture.straightEdges,
        gapMm: TEXTURE_BORDER_MM,
        ...(piece ? { within: piece } : {}),
      });
      return plan ? [{ plan, heights }] : [];
    });
    if (plans.length === 0) return [];
    const relief = reliefSolid(plans);
    const solid: ReliefSolid = {
      ...relief,
      points: relief.points.map(([x, y, z]) => {
        const [sx, sy] = lean(z);
        return [
          x + dx + sx - (origin?.x ?? 0),
          y + dy + sy - (origin?.y ?? 0),
          z + dim.baseOffsetZ,
        ];
      }),
    };
    const lift = dim.baseOffsetZ;
    return [{ solid, floorZ: floorZ + lift, topZ: floorZ + heightMm + lift }];
  });
}

/** The texture of each level, without the parts that lie over a hole in the floor. */
export function levelsOverFloor(
  module: ManifoldToplevel,
  levels: readonly TextureLevel[],
  bin: Manifold | null
): Manifold[] {
  return levels.map((level) => {
    const whole = reliefManifold(module, level.solid);
    if (!bin) return whole;
    const section = bin.slice(level.floorZ - SECTION_DROP_MM);
    const floor = section.offset(-HOLE_MARGIN_MM, 'Miter');
    const column = floor.extrude(level.topZ - level.floorZ + 4 * ROOT_MM);
    const placed = column.translate([0, 0, level.floorZ - 2 * ROOT_MM]);
    const kept = whole.intersect(placed);
    for (const made of [whole, section, floor, column, placed]) made.delete();
    return kept;
  });
}

/** The bin's own drainage holes, tall enough to pass through the texture. */
export function holeTools({ params, dim }: TextureSource, heightMm: number): Shape3D[] {
  const { cuts } = buildFloorPattern({ params, dimensions: dim, originToTag: new Map() }, heightMm);
  return cuts.map(({ tool }) => {
    const placed = translate(tool, [0, 0, dim.baseOffsetZ]);
    tool.delete();
    return placed;
  });
}
