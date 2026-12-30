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
}

export function sanitizeTexture(value: unknown): TextureShape | null {
  if (!isObject(value)) return null;
  const { pattern, scale, ...unknown } = value;
  if (Object.keys(unknown).length > 0) return null;
  const known = TEXTURE_PATTERNS.find((p) => p === pattern);
  if (!known) return null;
  if (scale === undefined) return { pattern: known };
  return isNumber(scale) && inRange(scale, 0, 1) ? { pattern: known, scale } : null;
}

export function withSanitizedTextures(params: Record<string, unknown>): Record<string, unknown> {
  const { floorTexture, ...rest } = params;
  const clean = sanitizeTexture(floorTexture);
  return clean ? { ...rest, floorTexture: clean } : rest;
}
