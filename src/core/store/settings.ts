import { create } from 'zustand';
import type { Category } from '@/core/types';
import { isOk, type Result, type StorageError } from '@/core/result';
import type { UserSettings } from './settings.types';
import { DEFAULT_SETTINGS } from './settings.types';
import { loadSettings, loadStoredSettings, saveSettings } from './settings.normalize';
import {
  adoptSyncedSettingsModifiedAt,
  pickSyncedSettings,
  sameSyncedSettings,
  savedSyncedSettingsModifiedAt,
  saveSyncedSettingsModifiedAt,
  setSyncedSettingsModifiedAt,
  syncedSettingsModifiedAt,
  SYNCED_SETTINGS_STAMP_KEY,
  touchSyncedSettings,
  withSyncedSettings,
  type IncomingSyncedSettings,
  type SyncedSettings,
} from './syncedSettings';

// Re-export types and constants for existing consumers
export type {
  BinSortField,
  SortFieldConfig,
  BinListSortOrder,
  PrintOrientation,
  PrintViewSettings,
  UserSettings,
  LabelSheetMode,
} from './settings.types';
export {
  DEFAULT_BIN_LIST_SORT_ORDER,
  DEFAULT_PRINT_VIEW_SETTINGS,
  DEFAULT_SETTINGS,
} from './settings.types';
export { normalizeSortOrder } from './settings.normalize';

/**
 * Restore a single key to its default, cloning array defaults so the shared
 * DEFAULT_SETTINGS arrays are never aliased into live state. Generic over a
 * single key K so the assignment type-checks (a union key would widen to never).
 */
// oxlint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- K links target/key/value so the assignment type-checks; a union key would widen to never.
function restoreDefault<K extends keyof UserSettings>(target: UserSettings, key: K): void {
  const value = DEFAULT_SETTINGS[key];
  target[key] = Array.isArray(value) ? (value.slice() as UserSettings[K]) : value;
}

function syncedKeys(settings: UserSettings): (keyof SyncedSettings)[] {
  return Object.keys(pickSyncedSettings(settings)) as (keyof SyncedSettings)[];
}

interface SettingsState {
  settings: UserSettings;

  /**
   * Update a single setting. Returns Result indicating persistence success.
   * State is always updated in memory; Err means it won't survive reload.
   */
  updateSetting: <K extends keyof UserSettings>(
    key: K,
    value: UserSettings[K]
  ) => Result<void, StorageError>;
  /**
   * Update multiple settings. Returns Result indicating persistence success.
   */
  updateSettings: (updates: Partial<UserSettings>) => Result<void, StorageError>;
  /** Reset all settings to defaults. Returns Result indicating persistence success. */
  resetSettings: () => Result<void, StorageError>;

  /**
   * Reset a subset of settings to their defaults (per-section reset). Each
   * listed key is restored from DEFAULT_SETTINGS; all other settings are left
   * untouched. Returns Result indicating persistence success.
   */
  resetSettingKeys: (keys: (keyof UserSettings)[]) => Result<void, StorageError>;

  /** Save categories as defaults for new layouts. Returns Result indicating persistence success. */
  saveCategoriesAsDefaults: (categories: Category[]) => Result<void, StorageError>;

  /**
   * Lay another device's synced settings over these and take its timestamp,
   * without counting as a local edit (which would push them straight back).
   */
  applySyncedSettings: (
    incoming: IncomingSyncedSettings,
    modifiedAt: number
  ) => Result<void, StorageError>;
}

/**
 * Settings store — user preferences persisted to localStorage (`gridfinity-settings-v1`).
 * Includes theme, locale, print settings, grid display options, and feature toggles.
 */
type SettingsWriteListener = (keys: readonly (keyof UserSettings)[]) => void;
const writeListeners = new Set<SettingsWriteListener>();

/** Runs after each local write with the keys that it set, also when no value changed. */
export function onSettingsWrite(listener: SettingsWriteListener): () => void {
  writeListeners.add(listener);
  return () => {
    writeListeners.delete(listener);
  };
}

export const useSettingsStore = create<SettingsState>()((set, get) => {
  /** Settings this tab changed but has not stored, because a save can fail. */
  const unsaved = new Set<keyof UserSettings>();

  /**
   * Store this tab's values of `keys` and of every setting still unsaved. The
   * rest stay as stored: another tab may have changed them since this one loaded.
   * If nothing stored can be read, everything this tab holds goes out: defaults
   * in its place would lose the person's settings.
   */
  const save = (keys: readonly (keyof UserSettings)[]): Result<void, StorageError> => {
    const { settings } = get();
    for (const key of keys) unsaved.add(key);
    const changed = Object.fromEntries(
      [...unsaved].map((key) => [key, settings[key]])
    ) as Partial<UserSettings>;
    const saved = saveSettings({ ...(loadStoredSettings() ?? settings), ...changed });
    if (isOk(saved)) unsaved.clear();
    return saved;
  };

  /**
   * Every local write goes through here, with the keys that it sets. It takes
   * newer synced settings that another tab saved first, since an edit stamps
   * them as one group; and saves the stamp only along with them.
   */
  const commit = (
    update: (current: UserSettings) => UserSettings,
    keys: readonly (keyof UserSettings)[]
  ): Result<void, StorageError> => {
    adoptSavedSyncedSettings();
    const current = get().settings;
    const newSettings = update(current);
    set({ settings: newSettings });
    for (const listener of [...writeListeners]) listener(keys);
    if (!sameSyncedSettings(current, newSettings)) touchSyncedSettings();
    // The stamp saved below covers the whole group, so a newer one takes all of it along.
    const newerGroup = syncedSettingsModifiedAt() > savedSyncedSettingsModifiedAt();
    const saved = save(newerGroup ? [...keys, ...syncedKeys(newSettings)] : keys);
    // A stamp kept in this tab by a failed save goes out with the next one that works.
    if (isOk(saved)) saveSyncedSettingsModifiedAt();
    return saved;
  };

  const settings = loadSettings();
  // Read now, with the settings it belongs to: read later, it could be the
  // stamp of an edit another tab saved since, and this tab would never take it.
  adoptSyncedSettingsModifiedAt(savedSyncedSettingsModifiedAt());

  return {
    settings,

    updateSetting: (key, value) => commit((current) => ({ ...current, [key]: value }), [key]),

    updateSettings: (updates) =>
      commit(
        (current) => ({ ...current, ...updates }),
        Object.keys(updates) as (keyof UserSettings)[]
      ),

    // Deep clone so live state never aliases DEFAULT_SETTINGS' nested
    // arrays/objects (consistent with resetSettingKeys' per-key cloning).
    resetSettings: () =>
      commit(
        () => structuredClone(DEFAULT_SETTINGS),
        // The stored keys too: one without a default, such as the bed depth, has to go.
        Object.keys({ ...loadSettings(), ...DEFAULT_SETTINGS }) as (keyof UserSettings)[]
      ),

    resetSettingKeys: (keys) =>
      commit((current) => {
        const newSettings = { ...current };
        for (const key of keys) {
          restoreDefault(newSettings, key);
        }
        return newSettings;
      }, keys),

    saveCategoriesAsDefaults: (categories) => {
      // Deep copy categories to avoid reference issues
      return commit(
        (current) => ({
          ...current,
          defaultCategories: categories.length > 0 ? categories.map((c) => ({ ...c })) : null,
        }),
        ['defaultCategories']
      );
    },

    applySyncedSettings: (incoming, modifiedAt) => {
      const newSettings = withSyncedSettings(get().settings, incoming);
      set({ settings: newSettings });
      const saved = save(syncedKeys(newSettings));
      // Only once the settings are saved: a stamp saved over older settings
      // would make this device read as current and never take the copy again.
      if (isOk(saved)) setSyncedSettingsModifiedAt(modifiedAt);
      return saved;
    },
  };
});

/**
 * Take the synced settings another tab saved under a newer stamp. Tabs keep
 * settings in memory, and every tab drains the one outbox, so a tab that
 * missed the edit would otherwise push older settings in its place.
 */
export function adoptSavedSyncedSettings(): void {
  const saved = savedSyncedSettingsModifiedAt();
  if (saved <= syncedSettingsModifiedAt()) return;
  // The other tab saved the settings before their stamp.
  const incoming = pickSyncedSettings(loadSettings());
  useSettingsStore.setState({
    settings: withSyncedSettings(useSettingsStore.getState().settings, incoming),
  });
  adoptSyncedSettingsModifiedAt(saved);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === SYNCED_SETTINGS_STAMP_KEY) adoptSavedSyncedSettings();
  });
}
