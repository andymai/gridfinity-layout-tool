import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useSettingsStore } from '@/core/store/settings';
import { DEFAULT_SETTINGS } from '@/core/store/settings.types';
import {
  type SyncedSettings,
  __resetSyncedSettingsForTests,
  pickSyncedSettings,
  syncedSettingsModifiedAt,
} from '@/core/store/syncedSettings';
import { PRINT_SETTINGS_ID, settingsAdapter } from './settingsAdapter';

beforeEach(() => {
  localStorage.clear();
  __resetSyncedSettingsForTests();
  useSettingsStore.setState({ settings: structuredClone(DEFAULT_SETTINGS) });
});

describe('settingsAdapter', () => {
  it('lists nothing on a device that never changed them, so the account copy lands', async () => {
    useSettingsStore.getState().updateSetting('theme', 'light');
    expect(await settingsAdapter.list()).toEqual([]);
    expect(await settingsAdapter.get(PRINT_SETTINGS_ID)).toBeNull();
  });

  it('lists settings changed before they synced as older than any edit', async () => {
    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, splitMode: 'gridLines' },
    });
    const [item] = await settingsAdapter.list();
    expect(item).toMatchObject({ id: PRINT_SETTINGS_ID, modifiedAt: 1 });
    expect(item.payload.splitMode).toBe('gridLines');
  });

  it('lists an edit at its stamp, with only the synced settings', async () => {
    useSettingsStore.getState().updateSetting('splitMode', 'gridLines');
    const item = await settingsAdapter.get(PRINT_SETTINGS_ID);
    expect(item?.modifiedAt).toBe(syncedSettingsModifiedAt());
    expect(item?.payload).toEqual(pickSyncedSettings(useSettingsStore.getState().settings));
  });

  it('reports a local edit to sync, and not a remote copy it applies', async () => {
    const listener = vi.fn();
    const unsubscribe = settingsAdapter.subscribe(listener);

    useSettingsStore.getState().updateSetting('splitMode', 'gridLines');
    await settingsAdapter.applyRemote({
      id: PRINT_SETTINGS_ID,
      payload: { ...pickSyncedSettings(DEFAULT_SETTINGS), defaultPrintBedSize: 300 },
      modifiedAt: Date.now() + 1000,
    });
    unsubscribe();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'put', id: PRINT_SETTINGS_ID })
    );
    expect(useSettingsStore.getState().settings.defaultPrintBedSize).toBe(300);
  });

  it('sends the newer settings another tab saved, not the ones this tab holds', async () => {
    syncedSettingsModifiedAt();
    const later = Date.now() + 1000;
    localStorage.setItem(
      'gridfinity-settings-v1',
      JSON.stringify({ ...DEFAULT_SETTINGS, splitMode: 'gridLines' })
    );
    localStorage.setItem('gflt-synced-settings-modified-at', String(later));

    const item = await settingsAdapter.get(PRINT_SETTINGS_ID);

    expect(item).toMatchObject({ modifiedAt: later, payload: { splitMode: 'gridLines' } });
  });

  it('ignores a group it does not know', async () => {
    await settingsAdapter.applyRemote({
      id: 'appearance',
      payload: { splitMode: 'gridLines' } as unknown as SyncedSettings,
      modifiedAt: 9000,
    });
    expect(useSettingsStore.getState().settings.splitMode).toBe('equal');
    expect(syncedSettingsModifiedAt()).toBe(0);
  });

  it('keeps the values through a wipe, and only drops their stamp', async () => {
    useSettingsStore.getState().updateSetting('splitMode', 'gridLines');
    await settingsAdapter.applyRemoteDelete(PRINT_SETTINGS_ID, { keepOpen: true });
    expect(useSettingsStore.getState().settings.splitMode).toBe('gridLines');
    expect(syncedSettingsModifiedAt()).toBe(0);
    const [item] = await settingsAdapter.list();
    expect(item.modifiedAt).toBe(1);
  });
});
