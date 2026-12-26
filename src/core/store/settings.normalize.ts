import type {
  BinListSortOrder,
  PrintViewSettings,
  UserSettings,
} from '@/core/store/settings.types';
import {
  DEFAULT_BIN_LIST_SORT_ORDER,
  DEFAULT_PRINT_VIEW_SETTINGS,
  DEFAULT_SETTINGS,
  LABEL_SHEET_MODES,
  START_IN_OPTIONS,
} from '@/core/store/settings.types';
import type { Category } from '@/core/types';
import type { PrintSettings } from '@/shared/printSettings';
import { DEFAULT_PRINT_SETTINGS, isCurrencyCode, savedCost } from '@/shared/printSettings';
import { isLengthUnit } from '@/shared/utils/lengthUnit';
import { isSplitMode } from '@/shared/utils/splitPositions';
import { isPreviewBackground } from '@/shared/utils/previewBackground';
import { isOk } from '@/core/result';
import { loadFromLocalStorage, saveToLocalStorage } from '@/core/storage/backends/localStorage';
import { isTrackingOptOut } from '@/shared/analytics/posthog/privacy';
import type { Result, StorageError } from '@/core/result';
import { SETTINGS_STORAGE_KEY } from '@/core/storage/storageKeys';

const isObject = (stored: unknown): boolean =>
  typeof stored === 'object' && stored !== null && !Array.isArray(stored);

/** The entries that are objects. A list in localStorage can hold anything. */
function objectsIn<T extends object>(stored: readonly (T | null)[]): T[] {
  return stored.filter((entry): entry is T => isObject(entry));
}

/**
 * Ensure binListSortOrder has all required fields.
 * This handles migration when new sort fields are added.
 * Exported for testing.
 */
export function normalizeSortOrder(stored: BinListSortOrder | undefined): BinListSortOrder {
  if (!stored || !Array.isArray(stored)) {
    return [...DEFAULT_BIN_LIST_SORT_ORDER];
  }

  const allFields = new Set(DEFAULT_BIN_LIST_SORT_ORDER.map((s) => s.field));
  const entries = objectsIn(stored);
  const storedFields = new Set(entries.map((s) => s.field));

  const result: BinListSortOrder = entries.filter((s) => allFields.has(s.field));

  for (const defaultConfig of DEFAULT_BIN_LIST_SORT_ORDER) {
    if (!storedFields.has(defaultConfig.field)) {
      result.push({ field: defaultConfig.field, enabled: false });
    }
  }

  return result;
}

/**
 * Normalize categories to ensure valid data structure.
 * Returns null if data is invalid (falls back to app defaults).
 */
export function normalizeCategories(stored: Category[] | null | undefined): Category[] | null {
  if (stored === null || stored === undefined) {
    return null;
  }
  if (!Array.isArray(stored) || stored.length === 0) {
    return null; // Invalid data, fall back to defaults
  }
  // Validate each category has required fields
  const valid = objectsIn(stored).filter(
    (c) => typeof c.id === 'string' && typeof c.name === 'string' && typeof c.color === 'string'
  );
  return valid.length > 0 ? valid : null;
}

/**
 * Normalize view mode values from localStorage.
 * Ensures corrupted or invalid values fall back to the provided default.
 */
export function normalizeViewMode(value: unknown, fallback: 'grid' | 'list'): 'grid' | 'list' {
  return value === 'grid' || value === 'list' ? value : fallback;
}

type ExportDestinationSettings = Pick<
  UserSettings,
  | 'exportUrlEnabled'
  | 'exportUrl'
  | 'exportUrlHeaderName'
  | 'exportUrlHeaderValue'
  | 'exportFolderName'
>;

export function normalizeExportDestination(
  parsed: Partial<Record<keyof ExportDestinationSettings, unknown>>
): ExportDestinationSettings {
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  const folder = parsed.exportFolderName;
  return {
    exportUrlEnabled: parsed.exportUrlEnabled === true,
    exportUrl: text(parsed.exportUrl),
    exportUrlHeaderName: text(parsed.exportUrlHeaderName),
    exportUrlHeaderValue: text(parsed.exportUrlHeaderValue),
    exportFolderName: typeof folder === 'string' && folder !== '' ? folder : null,
  };
}

/** The settings in localStorage, or null when there are none or they cannot be read. */
export function loadStoredSettings(): UserSettings | null {
  const result = loadFromLocalStorage<Partial<UserSettings> & { stlSearchSites?: unknown }>(
    SETTINGS_STORAGE_KEY
  );

  if (isOk(result) && result.value && isObject(result.value)) {
    const { stlSearchSites: _stlSearchSites, ...parsed } = result.value;
    // Deep merge printViewSettings to handle new fields
    const printViewSettings: PrintViewSettings = {
      ...DEFAULT_PRINT_VIEW_SETTINGS,
      ...parsed.printViewSettings,
      binListSortOrder: normalizeSortOrder(parsed.printViewSettings?.binListSortOrder),
    };
    const defaultCategories = normalizeCategories(parsed.defaultCategories);
    // Normalize view mode settings
    const layoutManagerViewMode = normalizeViewMode(
      parsed.layoutManagerViewMode,
      DEFAULT_SETTINGS.layoutManagerViewMode
    );
    const designListViewMode = normalizeViewMode(
      parsed.designListViewMode,
      DEFAULT_SETTINGS.designListViewMode
    );
    // Normalize print settings
    const print: PrintSettings = { ...DEFAULT_PRINT_SETTINGS, ...parsed.printSettings };
    const cost: unknown = print.filamentCostPerKg;
    const printSettings: PrintSettings = {
      ...print,
      filamentCostPerKg:
        typeof cost === 'number' && Number.isFinite(cost) && cost >= 0
          ? savedCost(cost, print.currency)
          : null,
      currency: isCurrencyCode(print.currency) ? print.currency : null,
    };
    // Merge with defaults to handle any missing fields
    const merged: UserSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      printViewSettings,
      defaultCategories,
      layoutManagerViewMode,
      designListViewMode,
      printSettings,
      measureUnit: isLengthUnit(parsed.measureUnit)
        ? parsed.measureUnit
        : DEFAULT_SETTINGS.measureUnit,
      startIn:
        START_IN_OPTIONS.find((option) => option === parsed.startIn) ?? DEFAULT_SETTINGS.startIn,
      splitMode: isSplitMode(parsed.splitMode) ? parsed.splitMode : DEFAULT_SETTINGS.splitMode,
      extendLipColorAcrossSplits: parsed.extendLipColorAcrossSplits === true,
      labelSheets:
        LABEL_SHEET_MODES.find((mode) => mode === parsed.labelSheets) ??
        DEFAULT_SETTINGS.labelSheets,
      previewBackground: isPreviewBackground(parsed.previewBackground)
        ? parsed.previewBackground
        : DEFAULT_SETTINGS.previewBackground,
      ...normalizeExportDestination(parsed),
    };
    // If user never explicitly set analyticsEnabled, apply browser privacy signal
    if (parsed.analyticsEnabled === undefined && isTrackingOptOut()) {
      merged.analyticsEnabled = false;
    }
    return merged;
  }
  return null;
}

/**
 * Load settings from localStorage.
 * Always returns a valid UserSettings (falling back to defaults on any error).
 */
export function loadSettings(): UserSettings {
  const stored = loadStoredSettings();
  if (stored) return stored;

  const defaults = { ...DEFAULT_SETTINGS };
  if (isTrackingOptOut()) {
    defaults.analyticsEnabled = false;
  }
  return defaults;
}

/**
 * Save settings to localStorage.
 * Returns Result to let callers know if persistence succeeded.
 * On Err, settings are still updated in memory but won't survive a page reload.
 */
export function saveSettings(settings: UserSettings): Result<void, StorageError> {
  return saveToLocalStorage(SETTINGS_STORAGE_KEY, settings);
}
