// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SETTINGS_STORAGE_KEY } from '@/core/storage/storageKeys';
import { useSettingsStore } from './settings';
import { DEFAULT_SETTINGS } from './settings.types';
import {
  __resetSyncedSettingsForTests,
  onSyncedSettingsTouched,
  parseSyncedSettings,
  pickSyncedSettings,
  syncedSettingsModifiedAt,
  withSyncedSettings,
} from './syncedSettings';

const STAMP_KEY = 'gflt-synced-settings-modified-at';

beforeEach(() => {
  localStorage.clear();
  __resetSyncedSettingsForTests();
  useSettingsStore.setState({ settings: structuredClone(DEFAULT_SETTINGS) });
});

describe('the synced-settings stamp', () => {
  it('moves on an edit to a synced setting, and tells sync', () => {
    const touched = vi.fn();
    onSyncedSettingsTouched(touched);

    useSettingsStore.getState().updateSetting('splitMode', 'gridLines');

    const stamp = syncedSettingsModifiedAt();
    expect(stamp).toBeGreaterThan(0);
    expect(touched).toHaveBeenCalledWith(stamp);
    expect(localStorage.getItem(STAMP_KEY)).toBe(String(stamp));
  });

  it('moves when the currency changes', () => {
    const touched = vi.fn();
    onSyncedSettingsTouched(touched);
    const print = useSettingsStore.getState().settings.printSettings;

    useSettingsStore.getState().updateSetting('printSettings', { ...print, currency: 'EUR' });

    expect(touched).toHaveBeenCalledWith(syncedSettingsModifiedAt());
  });

  it('stays put on an edit to a device setting, or one that changes nothing', () => {
    const touched = vi.fn();
    onSyncedSettingsTouched(touched);

    useSettingsStore.getState().updateSetting('theme', 'light');
    useSettingsStore.getState().updateSetting('splitMode', 'equal');
    useSettingsStore
      .getState()
      .updateSetting('printSettings', { ...DEFAULT_SETTINGS.printSettings });

    expect(touched).not.toHaveBeenCalled();
    expect(syncedSettingsModifiedAt()).toBe(0);
  });

  it('moves when saving layout defaults changes the bed', () => {
    useSettingsStore
      .getState()
      .saveCurrentAsDefaults({ width: 10, depth: 8, height: 12 }, 300, 42, 7, 3);
    expect(syncedSettingsModifiedAt()).toBeGreaterThan(0);
  });

  it('runs forward even when the clock runs back', () => {
    localStorage.setItem(STAMP_KEY, String(Date.now() + 60_000));
    __resetSyncedSettingsForTests();
    const before = syncedSettingsModifiedAt();

    useSettingsStore.getState().updateSetting('splitMode', 'gridLines');

    expect(syncedSettingsModifiedAt()).toBe(before + 1);
  });

  it("takes another device's copy and its time without telling sync", () => {
    const touched = vi.fn();
    onSyncedSettingsTouched(touched);

    useSettingsStore.getState().applySyncedSettings({ splitMode: 'gridLines' }, 5000);

    expect(useSettingsStore.getState().settings.splitMode).toBe('gridLines');
    expect(syncedSettingsModifiedAt()).toBe(5000);
    expect(touched).not.toHaveBeenCalled();
  });
});

describe('a failed save', () => {
  it('saves a stamp kept in the tab with the next save that works', () => {
    const setItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === SETTINGS_STORAGE_KEY) throw new DOMException('full', 'QuotaExceededError');
      setItem.call(this, key, value);
    });
    useSettingsStore.getState().updateSetting('splitMode', 'gridLines');
    spy.mockRestore();

    useSettingsStore.getState().updateSetting('theme', 'light');

    expect(localStorage.getItem(STAMP_KEY)).toBe(String(syncedSettingsModifiedAt()));
    expect(JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}')).toMatchObject({
      splitMode: 'gridLines',
    });
  });

  it('keeps the stamp of a local edit in this tab, and still tells sync', () => {
    const touched = vi.fn();
    onSyncedSettingsTouched(touched);
    const setItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === SETTINGS_STORAGE_KEY) throw new DOMException('full', 'QuotaExceededError');
      setItem.call(this, key, value);
    });

    useSettingsStore.getState().updateSetting('splitMode', 'gridLines');
    spy.mockRestore();

    expect(touched).toHaveBeenCalledWith(syncedSettingsModifiedAt());
    expect(syncedSettingsModifiedAt()).toBeGreaterThan(0);
    expect(localStorage.getItem(STAMP_KEY)).toBeNull();
  });

  it("keeps the old stamp when another device's copy cannot be saved", () => {
    const setItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === SETTINGS_STORAGE_KEY) throw new DOMException('full', 'QuotaExceededError');
      setItem.call(this, key, value);
    });

    const saved = useSettingsStore.getState().applySyncedSettings({ splitMode: 'gridLines' }, 5000);
    spy.mockRestore();

    expect(saved.ok).toBe(false);
    expect(syncedSettingsModifiedAt()).toBe(0);
    expect(localStorage.getItem(STAMP_KEY)).toBeNull();
  });
});

describe('another tab', () => {
  function editInAnotherTab(modifiedAt: number): void {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, theme: 'light', splitMode: 'gridLines' })
    );
    localStorage.setItem(STAMP_KEY, String(modifiedAt));
  }

  it('takes the synced settings another tab saved later, and none of its device settings', () => {
    syncedSettingsModifiedAt();
    editInAnotherTab(Date.now() + 1000);

    window.dispatchEvent(new StorageEvent('storage', { key: STAMP_KEY }));

    const { settings } = useSettingsStore.getState();
    expect(settings.splitMode).toBe('gridLines');
    expect(settings.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(syncedSettingsModifiedAt()).toBe(Number(localStorage.getItem(STAMP_KEY)));
  });

  it('takes an edit another tab saved after this tab loaded', async () => {
    localStorage.setItem(STAMP_KEY, '1000');
    vi.resetModules();
    const { useSettingsStore: loaded } = await import('./settings');
    editInAnotherTab(2000);

    window.dispatchEvent(new StorageEvent('storage', { key: STAMP_KEY }));

    expect(loaded.getState().settings.splitMode).toBe('gridLines');
  });

  it('saves no older synced settings over a later tab’s when it saves a device setting', () => {
    syncedSettingsModifiedAt();
    const later = Date.now() + 1000;
    editInAnotherTab(later);

    useSettingsStore.getState().updateSetting('reduceMotion', true);

    expect(JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}')).toMatchObject({
      splitMode: 'gridLines',
      reduceMotion: true,
    });
    expect(localStorage.getItem(STAMP_KEY)).toBe(String(later));
  });

  it('keeps its own settings when they are newer than the saved ones', () => {
    useSettingsStore.getState().updateSetting('splitMode', 'gridLines');
    const mine = syncedSettingsModifiedAt();
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, splitMode: 'equal' })
    );
    localStorage.setItem(STAMP_KEY, String(mine - 10));

    window.dispatchEvent(new StorageEvent('storage', { key: STAMP_KEY }));

    expect(useSettingsStore.getState().settings.splitMode).toBe('gridLines');
    expect(syncedSettingsModifiedAt()).toBe(mine);
  });
});

describe('pickSyncedSettings', () => {
  it('reads a square bed as a null depth, and clamps what the server would refuse', () => {
    const picked = pickSyncedSettings({
      ...DEFAULT_SETTINGS,
      defaultPrintBedSize: 5000,
      printSettings: { ...DEFAULT_SETTINGS.printSettings, nozzleSizeMm: 0.1 },
    });
    expect(picked.defaultPrintBedDepth).toBeNull();
    expect(picked.defaultPrintBedSize).toBe(3000);
    expect(picked.printSettings.nozzleSizeMm).toBe(0.2);
  });

  it('carries the currency, and a saved value that is not a code as the region', () => {
    const withCurrency = (currency: string | null) =>
      pickSyncedSettings({
        ...DEFAULT_SETTINGS,
        printSettings: { ...DEFAULT_SETTINGS.printSettings, currency },
      }).printSettings.currency;
    expect(withCurrency('EUR')).toBe('EUR');
    expect(withCurrency(null)).toBeNull();
    expect(withCurrency('euro')).toBeNull();
  });

  it('carries no price as null, not as zero', () => {
    const synced = pickSyncedSettings({
      ...DEFAULT_SETTINGS,
      printSettings: { ...DEFAULT_SETTINGS.printSettings, filamentCostPerKg: null },
    });
    expect(synced.printSettings.filamentCostPerKg).toBeNull();
  });

  it('carries none of the device settings', () => {
    expect(Object.keys(pickSyncedSettings(DEFAULT_SETTINGS)).sort()).toEqual([
      'defaultPrintBedDepth',
      'defaultPrintBedSize',
      'printSettings',
      'splitMode',
    ]);
  });
});

describe('a remote copy', () => {
  it('keeps the fields that check out and drops the rest', () => {
    expect(
      parseSyncedSettings({
        splitMode: 'halves',
        defaultPrintBedSize: 220,
        defaultPrintBedDepth: 9999,
        printSettings: { nozzleSizeMm: 0.6, infillPercent: 'lots' },
        theme: 'light',
      })
    ).toEqual({ defaultPrintBedSize: 220, printSettings: { nozzleSizeMm: 0.6 } });
    expect(parseSyncedSettings('print')).toBeNull();
  });

  it('takes a currency code or null, and drops anything else', () => {
    expect(parseSyncedSettings({ printSettings: { currency: 'JPY' } })).toEqual({
      printSettings: { currency: 'JPY' },
    });
    expect(parseSyncedSettings({ printSettings: { currency: null } })).toEqual({
      printSettings: { currency: null },
    });
    expect(parseSyncedSettings({ printSettings: { currency: 'yen' } })).toEqual({
      printSettings: {},
    });
  });

  it('takes null as the typical price, and the old default with no currency as null', () => {
    const cost = (printSettings: Record<string, unknown>) =>
      parseSyncedSettings({ printSettings })?.printSettings?.filamentCostPerKg;
    expect(cost({ filamentCostPerKg: null })).toBeNull();
    expect(cost({ filamentCostPerKg: 20 })).toBeNull();
    expect(cost({ filamentCostPerKg: 20, currency: null })).toBeNull();
    expect(cost({ filamentCostPerKg: 20, currency: 'GBP' })).toBe(20);
    expect(cost({ filamentCostPerKg: 25 })).toBe(25);
    expect(cost({ filamentCostPerKg: 'cheap' })).toBeUndefined();
  });

  it('lays a remote currency over this device, and keeps its own when the copy has none', () => {
    const here = {
      ...DEFAULT_SETTINGS,
      printSettings: { ...DEFAULT_SETTINGS.printSettings, currency: 'EUR' },
    };
    expect(
      withSyncedSettings(here, { printSettings: { currency: 'JPY' } }).printSettings.currency
    ).toBe('JPY');
    expect(
      withSyncedSettings(here, { printSettings: { currency: null } }).printSettings.currency
    ).toBeNull();
    expect(withSyncedSettings(here, { printSettings: {} }).printSettings.currency).toBe('EUR');
  });

  it('leaves this device its own value for a field the copy lacks', () => {
    const here = {
      ...DEFAULT_SETTINGS,
      defaultPrintBedDepth: 200,
      printSettings: { ...DEFAULT_SETTINGS.printSettings, infillPercent: 30 },
    };
    const next = withSyncedSettings(here, { printSettings: { nozzleSizeMm: 0.6 } });
    expect(next.printSettings).toEqual({ ...here.printSettings, nozzleSizeMm: 0.6 });
    expect(next.defaultPrintBedDepth).toBe(200);
    expect(withSyncedSettings(here, { defaultPrintBedDepth: null }).defaultPrintBedDepth).toBe(
      undefined
    );
  });
});
