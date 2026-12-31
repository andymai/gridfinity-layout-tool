/**
 * The texture on the outside of the walls, as solids that are cut from the
 * finished bin.
 *
 * Each cutter is the relief of the floor with its heights turned round: the pad
 * reaches the valleys, and the tops stop just below the face of the wall. Its
 * edges run diagonally, so they need no support in a print. A straight edge over
 * the cut rests on the point of each square, a bridge of a few millimetres.
 *
 * What a wall carries comes from sections of the finished mesh, not from a list
 * of features. A square stays only where the wall is solid at its face and
 * behind the valleys, and where nothing stands out from it.
 */

import type { BinParams } from '@/shared/types/bin';
import { TEXTURE_BORDER_MM } from '@/shared/utils/floorTexturePlan';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { reliefSolid, type ReliefSolid } from '@/shared/utils/reliefSolid';
import type { ReliefSection } from '@/shared/utils/reliefSections';
import type { ReliefObstacle } from '@/shared/utils/textureRelief';
import {
  planWallRelief,
  resolveWallTexture,
  WALL_TEXTURE_BACK_MM,
  WALL_TEXTURE_TIP_MM,
  wallTextureFaces,
  type WallTextureFace,
} from '@/shared/utils/wallTexturePlan';
import { planeSection } from './planeSection';
import { computeWallTextLayouts } from './wallTextLayout';
import type { BinDimensions } from './pipeline/types';

/** How far the cutter reaches out of the wall (mm). */
const OUTSIDE_MM = 1;
/** Sections lie this far beside the plane that they ask about, clear of its own faces (mm). */
export const SECTION_BESIDE_MM = 0.05;
/** An edge can lie that much nearer in a section than on the wall, which already has its border. */
export const SECTION_GAP_MM = TEXTURE_BORDER_MM - SECTION_BESIDE_MM;

export interface WallTextureSource {
  readonly params: BinParams;
  readonly dim: BinDimensions;
  /** Middle of a mesh that no longer stands in bin coordinates. */
  readonly origin?: { readonly x: number; readonly y: number };
}

type Point = readonly [number, number, number];

/** A wall's own frame: `u` along it, `v` up from its foot, `d` into it. */
interface WallFrame {
  readonly toWall: (x: number, y: number, z: number) => Point;
  readonly toBin: (point: Point) => Point;
}

function wallFrame(face: WallTextureFace, { params, dim, origin }: WallTextureSource): WallFrame {
  const { x, y, inX, inY, flare } = face;
  const slant = resolveSlant(params);
  const lean = slant ? slant.k * slant.sign : 0;
  const [alongX, alongY] = [-inY, inX];
  const middle = (v: number): readonly [number, number] => [
    x - inX * flare * v + (slant?.axis === 'x' ? lean * v : 0) - (origin?.x ?? 0),
    y - inY * flare * v + (slant?.axis === 'y' ? lean * v : 0) - (origin?.y ?? 0),
  ];
  return {
    toWall: (px, py, pz) => {
      const v = pz - dim.baseOffsetZ;
      const [mx, my] = middle(v);
      const [dx, dy] = [px - mx, py - my];
      return [dx * alongX + dy * alongY, v, dx * inX + dy * inY];
    },
    toBin: ([u, v, d]) => {
      const [mx, my] = middle(v);
      return [mx + u * alongX + d * inX, my + u * alongY + d * inY, v + dim.baseOffsetZ];
    },
  };
}

function captionObstacles(
  layouts: ReturnType<typeof computeWallTextLayouts>,
  face: WallTextureFace
): ReliefObstacle[] {
  const along = face.inY !== 0 ? -face.inY : face.inX;
  return layouts
    .filter((text) => text.side === face.side && text.face === 'outside')
    .map(({ centerU, centerZ, textW, textH }) => ({
      kind: 'rect',
      x0: along * centerU - textW / 2,
      x1: along * centerU + textW / 2,
      y0: centerZ - textH / 2,
      y1: centerZ + textH / 2,
    }));
}

/** One cutter for each wall with room for the texture, in the frame of `mesh`. */
export function wallTextureCutters(
  mesh: { readonly positions: Float32Array; readonly indices: Uint32Array },
  source: WallTextureSource
): readonly ReliefSolid[] {
  const { params, dim } = source;
  const texture = resolveWallTexture(params);
  if (!texture) return [];
  const wallMm = dim.wallHeight + dim.collarHeight;
  const faces = wallTextureFaces(params, texture, { ...dim, wallMm, taper: dim.overhang.taper });
  const captions = computeWallTextLayouts(params, dim);
  const depths = [
    SECTION_BESIDE_MM,
    texture.depthMm + WALL_TEXTURE_BACK_MM - SECTION_BESIDE_MM,
    -SECTION_BESIDE_MM,
  ];
  return faces.flatMap((face): ReliefSolid[] => {
    const frame = wallFrame(face, source);
    const [front, back, outside] = planeSection(mesh, frame.toWall, depths);
    const sections: ReliefSection[] = [
      { edges: front, solid: true, gapMm: SECTION_GAP_MM },
      { edges: back, solid: true, gapMm: 0 },
      { edges: outside, solid: false, gapMm: SECTION_GAP_MM },
    ];
    const obstacles = captionObstacles(captions, face);
    const plan = planWallRelief(texture, face, wallMm, { obstacles, sections });
    if (!plan) return [];
    const heights = { bottomZ: -OUTSIDE_MM, padZ: texture.depthMm, topZ: WALL_TEXTURE_TIP_MM };
    const relief = reliefSolid([{ plan, heights }]);
    return [{ ...relief, points: relief.points.map(frame.toBin) }];
  });
}
