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

export const LOW_FRONT_LABEL_PLATES = ['wide', 'cells'] as const;
/** Mirrors the client's `TEXT_MAX_LENGTH`. */
export const LOW_FRONT_LABEL_MAX_LENGTH = 50;

export interface LowFrontLabelShape {
  plates: (typeof LOW_FRONT_LABEL_PLATES)[number];
  text?: string;
}

export interface LowFrontShape {
  side: (typeof LOW_FRONT_SIDES)[number];
  heightMm: number;
  angleDeg: number;
  label?: LowFrontLabelShape;
}

const LOW_FRONT_KEYS = new Set(['side', 'heightMm', 'angleDeg', 'label']);

/** A malformed label is dropped alone, so it never costs the low front. */
function sanitizeLabel(value: unknown): LowFrontLabelShape | null {
  if (!isObject(value)) return null;
  const { plates, text } = value;
  const known = LOW_FRONT_LABEL_PLATES.find((p) => p === plates);
  if (!known) return null;
  if (text === undefined) return { plates: known };
  if (typeof text !== 'string' || text.length > LOW_FRONT_LABEL_MAX_LENGTH) return null;
  return { plates: known, text };
}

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
  const label = sanitizeLabel(value.label);
  return { side: known, heightMm, angleDeg, ...(label ? { label } : {}) };
}

export function withSanitizedLowFront(params: Record<string, unknown>): Record<string, unknown> {
  const { lowFront, ...rest } = params;
  const clean = sanitizeLowFront(lowFront);
  return clean ? { ...rest, lowFront: clean } : rest;
}
