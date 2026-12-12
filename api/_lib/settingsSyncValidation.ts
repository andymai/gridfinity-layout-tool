/**
 * The app settings that follow an account: the ones that describe the maker's
 * printer and how they print, as opposed to how this device shows the app.
 * Everything else in the client's `UserSettings` stays on the device.
 */

import { ErrorCode } from './shared.js';

/** The groups of synced settings, one item each. Only `print` exists. */
export const SETTINGS_IDS = ['print'] as const;

/** Mirrors `PRINT_SETTINGS_CONSTRAINTS` in src/shared/printSettings/printSettings.ts. */
export const PRINT_SETTING_BOUNDS = {
  filamentCostPerKg: { min: 0, max: 100_000_000 },
  layerHeightMm: { min: 0.08, max: 0.32 },
  infillPercent: { min: 5, max: 100 },
  nozzleSizeMm: { min: 0.2, max: 1 },
  maxPrintHeightMm: { min: 40, max: 1000 },
} as const;

/** Mirrors `PRINT_BED_MM_MIN` and `PRINT_BED_MM_MAX` in src/core/constants.ts. */
export const PRINT_BED_BOUNDS = { min: 42, max: 3000 } as const;

/** Mirrors `SPLIT_MODES` in src/shared/utils/splitPositions.ts. */
export const VALID_SPLIT_MODES = ['equal', 'gridLines'] as const;

/**
 * Off unless set to `true`. While off the kind answers 503 and the manifest
 * leaves it out, which tells the client to keep its settings to itself.
 */
export function settingsSyncEnabled(): boolean {
  return process.env.SETTINGS_SYNC_ENABLED === 'true';
}

type PrintSettingKey = keyof typeof PRINT_SETTING_BOUNDS;

/**
 * Every field is optional: a client that predates one sends none, and the
 * device that reads the item keeps its own value for it.
 */
export interface StoredPrintSettings {
  printSettings?: Partial<Record<Exclude<PrintSettingKey, 'filamentCostPerKg'>, number>> & {
    /** Null is the typical price of the currency. */
    filamentCostPerKg?: number | null;
    currency?: string | null;
  };
  splitMode?: (typeof VALID_SPLIT_MODES)[number];
  defaultPrintBedSize?: number;
  /** `null` is a square bed: the depth follows the size. */
  defaultPrintBedDepth?: number | null;
}

type Validated =
  | { ok: true; stored: StoredPrintSettings; sizeBytes: number }
  | { ok: false; status: 400; error: string; code: string };

const invalid = (error: string) =>
  ({ ok: false, status: 400, error, code: ErrorCode.VALIDATION_ERROR }) as const;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const within = (v: unknown, bounds: { min: number; max: number }): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= bounds.min && v <= bounds.max;

/** A copy of `isCurrencyCode` in src/shared/printSettings/printSettings.ts. Null follows the region. */
export const isCurrencyCode = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Z]{3}$/.test(v);

/** Unknown keys are dropped, not refused, so a newer client can still sync the rest. */
export function validatePrintSettings(payload: unknown): Validated {
  if (!isObject(payload)) return invalid('settings must be an object');
  const stored: StoredPrintSettings = {};

  if (payload.printSettings !== undefined) {
    if (!isObject(payload.printSettings))
      return invalid('settings.printSettings must be an object');
    const print: NonNullable<StoredPrintSettings['printSettings']> = {};
    for (const key of Object.keys(PRINT_SETTING_BOUNDS) as PrintSettingKey[]) {
      const value = payload.printSettings[key];
      if (value === undefined) continue;
      if (key === 'filamentCostPerKg' && value === null) {
        print.filamentCostPerKg = null;
        continue;
      }
      if (!within(value, PRINT_SETTING_BOUNDS[key])) {
        return invalid(`settings.printSettings.${key} is out of range`);
      }
      print[key] = value;
    }
    const currency = payload.printSettings.currency;
    if (currency !== undefined) {
      if (currency !== null && !isCurrencyCode(currency)) {
        return invalid('settings.printSettings.currency must be a currency code or null');
      }
      print.currency = currency;
    }
    stored.printSettings = print;
  }

  if (payload.splitMode !== undefined) {
    const mode = VALID_SPLIT_MODES.find((m) => m === payload.splitMode);
    if (!mode) return invalid('settings.splitMode must be equal or gridLines');
    stored.splitMode = mode;
  }

  if (payload.defaultPrintBedSize !== undefined) {
    if (!within(payload.defaultPrintBedSize, PRINT_BED_BOUNDS)) {
      return invalid('settings.defaultPrintBedSize is out of range');
    }
    stored.defaultPrintBedSize = payload.defaultPrintBedSize;
  }

  if (payload.defaultPrintBedDepth !== undefined) {
    const depth = payload.defaultPrintBedDepth;
    if (depth !== null && !within(depth, PRINT_BED_BOUNDS)) {
      return invalid('settings.defaultPrintBedDepth is out of range');
    }
    stored.defaultPrintBedDepth = depth;
  }

  return { ok: true, stored, sizeBytes: Buffer.byteLength(JSON.stringify(stored), 'utf8') };
}
