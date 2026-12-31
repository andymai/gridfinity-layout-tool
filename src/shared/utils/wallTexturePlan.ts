/**
 * Which outer walls of a bin carry a texture, how deep it goes, and where each
 * of those walls stands.
 *
 * A bin cannot grow outward in its grid, so the texture is cut into the wall:
 * the points stay just below the face, and the valleys go in.
 */

import type { BinParams, TexturePattern, WallPatternSides } from '@/shared/types/bin';
import { isEffectiveTile } from '@/shared/types/bin';
import { BOX_CORNER_RADIUS, CLEARANCE } from '@/shared/generation/generatorConstants';
import { isPartialMask } from '@/shared/utils/cellMask';
import { maskEdgesMm } from '@/shared/utils/maskEdgeGeometry';
import type { ResolvedTaper } from '@/shared/utils/overhang';
import { TEXTURE_BORDER_MM } from '@/shared/utils/floorTexturePlan';
import { planRelief, type ReliefPlan, type ReliefSpec } from '@/shared/utils/textureRelief';
import { textureSquareMm } from '@/shared/utils/textureShape';

/** Wall that stays behind the valleys (mm). */
export const WALL_TEXTURE_BACK_MM = 0.8;
/** A smaller patch between holes looks like a fault in the print (squares). */
export const LEAST_TEXTURE_PATCH = 12;
/** The points stop this far below the face, so that no face of the cut lies in it (mm). */
export const WALL_TEXTURE_TIP_MM = 0.1;
/** A wall as thick as this gives each size of texture its full depth (mm). */
export const WALL_TEXTURE_WALL_MM = 2;
/** A shallower relief does not show in a print (mm). */
const LEAST_DEPTH_MM = 0.3;
/** Depth for each mm of square. The faces then lean less than 30 degrees out over a layer. */
const DEPTH_PER_MM = 0.275;

export type WallSide = keyof WallPatternSides;

export interface WallTexture {
  readonly pattern: TexturePattern;
  /** Side of one square of the lattice (mm). */
  readonly sizeMm: number;
  /** From the face of the wall to the valleys (mm). */
  readonly depthMm: number;
  readonly straightEdges: boolean;
  readonly sides: Readonly<Record<WallSide, boolean>>;
}

/** How deep a texture of this size can go into `materialMm`, or null where it would not show. */
export function cutTextureDepthMm(sizeMm: number, materialMm: number): number | null {
  const depthMm = Math.min(
    WALL_TEXTURE_TIP_MM + DEPTH_PER_MM * sizeMm,
    materialMm - WALL_TEXTURE_BACK_MM
  );
  return depthMm < LEAST_DEPTH_MM ? null : depthMm;
}

export function resolveWallTexture(params: BinParams): WallTexture | null {
  const { wallTexture: texture, wallThickness } = params;
  if (!texture || params.base.spacer || isEffectiveTile(params.base)) return null;
  const sides = texture.sides ?? { left: true, right: true, front: true, back: true };
  if (!Object.values(sides).includes(true)) return null;
  const sizeMm = textureSquareMm(texture);
  const depthMm = cutTextureDepthMm(sizeMm, wallThickness);
  if (depthMm === null) return null;
  const { pattern, straightEdges = false } = texture;
  return { pattern, sizeMm, depthMm, straightEdges, sides };
}

/** One flat stretch of an outer wall. `z` counts from the foot of the wall. */
export interface WallTextureFace {
  readonly side: WallSide;
  /** Middle of the outer face, at the foot of the wall. */
  readonly x: number;
  readonly y: number;
  /** Unit vector into the wall. */
  readonly inX: number;
  readonly inY: number;
  /** Length between the rounded corners (mm). */
  readonly lengthMm: number;
  /** Where the flat part starts, above a flare round the foot (mm). */
  readonly footZ: number;
  /** How far the wall leans out for each mm of height. */
  readonly flare: number;
}

export interface WallTextureDims {
  readonly innerW: number;
  readonly innerD: number;
  readonly innerOffsetX: number;
  readonly innerOffsetY: number;
  /** Height of the outer wall, its collar included (mm). */
  readonly wallMm: number;
  readonly taper: ResolvedTaper | null;
}

const flatLength = (span: number): number => span - 2 * BOX_CORNER_RADIUS;

const sideOf = (inX: number, inY: number): WallSide => {
  if (inX !== 0) return inX > 0 ? 'left' : 'right';
  return inY > 0 ? 'front' : 'back';
};

export function wallTextureFaces(
  params: BinParams,
  { sides }: WallTexture,
  dims: WallTextureDims
): readonly WallTextureFace[] {
  const { innerW, innerD, innerOffsetX, innerOffsetY, wallMm, taper } = dims;
  const { cellMask, gridUnitMm, gridUnitMmY, wallThickness } = params;
  const faces: WallTextureFace[] = [];
  if (isPartialMask(cellMask)) {
    for (const edge of maskEdgesMm(cellMask, gridUnitMm, gridUnitMmY ?? gridUnitMm)) {
      const { inX, inY, midX, midY, length } = edge;
      faces.push({
        side: sideOf(inX, inY),
        x: midX + (inX * CLEARANCE) / 2,
        y: midY + (inY * CLEARANCE) / 2,
        inX,
        inY,
        lengthMm: flatLength(length - CLEARANCE),
        footZ: 0,
        flare: 0,
      });
    }
  } else {
    const directions = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const;
    const outer = { x: innerW / 2 + wallThickness, y: innerD / 2 + wallThickness };
    const band = taper ? Math.min(taper.bandHeight, wallMm) : 0;
    const leans = taper?.profile === 'chamfer' && band >= wallMm;
    for (const [inX, inY] of directions) {
      const side = sideOf(inX, inY);
      const inset = taper?.[side] ?? 0;
      const footIn = leans ? inset : 0;
      faces.push({
        side,
        x: innerOffsetX - inX * (outer.x - footIn),
        y: innerOffsetY - inY * (outer.y - footIn),
        inX,
        inY,
        lengthMm: flatLength(2 * (inY !== 0 ? outer.x : outer.y)),
        footZ: inset > 0 && !leans ? band : 0,
        flare: footIn > 0 ? footIn / wallMm : 0,
      });
    }
  }
  return faces.filter((face) => sides[face.side] && face.lengthMm > 0);
}

/** The squares of one wall, in its own frame: along it from its middle, and up from its foot. */
export function planWallRelief(
  { pattern, sizeMm, straightEdges }: WallTexture,
  { lengthMm, footZ }: WallTextureFace,
  wallMm: number,
  marks: Pick<ReliefSpec, 'obstacles' | 'sections'>
): ReliefPlan | null {
  const half = lengthMm / 2;
  return planRelief({
    ...marks,
    outline: [
      [-half, footZ],
      [half, footZ],
      [half, wallMm],
      [-half, wallMm],
    ],
    pattern,
    sizeMm,
    straightEdges,
    gapMm: TEXTURE_BORDER_MM,
    leastPatch: LEAST_TEXTURE_PATCH,
  });
}
