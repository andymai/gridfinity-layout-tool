/**
 * The textures of a design. Kept when well-formed and dropped alone when not, so
 * a malformed value never costs the design.
 */
import { inRange, isNumber, isObject } from './validationUtils.js';

/** Mirrors the client's `TEXTURE_PATTERNS`; pinned by the cross-boundary test. */
export const TEXTURE_PATTERNS = ['diamond', 'ribs'] as const;

export interface TextureShape {
  pattern: (typeof TEXTURE_PATTERNS)[number];
  scale?: number;
  straightEdges?: boolean;
}

export function sanitizeTexture(value: unknown): TextureShape | null {
  if (!isObject(value)) return null;
  const { pattern, scale, straightEdges, ...unknown } = value;
  if (Object.keys(unknown).length > 0) return null;
  const known = TEXTURE_PATTERNS.find((p) => p === pattern);
  if (!known) return null;
  if (scale !== undefined && !(isNumber(scale) && inRange(scale, 0, 1))) return null;
  if (straightEdges !== undefined && typeof straightEdges !== 'boolean') return null;
  return {
    pattern: known,
    ...(scale !== undefined && { scale }),
    ...(straightEdges !== undefined && { straightEdges }),
  };
}

/** Mirrors the client's `WALL_PATTERN_SIDES`; pinned by the cross-boundary test. */
export const TEXTURE_SIDES = ['left', 'right', 'front', 'back'] as const;

function sanitizeWallTexture(value: unknown): object | null {
  if (!isObject(value)) return null;
  const { sides, ...texture } = value;
  const clean = sanitizeTexture(texture);
  if (!clean || sides === undefined) return clean;
  const known: readonly string[] = TEXTURE_SIDES;
  const valid =
    isObject(sides) &&
    Object.keys(sides).every((side) => known.includes(side)) &&
    known.every((side) => typeof sides[side] === 'boolean');
  return valid ? { ...clean, sides } : null;
}

function withSanitizedLidTexture({ texture, ...lid }: Record<string, unknown>): object {
  const clean = sanitizeTexture(texture);
  return clean ? { ...lid, texture: clean } : lid;
}

export function withSanitizedTextures(params: Record<string, unknown>): Record<string, unknown> {
  const { floorTexture, wallTexture, ...rest } = params;
  const floor = sanitizeTexture(floorTexture);
  const wall = sanitizeWallTexture(wallTexture);
  return {
    ...rest,
    ...(isObject(rest.lid) && { lid: withSanitizedLidTexture(rest.lid) }),
    ...(floor && { floorTexture: floor }),
    ...(wall && { wallTexture: wall }),
  };
}
