import type { BinParams, TextureConfig } from '@/shared/types/bin';
import { DEFAULT_TEXTURE_SCALE } from '@/shared/types/bin';
import { raisedShapesFloor } from '@/shared/utils/raisedShapes';

/** Pad under the relief. It keeps the valleys off the plane of the floor. */
export const TEXTURE_PAD_MM = 0.2;

const LEAST_SIZE_MM = 2;
const SIZE_RANGE_MM = 2;
const LAYER_MM = 0.2;
/** Slope of each face as a rise for each mm of square, before the layers round it. */
const RISE = 0.27;

export interface TextureShape {
  /** Side of one square of the lattice (mm). */
  readonly sizeMm: number;
  /** Height above the floor, pad included (mm). */
  readonly heightMm: number;
}

export function textureSquareMm(config: TextureConfig): number {
  const scale = Math.min(1, Math.max(0, config.scale ?? DEFAULT_TEXTURE_SCALE));
  return LEAST_SIZE_MM + SIZE_RANGE_MM * scale;
}

export function textureShape(config: TextureConfig): TextureShape {
  const sizeMm = textureSquareMm(config);
  const layers = Math.round((RISE * sizeMm) / LAYER_MM);
  return { sizeMm, heightMm: TEXTURE_PAD_MM + layers * LAYER_MM };
}

/** The texture of the floor, or null where the bin has no closed floor to carry it. */
export function resolveFloorTexture(params: BinParams): TextureConfig | null {
  return params.floorTexture && raisedShapesFloor(params) ? params.floorTexture : null;
}
