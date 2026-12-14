import type {
  BinListSortOrder,
  STLSearchSite,
  PrintViewSettings,
  UserSettings,
} from './settings.types';
import {
  DEFAULT_BIN_LIST_SORT_ORDER,
  DEFAULT_STL_SEARCH_SITES,
  STL_SEARCH_CONSTRAINTS,
  DEFAULT_PRINT_VIEW_SETTINGS,
  DEFAULT_SETTINGS,
  LABEL_SHEET_MODES,
  START_IN_OPTIONS,
} from './settings.types';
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
  const storedFields = new Set(stored.map((s) => s.field));

  const result: BinListSortOrder = stored.filter((s) => allFields.has(s.field));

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
  const valid = stored.filter(
    (c) => typeof c.id === 'string' && typeof c.name === 'string' && typeof c.color === 'string'
  );
  return valid.length > 0 ? valid : null;
}

/**
 * Normalize STL search sites to ensure all default sites are present.
 * Handles migration when default sites are added or removed.
 */
export function normalizeSTLSearchSites(stored: STLSearchSite[] | undefined): STLSearchSite[] {
  if (!stored || !Array.isArray(stored)) {
    return [...DEFAULT_STL_SEARCH_SITES];
  }

  const defaultIds = new Set(DEFAULT_STL_SEARCH_SITES.map((s) => s.id));
  const storedIds = new Set(stored.map((s) => s.id));

  // Filter out removed default sites, keep custom sites (non-default)
  const validStored = stored.filter((s) => !s.isDefault || defaultIds.has(s.id));

  // Separate defaults and custom sites
  const defaults = validStored.filter((s) => defaultIds.has(s.id));
  const custom = validStored.filter((s) => !defaultIds.has(s.id));

  // Add any missing default sites (disabled by default if user had customized)
  for (const defaultSite of DEFAULT_STL_SEARCH_SITES) {
    if (!storedIds.has(defaultSite.id)) {
      defaults.push({ ...defaultSite, enabled: false });
    }
  }

  // Enforce max sites limit while preserving defaults (trim custom sites first)
  const maxCustom = Math.max(0, STL_SEARCH_CONSTRAINTS.MAX_SITES - defaults.length);
  return [...defaults, ...custom.slice(0, maxCustom)];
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

/**
 * Load settings from localStorage.
 * Uses Result internally for structured error handling, but always returns
 * a valid UserSettings (falling back to defaults on any error).
 */
export function loadSettings(): UserSettings {
  const result = loadFromLocalStorage<Partial<UserSettings>>(SETTINGS_STORAGE_KEY);

  if (isOk(result) && result.value) {
    const parsed = result.value;
    // Deep merge printViewSettings to handle new fields
    const printViewSettings: PrintViewSettings = {
      ...DEFAULT_PRINT_VIEW_SETTINGS,
      ...parsed.printViewSettings,
      binListSortOrder: normalizeSortOrder(parsed.printViewSettings?.binListSortOrder),
    };
    const stlSearchSites = normalizeSTLSearchSites(parsed.stlSearchSites);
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
      stlSearchSites,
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
