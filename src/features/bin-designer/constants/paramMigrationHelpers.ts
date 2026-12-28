/** Guards shared by the parameter migration steps. */

import type { CutoutConfig, CutoutSpacing } from '../types';
import {
  CUTOUT_SPACING_EDGES,
  DEFAULT_CUTOUT_GAP_MM,
  MAX_CUTOUT_GAP_MM,
  MIN_CUTOUT_GAP_MM,
} from '../types';
import { isRecord } from '@/shared/utils/isRecord';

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

/** The part with a default for each absent setting. A wrong value stays, so that a later check sees it. */
export function withAbsent<T>(stored: T, defaults: unknown): T {
  if (stored === undefined) return defaults as T;
  if (!isRecord(stored) || !isRecord(defaults)) return stored;
  const keys = [...new Set([...Object.keys(stored), ...Object.keys(defaults)])];
  return Object.fromEntries(keys.map((key) => [key, withAbsent(stored[key], defaults[key])])) as T;
}

/** The part, or undefined when a setting of the sample is absent and each other one has the right type. */
export function whenComplete<T>(
  stored: T,
  sample: Readonly<Record<string, unknown>>
): T | undefined {
  if (!isRecord(stored)) return stored;
  const kindOf = (value: unknown): string =>
    `${typeof value} ${Array.isArray(value)} ${Number.isFinite(value)}`;
  const there = Object.keys(sample).filter((key) => stored[key] !== undefined);
  const isRight = there.every((key) => kindOf(stored[key]) === kindOf(sample[key]));
  return isRight && there.length < Object.keys(sample).length ? undefined : stored;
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
