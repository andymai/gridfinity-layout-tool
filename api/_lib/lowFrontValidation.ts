/**
 * A design's low front. Kept when well-formed and dropped alone when not, so a
 * malformed value never costs the design.
 */
import { inRange, isNumber, isObject } from './validationUtils.js';

/** Mirror the `LOW_FRONT_*` bounds on the client; pinned by the cross-boundary test. */
export const LOW_FRONT_SIDES = ['front', 'back', 'left', 'right'] as const;
export const LOW_FRONT_MIN_HEIGHT_MM = 3;
export const LOW_FRONT_MAX_HEIGHT_MM = 100;
export const LOW_FRONT_MIN_ANGLE_DEG = 30;
export const LOW_FRONT_MAX_ANGLE_DEG = 80;

export interface LowFrontShape {
  side: (typeof LOW_FRONT_SIDES)[number];
  heightMm: number;
  angleDeg: number;
}

const LOW_FRONT_KEYS = new Set(['side', 'heightMm', 'angleDeg']);

export function sanitizeLowFront(value: unknown): LowFrontShape | null {
  if (!isObject(value)) return null;
  if (Object.keys(value).some((key) => !LOW_FRONT_KEYS.has(key))) return null;
  const { side, heightMm, angleDeg } = value;
  const known = LOW_FRONT_SIDES.find((s) => s === side);
  if (!known) return null;
  if (!isNumber(heightMm)) return null;
  if (!inRange(heightMm, LOW_FRONT_MIN_HEIGHT_MM, LOW_FRONT_MAX_HEIGHT_MM)) return null;
  if (!isNumber(angleDeg)) return null;
  if (!inRange(angleDeg, LOW_FRONT_MIN_ANGLE_DEG, LOW_FRONT_MAX_ANGLE_DEG)) return null;
  return { side: known, heightMm, angleDeg };
}

export function withSanitizedLowFront(params: Record<string, unknown>): Record<string, unknown> {
  const { lowFront, ...rest } = params;
  const clean = sanitizeLowFront(lowFront);
  return clean ? { ...rest, lowFront: clean } : rest;
}
