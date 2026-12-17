import { DEFAULT_MAGNET_ANCHOR } from '@/core/types';
import { isSocketlessBase } from '@/features/bin-designer/types/base';
import type { BaseStyle } from '@/features/bin-designer/types/base';
import { NOZZLE_BASELINE } from '@/shared/printSettings/connectorScaling';
import { sameJson } from '@/shared/utils/stableJson';
import type { Settings } from './designCallShared';

// The open layout sets these, so a design that takes a new design's settings keeps its own.
const LAYOUT_KEYS: ReadonlySet<string> = new Set([
  'gridUnitMm',
  'gridUnitMmY',
  'heightUnitMm',
  'magnetAnchor',
  'nozzleSizeMm',
]);

/** A new design's settings as the open design takes them, with the values that the layout sets. */
export function intoParams(open: Settings, proposed: Settings): Settings {
  const next: Settings = Object.fromEntries([
    ...Object.entries(proposed).filter(([key]) => !LAYOUT_KEYS.has(key)),
    ...Object.entries(open).filter(([key]) => LAYOUT_KEYS.has(key)),
  ]);
  const openBase = open.base as Settings | undefined;
  const base = proposed.base as Settings | undefined;
  if (openBase !== undefined && base !== undefined) {
    const { lowProfile: _lowProfile, ...rest } = base;
    next.base = 'lowProfile' in openBase ? { ...rest, lowProfile: openBase.lowProfile } : rest;
  }
  return next;
}

/** The settings that the layout sets, as the build reads them: an unset one has its default. */
export function keptUnits(params: Settings): Settings {
  const base = params.base as Settings | undefined;
  const socketless = isSocketlessBase(base?.style as BaseStyle);
  return {
    gridUnitMm: params.gridUnitMm,
    gridUnitMmY: params.gridUnitMmY ?? params.gridUnitMm,
    heightUnitMm: params.heightUnitMm,
    magnetAnchor: params.magnetAnchor ?? DEFAULT_MAGNET_ANCHOR,
    nozzleSizeMm: params.nozzleSizeMm ?? NOZZLE_BASELINE,
    lowProfile: !socketless && base?.lowProfile === true,
  };
}

/** Each top-level setting of `next` that differs from `open`, a whole replacement for setParams. */
export function replacePatch(open: Settings, next: Settings): Settings {
  const keys = new Set([...Object.keys(open), ...Object.keys(next)]);
  return Object.fromEntries(
    [...keys].filter((key) => !sameJson(open[key], next[key])).map((key) => [key, next[key]])
  );
}
