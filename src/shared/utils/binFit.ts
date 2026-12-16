import { WALL_TAPER_PROFILES } from '@/core/types';
import type { Bin, WallTaperConfig, WallTaperSides } from '@/core/types';
import { clampDraftAngle } from './wallDraft';

export const isNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isOptionalBoolean = (value: unknown): boolean =>
  value === undefined || typeof value === 'boolean';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasSides(value: unknown): value is Record<string, unknown> & WallTaperSides {
  return isRecord(value) && [value.left, value.right, value.front, value.back].every(isNonNegative);
}

const isTaper = (
  value: unknown
): value is Record<string, unknown> & Pick<WallTaperConfig, 'profile' | 'bandHeight'> =>
  isRecord(value) &&
  WALL_TAPER_PROFILES.some((profile) => profile === value.profile) &&
  isNonNegative(value.bandHeight) &&
  isOptionalBoolean(value.enabled);

/** A bin's margin taper with its lean in range, or undefined for a malformed one. */
export function wellFormedMarginTaper(value: unknown): Bin['marginTaper'] {
  if (!isTaper(value) || (value.flare !== undefined && !isNonNegative(value.flare))) {
    return undefined;
  }
  const { angleDeg } = value;
  if (angleDeg !== undefined && !isNonNegative(angleDeg)) return undefined;
  return {
    ...value,
    ...(angleDeg === undefined ? {} : { angleDeg: clampDraftAngle(angleDeg) }),
  };
}

function wellFormedWallTaper(value: unknown): WallTaperConfig | undefined {
  if (!isTaper(value) || !hasSides(value)) return undefined;
  const { angleDeg } = value;
  if (angleDeg === undefined) return value;
  if (!hasSides(angleDeg)) return undefined;
  const { left, right, front, back } = angleDeg;
  return {
    ...value,
    angleDeg: {
      left: clampDraftAngle(left),
      right: clampDraftAngle(right),
      front: clampDraftAngle(front),
      back: clampDraftAngle(back),
    },
  };
}

/** A malformed taper goes alone; the overhang under it still holds. */
export function wellFormedOverhang(value: unknown): Bin['overhang'] {
  if (!hasSides(value) || !isOptionalBoolean(value.enabled) || !isOptionalBoolean(value.feet)) {
    return undefined;
  }
  const { taper: rawTaper, ...overhang } = value;
  const taper = wellFormedWallTaper(rawTaper);
  return taper ? { ...overhang, taper } : overhang;
}

/** Drops a malformed margin taper or overhang, which no check of a layout file refuses. */
export function withSanitizedFit(bin: unknown): unknown {
  if (!isRecord(bin) || (bin.marginTaper === undefined && bin.overhang === undefined)) return bin;
  const { marginTaper: rawTaper, overhang: rawOverhang, ...rest } = bin;
  const marginTaper = wellFormedMarginTaper(rawTaper);
  const overhang = wellFormedOverhang(rawOverhang);
  return { ...rest, ...(marginTaper ? { marginTaper } : {}), ...(overhang ? { overhang } : {}) };
}
