/**
 * The settings that follow an account: the maker's printer and how they print.
 * Every other setting describes this device and stays on it.
 *
 * Sync compares one timestamp for the whole group (last write wins), kept
 * apart from the settings themselves so a reset or a load never moves it.
 */

import type { PrintSettings } from '@/shared/printSettings';
import { isCurrencyCode, PRINT_SETTINGS_CONSTRAINTS, savedCost } from '@/shared/printSettings';
import { CONSTRAINTS } from '@/core/constants';
import { isSplitMode, type SplitMode } from '@/shared/utils/splitPositions';
import type { UserSettings } from './settings.types';

export const SYNCED_PRINT_SETTING_KEYS = [
  'filamentCostPerKg',
  'layerHeightMm',
  'infillPercent',
  'nozzleSizeMm',
  'maxPrintHeightMm',
] as const satisfies readonly (keyof PrintSettings)[];

type PrintSettingKey = (typeof SYNCED_PRINT_SETTING_KEYS)[number];

export interface SyncedSettings {
  printSettings: PrintSettings;
  splitMode: SplitMode;
  defaultPrintBedSize: number;
  /** `null` is a square bed: the depth follows the size. */
  defaultPrintBedDepth: number | null;
}

/** What a remote copy may carry: a copy from an older client lacks some fields. */
export type IncomingSyncedSettings = Partial<Omit<SyncedSettings, 'printSettings'>> & {
  printSettings?: Partial<PrintSettings>;
};

function printBounds(key: PrintSettingKey): { min: number; max: number } {
  const c = PRINT_SETTINGS_CONSTRAINTS;
  switch (key) {
    case 'filamentCostPerKg':
      return { min: c.COST_MIN, max: c.COST_MAX };
    case 'layerHeightMm':
      return { min: c.LAYER_HEIGHT_MIN, max: c.LAYER_HEIGHT_MAX };
    case 'infillPercent':
      return { min: c.INFILL_MIN, max: c.INFILL_MAX };
    case 'nozzleSizeMm':
      return { min: c.NOZZLE_SIZE_MIN, max: c.NOZZLE_SIZE_MAX };
    case 'maxPrintHeightMm':
      return { min: c.MAX_PRINT_HEIGHT_MIN, max: c.MAX_PRINT_HEIGHT_MAX };
  }
}

const BED = (): { min: number; max: number } => ({
  min: CONSTRAINTS.PRINT_BED_MM_MIN,
  max: CONSTRAINTS.PRINT_BED_MM_MAX,
});

const clampTo = (value: number, bounds: { min: number; max: number }): number =>
  Math.min(bounds.max, Math.max(bounds.min, value));

const within = (value: unknown, bounds: { min: number; max: number }): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= bounds.min && value <= bounds.max;

/**
 * This device's synced settings, clamped to the bounds the server checks: a
 * value saved by an older version outside them would otherwise be refused on
 * every push.
 */
export function pickSyncedSettings(settings: UserSettings): SyncedSettings {
  const print: { -readonly [K in keyof PrintSettings]: PrintSettings[K] } = {
    ...settings.printSettings,
  };
  for (const key of SYNCED_PRINT_SETTING_KEYS) {
    const value = print[key];
    if (value !== null) print[key] = clampTo(value, printBounds(key));
  }
  if (!isCurrencyCode(print.currency)) print.currency = null;
  const depth = settings.defaultPrintBedDepth;
  return {
    printSettings: print,
    splitMode: settings.splitMode,
    defaultPrintBedSize: clampTo(settings.defaultPrintBedSize, BED()),
    defaultPrintBedDepth: depth === undefined ? null : clampTo(depth, BED()),
  };
}

export function sameSyncedSettings(a: UserSettings, b: UserSettings): boolean {
  return (
    a.splitMode === b.splitMode &&
    a.defaultPrintBedSize === b.defaultPrintBedSize &&
    a.defaultPrintBedDepth === b.defaultPrintBedDepth &&
    SYNCED_PRINT_SETTING_KEYS.every((key) => a.printSettings[key] === b.printSettings[key]) &&
    a.printSettings.currency === b.printSettings.currency
  );
}

/** A remote copy, trusted only as far as each field checks out; null if it is not one. */
export function parseSyncedSettings(payload: unknown): IncomingSyncedSettings | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const raw = payload as Record<string, unknown>;
  const out: IncomingSyncedSettings = {};
  const print = raw.printSettings;
  if (typeof print === 'object' && print !== null && !Array.isArray(print)) {
    const values: { -readonly [K in PrintSettingKey | 'currency']?: PrintSettings[K] } = {};
    for (const key of SYNCED_PRINT_SETTING_KEYS) {
      const value = (print as Record<string, unknown>)[key];
      if (within(value, printBounds(key))) values[key] = value;
    }
    const currency = (print as Record<string, unknown>).currency;
    if (currency === null || isCurrencyCode(currency)) values.currency = currency;
    const cost = (print as Record<string, unknown>).filamentCostPerKg;
    if (cost === null) values.filamentCostPerKg = null;
    else if (typeof values.filamentCostPerKg === 'number') {
      values.filamentCostPerKg = savedCost(values.filamentCostPerKg, currency);
    }
    out.printSettings = values;
  }
  if (isSplitMode(raw.splitMode)) out.splitMode = raw.splitMode;
  if (within(raw.defaultPrintBedSize, BED())) out.defaultPrintBedSize = raw.defaultPrintBedSize;
  const depth = raw.defaultPrintBedDepth;
  if (depth === null || within(depth, BED())) out.defaultPrintBedDepth = depth;
  return out;
}

/** `settings` with a remote copy's fields laid over it; a field it lacks keeps this device's value. */
export function withSyncedSettings(
  settings: UserSettings,
  incoming: IncomingSyncedSettings
): UserSettings {
  const next: UserSettings = {
    ...settings,
    printSettings: { ...settings.printSettings, ...incoming.printSettings },
  };
  if (incoming.splitMode !== undefined) next.splitMode = incoming.splitMode;
  if (incoming.defaultPrintBedSize !== undefined) {
    next.defaultPrintBedSize = incoming.defaultPrintBedSize;
  }
  if (incoming.defaultPrintBedDepth !== undefined) {
    next.defaultPrintBedDepth = incoming.defaultPrintBedDepth ?? undefined;
  }
  return next;
}

export const SYNCED_SETTINGS_STAMP_KEY = 'gflt-synced-settings-modified-at';
const STAMP_KEY = SYNCED_SETTINGS_STAMP_KEY;

/**
 * The stamp of the settings this tab holds. Tabs keep settings in memory and
 * share one saved copy, so the saved stamp can be another tab's; see
 * `adoptSavedSyncedSettings` in settings.ts.
 */
let stamp: number | null = null;
const touchListeners = new Set<(modifiedAt: number) => void>();

/** When this tab's synced settings last changed, in ms; 0 if they never have. */
export function syncedSettingsModifiedAt(): number {
  stamp ??= savedSyncedSettingsModifiedAt();
  return stamp;
}

/** The stamp last saved by any tab; 0 if none. */
export function savedSyncedSettingsModifiedAt(): number {
  let raw: string | null;
  try {
    raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(STAMP_KEY);
  } catch {
    return 0;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/** Take another tab's saved stamp along with the settings it saved, without saving either. */
export function adoptSyncedSettingsModifiedAt(modifiedAt: number): void {
  stamp = modifiedAt;
}

/** Record the timestamp without telling sync: a remote copy applied, or a wipe (0). */
export function setSyncedSettingsModifiedAt(modifiedAt: number): void {
  stamp = modifiedAt;
  try {
    if (typeof localStorage === 'undefined') return;
    if (modifiedAt > 0) localStorage.setItem(STAMP_KEY, String(modifiedAt));
    else localStorage.removeItem(STAMP_KEY);
  } catch {
    /* private mode / quota: the stamp lives for this page only */
  }
}

/**
 * Save this tab's stamp. The store calls it after each save of the settings
 * that works, so a saved stamp always goes with the saved settings.
 */
export function saveSyncedSettingsModifiedAt(): void {
  setSyncedSettingsModifiedAt(syncedSettingsModifiedAt());
}

/** A local edit changed the synced settings: stamp it in this tab and tell sync. */
export function touchSyncedSettings(): void {
  // After the last stamp even on a clock that went back, so the edit still wins.
  stamp = Math.max(Date.now(), syncedSettingsModifiedAt() + 1);
  for (const listener of touchListeners) listener(stamp);
}

export function onSyncedSettingsTouched(listener: (modifiedAt: number) => void): () => void {
  touchListeners.add(listener);
  return () => touchListeners.delete(listener);
}

export function __resetSyncedSettingsForTests(): void {
  stamp = null;
  touchListeners.clear();
}
