import { isErr } from '@/core/result';
import { adoptSavedSyncedSettings, useSettingsStore } from '@/core/store/settings';
import { DEFAULT_SETTINGS } from '@/core/store/settings.types';
import {
  onSyncedSettingsTouched,
  parseSyncedSettings,
  pickSyncedSettings,
  sameSyncedSettings,
  setSyncedSettingsModifiedAt,
  syncedSettingsModifiedAt,
  type SyncedSettings,
} from '@/core/store/syncedSettings';
import type { SettingsAdapter, SyncableItem } from './types';
import { syncPersistError } from './persistError';

/** The one group of synced settings; mirrors `SETTINGS_IDS` in api/_lib/settingsSyncValidation.ts. */
export const PRINT_SETTINGS_ID = 'print';

/**
 * Settings changed before this device stamped them, which is any change made
 * before settings synced. Older than every real edit, so an account's copy
 * wins over them, but still pushed to an account that has none.
 */
const UNSTAMPED_MODIFIED_AT = 1;

function current(): SyncableItem<SyncedSettings> | null {
  // A storage event can land after this tab's push starts.
  adoptSavedSyncedSettings();
  const settings = useSettingsStore.getState().settings;
  const modifiedAt = syncedSettingsModifiedAt();
  // Never touched here: the account's copy, if any, should land as it is.
  if (modifiedAt === 0 && sameSyncedSettings(settings, DEFAULT_SETTINGS)) return null;
  return {
    id: PRINT_SETTINGS_ID,
    payload: pickSyncedSettings(settings),
    modifiedAt: modifiedAt || UNSTAMPED_MODIFIED_AT,
  };
}

/**
 * The settings that follow an account, as one item. A remote copy is applied
 * through the store's own action, which takes its timestamp without counting
 * as an edit, so it never echoes back.
 */
export const settingsAdapter: SettingsAdapter = {
  list(): Promise<SyncableItem<SyncedSettings>[]> {
    const item = current();
    return Promise.resolve(item ? [item] : []);
  },

  get(id: string): Promise<SyncableItem<SyncedSettings> | null> {
    return Promise.resolve(id === PRINT_SETTINGS_ID ? current() : null);
  },

  applyRemote(item: SyncableItem<SyncedSettings>): Promise<void> {
    if (item.id !== PRINT_SETTINGS_ID) return Promise.resolve();
    const incoming = parseSyncedSettings(item.payload);
    if (!incoming) return Promise.resolve();
    const saved = useSettingsStore.getState().applySyncedSettings(incoming, item.modifiedAt);
    if (isErr(saved)) {
      return Promise.reject(syncPersistError('saveSettings', 'synced settings', saved.error));
    }
    return Promise.resolve();
  },

  /**
   * Settings are not removed with an account's items: the values stay, as
   * they did before settings synced, and only lose their stamp, so the next
   * account's own copy wins over them.
   */
  applyRemoteDelete(id: string): Promise<void> {
    if (id === PRINT_SETTINGS_ID) setSyncedSettingsModifiedAt(0);
    return Promise.resolve();
  },

  subscribe(listener) {
    return onSyncedSettingsTouched((modifiedAt) => {
      listener({ kind: 'put', id: PRINT_SETTINGS_ID, modifiedAt });
    });
  },
};
