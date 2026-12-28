/** Guards shared by the parameter migration steps. */

import type { CutoutConfig, CutoutSpacing } from '../types';
import {
  CUTOUT_SPACING_EDGES,
  DEFAULT_CUTOUT_GAP_MM,
  MAX_CUTOUT_GAP_MM,
  MIN_CUTOUT_GAP_MM,
} from '../types';

/** Clamp a number into [min, max], falling back to `fallback` when non-finite. */
export function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
}

/**
 * Sanitize a persisted surface-text style override field-by-field: unknown
 * keys drop, enums must match, numbers must be finite and in the same ranges
 * the share/sync validator enforces (`api/_lib/designerValidation.ts`
 * `validateTextDefaults`). Locally persisted or imported designs bypass that
 * server mirror, and a malformed depth/size here would flow straight into the
 * BREP worker via `resolveLidInputs`.
 */
export function isObj(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null;
}

function isPlainObject(raw: unknown): raw is Record<string, unknown> {
  return isObj(raw) && !Array.isArray(raw);
}

function hasWrongType(value: unknown, fallback: unknown): boolean {
  if (value === null) return true;
  if (typeof fallback === 'number') return typeof value === 'string';
  if (fallback === 'auto') return typeof value === 'string' && value !== 'auto';
  return false;
}

export function withDefaultsForWrongTypes<T>(raw: T, defaults: unknown, optional?: unknown): T {
  if (!isPlainObject(raw)) return raw;
  const known = isPlainObject(defaults) ? defaults : {};
  const kinds = isPlainObject(optional) ? optional : {};
  let changed = false;
  const entries: [string, unknown][] = [];
  for (const [key, value] of Object.entries(raw)) {
    const fallback = known[key] ?? undefined;
    const kind = kinds[key];
    let next: unknown;
    if (fallback !== undefined && hasWrongType(value, fallback)) {
      next = isObj(fallback) ? undefined : fallback;
    } else if (fallback === undefined && kind !== undefined && hasWrongType(value, kind)) {
      next = undefined;
    } else {
      next = withDefaultsForWrongTypes(value, fallback, kind);
    }
    if (next !== value) changed = true;
    if (next !== undefined || value === undefined) entries.push([key, next]);
  }
  return (changed ? Object.fromEntries(entries) : raw) as T;
}

/**
 * A spacing with a boolean switch, a gap in range and a known edge. Anything
 * that is not an object drops the field, so the bin keeps no cutout apart. A
 * valid config comes back by reference.
 */
export function withCutoutSpacing(config: CutoutConfig): CutoutConfig {
  const raw: unknown = config.spacing;
  if (raw === undefined) return config;
  if (!isObj(raw) || Array.isArray(raw)) {
    const { spacing: _spacing, ...rest } = config;
    return rest;
  }
  const spacing: CutoutSpacing = {
    keepApart: raw.keepApart === true,
    gapMm: clampNumber(raw.gapMm, MIN_CUTOUT_GAP_MM, MAX_CUTOUT_GAP_MM, DEFAULT_CUTOUT_GAP_MM),
    measureFrom: CUTOUT_SPACING_EDGES.find((edge) => edge === raw.measureFrom) ?? 'feature',
  };
  const same =
    spacing.keepApart === raw.keepApart &&
    spacing.gapMm === raw.gapMm &&
    spacing.measureFrom === raw.measureFrom &&
    Object.keys(raw).length === 3;
  return same ? config : { ...config, spacing };
}
