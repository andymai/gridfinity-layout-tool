import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  useSettingsStore,
  DEFAULT_SETTINGS,
  DEFAULT_PRINT_VIEW_SETTINGS,
  DEFAULT_BIN_LIST_SORT_ORDER,
  normalizeSortOrder,
  onSettingsWrite,
} from '@/core/store/settings';
import type { BinListSortOrder } from '@/core/store/settings';
import { resetAllStores, createIsolatedLocalStorageMock } from '@/test/testUtils';
import { isOk, isErr } from '@/core/result';
import { categoryId } from '@/core/types';
import { SETTINGS_STORAGE_KEY } from '@/core/storage/storageKeys';
import { SYNCED_SETTINGS_STAMP_KEY } from '@/core/store/syncedSettings';

describe('settings store', () => {
  let localStorageMock: ReturnType<typeof createIsolatedLocalStorageMock>;

  beforeEach(() => {
    // Create isolated localStorage mock per test
    localStorageMock = createIsolatedLocalStorageMock();
    Object.defineProperty(global, 'localStorage', {
      value: localStorageMock.mock,
      writable: true,
      configurable: true,
    });

    // Reset all stores for isolation
    resetAllStores();
    vi.clearAllMocks();
  });

  afterEach(() => {
    localStorageMock.cleanup();
    vi.restoreAllMocks();
  });

  describe('initial state', () => {
    it('has default settings', () => {
      const settings = useSettingsStore.getState().settings;
      expect(settings.defaultDrawerWidth).toBe(10);
      expect(settings.defaultDrawerDepth).toBe(8);
      expect(settings.defaultDrawerHeight).toBe(12);
      expect(settings.defaultLayerHeight).toBe(3);
      expect(settings.defaultPrintBedSize).toBe(256);
      expect(settings.defaultGridUnitMm).toBe(42);
      expect(settings.defaultHeightUnitMm).toBe(7);
      expect(settings.defaultZoom).toBe(1.0);
    });
  });

  describe('updateSetting', () => {
    it('updates a single setting', () => {
      const { updateSetting } = useSettingsStore.getState();
      updateSetting('defaultDrawerWidth', 15);

      const settings = useSettingsStore.getState().settings;
      expect(settings.defaultDrawerWidth).toBe(15);
    });

    it('persists to localStorage', () => {
      const { updateSetting } = useSettingsStore.getState();
      updateSetting('defaultDrawerWidth', 15);

      expect(localStorageMock.mock.setItem).toHaveBeenCalled();
      const savedData = JSON.parse(localStorageMock.mock._store['gridfinity-settings-v1']);
      expect(savedData.defaultDrawerWidth).toBe(15);
    });

    it('preserves other settings when updating one', () => {
      const { updateSetting } = useSettingsStore.getState();
      updateSetting('defaultDrawerWidth', 15);

      const settings = useSettingsStore.getState().settings;
      expect(settings.defaultDrawerDepth).toBe(8);
      expect(settings.defaultPrintBedSize).toBe(256);
    });

    it('updates default layer height', () => {
      const { updateSetting } = useSettingsStore.getState();
      updateSetting('defaultLayerHeight', 5);

      const settings = useSettingsStore.getState().settings;
      expect(settings.defaultLayerHeight).toBe(5);
    });
  });

  describe('updateSettings', () => {
    it('updates multiple settings at once', () => {
      const { updateSettings } = useSettingsStore.getState();
      updateSettings({
        defaultDrawerWidth: 20,
        defaultDrawerDepth: 15,
        defaultPrintBedSize: 300,
      });

      const settings = useSettingsStore.getState().settings;
      expect(settings.defaultDrawerWidth).toBe(20);
      expect(settings.defaultDrawerDepth).toBe(15);
      expect(settings.defaultPrintBedSize).toBe(300);
    });

    it('persists all updates to localStorage', () => {
      const { updateSettings } = useSettingsStore.getState();
      updateSettings({
        defaultDrawerWidth: 20,
        defaultDrawerDepth: 15,
      });

      const savedData = JSON.parse(localStorageMock.mock._store['gridfinity-settings-v1']);
      expect(savedData.defaultDrawerWidth).toBe(20);
      expect(savedData.defaultDrawerDepth).toBe(15);
    });
  });

  describe('resetSettings', () => {
    it('resets all settings to defaults', () => {
      const { updateSettings, resetSettings } = useSettingsStore.getState();

      // Change some settings
      updateSettings({
        defaultDrawerWidth: 50,
        defaultPrintBedSize: 400,
      });

      // Reset
      resetSettings();

      const settings = useSettingsStore.getState().settings;
      expect(settings.defaultDrawerWidth).toBe(10);
      expect(settings.defaultPrintBedSize).toBe(256);
    });

    it('persists reset to localStorage', () => {
      const { updateSettings, resetSettings } = useSettingsStore.getState();

      updateSettings({ defaultDrawerWidth: 50 });
      resetSettings();

      const savedData = JSON.parse(localStorageMock.mock._store['gridfinity-settings-v1']);
      expect(savedData.defaultDrawerWidth).toBe(10);
    });
  });

  describe('resetSettingKeys', () => {
    it('resets only the listed keys, leaving others untouched', () => {
      const { updateSettings, resetSettingKeys } = useSettingsStore.getState();

      updateSettings({
        defaultDrawerWidth: 50,
        defaultPrintBedSize: 400,
        defaultZoom: 2,
      });

      resetSettingKeys(['defaultDrawerWidth', 'defaultPrintBedSize']);

      const settings = useSettingsStore.getState().settings;
      expect(settings.defaultDrawerWidth).toBe(DEFAULT_SETTINGS.defaultDrawerWidth);
      expect(settings.defaultPrintBedSize).toBe(DEFAULT_SETTINGS.defaultPrintBedSize);
      // Not in the list — preserved.
      expect(settings.defaultZoom).toBe(2);
    });

    it('clones array defaults so live state never aliases DEFAULT_SETTINGS', () => {
      const { updateSetting, resetSettingKeys } = useSettingsStore.getState();
      updateSetting('dismissedHints', ['some-hint']);

      resetSettingKeys(['dismissedHints']);

      const hints = useSettingsStore.getState().settings.dismissedHints;
      expect(hints).toEqual(DEFAULT_SETTINGS.dismissedHints);
      expect(hints).not.toBe(DEFAULT_SETTINGS.dismissedHints);
    });

    it('persists the reset to localStorage', () => {
      const { updateSetting, resetSettingKeys } = useSettingsStore.getState();
      updateSetting('defaultDrawerWidth', 50);

      resetSettingKeys(['defaultDrawerWidth']);

      const savedData = JSON.parse(localStorageMock.mock._store['gridfinity-settings-v1']);
      expect(savedData.defaultDrawerWidth).toBe(DEFAULT_SETTINGS.defaultDrawerWidth);
    });
  });

  describe('DEFAULT_SETTINGS', () => {
    it('matches createDefaultLayout values', () => {
      // These should match the values in createDefaultLayout in constants.ts
      expect(DEFAULT_SETTINGS.defaultDrawerWidth).toBe(10);
      expect(DEFAULT_SETTINGS.defaultDrawerDepth).toBe(8);
      expect(DEFAULT_SETTINGS.defaultDrawerHeight).toBe(12);
      expect(DEFAULT_SETTINGS.defaultLayerHeight).toBe(3);
      expect(DEFAULT_SETTINGS.defaultPrintBedSize).toBe(256);
      expect(DEFAULT_SETTINGS.defaultGridUnitMm).toBe(42);
      expect(DEFAULT_SETTINGS.defaultHeightUnitMm).toBe(7);
    });
  });

  describe('write listeners', () => {
    it('get the keys that each write set, also when no value changed', () => {
      const writes: (readonly string[])[] = [];
      const stop = onSettingsWrite((keys) => writes.push(keys));
      const store = useSettingsStore.getState();
      store.updateSetting('theme', store.settings.theme);
      store.updateSettings({ accentColor: 'sky', uiDensity: 'compact' });
      store.resetSettingKeys(['previewBackground']);
      stop();
      store.updateSetting('theme', 'light');
      expect(writes).toEqual([['theme'], ['accentColor', 'uiDensity'], ['previewBackground']]);
    });
  });

  describe('error handling', () => {
    it('returns Err result when save fails due to quota', () => {
      // Make setItem throw
      localStorageMock.mock.setItem = vi.fn(() => {
        throw new Error('QuotaExceededError');
      });

      // Try to update a setting
      const { updateSetting } = useSettingsStore.getState();
      const result = updateSetting('defaultDrawerWidth', 20);

      // State should still be updated in memory even if save failed
      expect(useSettingsStore.getState().settings.defaultDrawerWidth).toBe(20);
      // But the Result signals the persistence failure
      expect(isErr(result)).toBe(true);
    });

    it('returns Ok result when save succeeds', () => {
      const { updateSetting } = useSettingsStore.getState();
      const result = updateSetting('defaultDrawerWidth', 20);

      expect(isOk(result)).toBe(true);
    });

    it('handles resetSettings save errors gracefully with Result', () => {
      // Make setItem throw
      localStorageMock.mock.setItem = vi.fn(() => {
        throw new Error('QuotaExceededError');
      });

      // Try to reset settings
      const { resetSettings } = useSettingsStore.getState();
      const result = resetSettings();

      // State should still be reset in memory
      expect(useSettingsStore.getState().settings.defaultDrawerWidth).toBe(
        DEFAULT_SETTINGS.defaultDrawerWidth
      );
      // Result signals the persistence failure
      expect(isErr(result)).toBe(true);
    });
  });

  describe('two tabs over one localStorage', () => {
    /** A tab: its own copy of the modules, so its own settings and stamp in memory. */
    async function openTab() {
      vi.resetModules();
      const { useSettingsStore: store } = await import('@/core/store/settings');
      const synced = await import('@/core/store/syncedSettings');
      return { store, synced, ...store.getState() };
    }

    const stored = (): Record<string, unknown> =>
      JSON.parse(localStorageMock.mock._store[SETTINGS_STORAGE_KEY]) as Record<string, unknown>;
    const storedStamp = (): number =>
      Number(localStorageMock.mock._store[SYNCED_SETTINGS_STAMP_KEY] ?? 0);

    function failSaves(save: () => { ok: boolean }): void {
      const works = localStorageMock.mock.setItem;
      localStorageMock.mock.setItem = vi.fn(() => {
        throw new Error('QuotaExceededError');
      });
      expect(save().ok).toBe(false);
      localStorageMock.mock.setItem = works;
    }

    it('keeps a different setting that each tab changed', async () => {
      const a = await openTab();
      const b = await openTab();

      a.updateSetting('rememberPanelState', false);
      b.updateSetting('theme', 'light');

      expect(stored()).toMatchObject({ rememberPanelState: false, theme: 'light' });
      expect(b.store.getState().settings.rememberPanelState).toBe(true);
    });

    it('keeps it through every kind of write', async () => {
      const a = await openTab();
      const b = await openTab();
      const categories = [{ id: categoryId('cat-1'), name: 'Tools', color: '#FF0000' }];

      a.updateSetting('rememberPanelState', false);
      b.saveCategoriesAsDefaults(categories);
      b.updateSettings({ defaultDrawerWidth: 15 });
      b.resetSettingKeys(['theme']);

      expect(stored()).toMatchObject({
        rememberPanelState: false,
        defaultCategories: categories,
        defaultDrawerWidth: 15,
        theme: DEFAULT_SETTINGS.theme,
      });
    });

    it('keeps an unsynced setting of the other tab when a sync pull lands', async () => {
      const a = await openTab();
      const b = await openTab();

      a.updateSetting('rememberPanelState', false);
      b.applySyncedSettings({ splitMode: 'gridLines' }, 5000);

      expect(stored()).toMatchObject({ rememberPanelState: false, splitMode: 'gridLines' });
      expect(storedStamp()).toBe(5000);
      expect(b.store.getState().settings.rememberPanelState).toBe(true);
    });

    it('stores a value whose own save failed with the next save that works', async () => {
      const a = await openTab();
      const b = await openTab();

      failSaves(() => b.updateSetting('uiDensity', 'compact'));
      a.updateSetting('rememberPanelState', false);
      b.updateSetting('theme', 'light');

      expect(stored()).toMatchObject({
        uiDensity: 'compact',
        rememberPanelState: false,
        theme: 'light',
      });
    });

    it('stores a value only once, so a later save leaves the other tab its change', async () => {
      const a = await openTab();
      const b = await openTab();

      failSaves(() => b.updateSetting('uiDensity', 'compact'));
      b.updateSetting('theme', 'light');
      a.updateSetting('uiDensity', 'comfortable');
      b.updateSetting('reduceMotion', true);

      expect(stored()).toMatchObject({ uiDensity: 'comfortable', reduceMotion: true });
    });

    it('stores a synced value whose own save failed along with its stamp', async () => {
      const a = await openTab();
      const b = await openTab();

      failSaves(() => b.updateSetting('splitMode', 'gridLines'));
      expect(storedStamp()).toBe(0);
      a.updateSetting('rememberPanelState', false);
      b.updateSetting('theme', 'light');

      expect(stored()).toMatchObject({
        splitMode: 'gridLines',
        rememberPanelState: false,
        theme: 'light',
      });
      expect(storedStamp()).toBe(b.synced.syncedSettingsModifiedAt());
      expect(storedStamp()).toBeGreaterThan(0);
    });

    it('stores a pulled copy whose own save failed with the next save that works', async () => {
      const a = await openTab();
      const b = await openTab();

      failSaves(() => b.applySyncedSettings({ splitMode: 'gridLines' }, 5000));
      a.updateSetting('rememberPanelState', false);
      b.updateSetting('theme', 'light');

      expect(stored()).toMatchObject({
        splitMode: 'gridLines',
        rememberPanelState: false,
        theme: 'light',
      });
      expect(storedStamp()).toBe(0);
    });

    it('never stores its stamp over synced settings that it does not hold', async () => {
      const a = await openTab();
      const b = await openTab();

      b.updateSetting('splitMode', 'gridLines');
      const stamp = b.synced.syncedSettingsModifiedAt();
      // A wipe in the other tab, then the copy of an account that is older than the edit here.
      a.synced.setSyncedSettingsModifiedAt(0);
      a.applySyncedSettings({ splitMode: 'equal', defaultPrintBedSize: 300 }, 5000);
      b.updateSetting('theme', 'light');

      expect(storedStamp()).toBe(stamp);
      expect(stored()).toMatchObject({
        splitMode: 'gridLines',
        defaultPrintBedSize: DEFAULT_SETTINGS.defaultPrintBedSize,
      });
    });

    describe('when the stored settings cannot be read', () => {
      const damages: [string, () => void][] = [
        ['are gone', () => localStorage.removeItem(SETTINGS_STORAGE_KEY)],
        [
          'are cut off',
          () => {
            const text = localStorageMock.mock._store[SETTINGS_STORAGE_KEY];
            localStorage.setItem(SETTINGS_STORAGE_KEY, text.slice(0, text.length / 2));
          },
        ],
        ['are a list', () => localStorage.setItem(SETTINGS_STORAGE_KEY, '[]')],
        ['are a number', () => localStorage.setItem(SETTINGS_STORAGE_KEY, '7')],
        [
          'fail to load',
          () => {
            const works = localStorageMock.mock.getItem;
            localStorageMock.mock.getItem = vi.fn((key: string) => {
              if (key === SETTINGS_STORAGE_KEY) throw new Error('SecurityError');
              return works(key);
            });
          },
        ],
      ];

      async function openTabWithOwnSettings() {
        const tab = await openTab();
        tab.updateSettings({
          theme: 'light',
          exportUrl: 'https://printer.example/upload',
          defaultCategories: [{ id: categoryId('cat-1'), name: 'Tools', color: '#FF0000' }],
          savedColorPalettes: [
            {
              id: 'palette-1',
              name: 'Workshop',
              createdAt: '2026-01-01T00:00:00.000Z',
              colors: {
                body: '#111111',
                lip: { corners: 1, bands: 1, cells: { '0-0': '#222222' } },
                labelTab: '#333333',
                base: '#444444',
                scoop: '#555555',
                dividers: '#666666',
              },
            },
          ],
        });
        return tab;
      }

      it.each(damages)(
        'stores everything this tab holds after an edit: they %s',
        async (_, damage) => {
          const tab = await openTabWithOwnSettings();
          const before = stored();

          damage();
          expect(tab.updateSetting('reduceMotion', true).ok).toBe(true);

          expect(stored()).toEqual({ ...before, reduceMotion: true });
        }
      );

      it.each(damages)(
        'stores everything this tab holds after a sync pull: they %s',
        async (_, damage) => {
          const tab = await openTabWithOwnSettings();
          const before = stored();

          damage();
          expect(tab.applySyncedSettings({ splitMode: 'gridLines' }, 5000).ok).toBe(true);

          expect(stored()).toEqual({ ...before, splitMode: 'gridLines' });
          expect(storedStamp()).toBe(5000);
        }
      );
    });

    it('clears the values that the other tab saved on a full reset', async () => {
      const a = await openTab();
      const b = await openTab();

      a.updateSettings({ rememberPanelState: false, defaultPrintBedDepth: 200 });
      b.resetSettings();

      expect(stored()).toEqual(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));
    });

    it('removes a stored setting that has no default on a full reset', async () => {
      localStorage.setItem(
        SETTINGS_STORAGE_KEY,
        JSON.stringify({ ...DEFAULT_SETTINGS, retiredSetting: 'old' })
      );
      const { resetSettings } = await openTab();

      resetSettings();

      expect(stored()).toEqual(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));
    });
  });

  describe('printViewSettings', () => {
    it('has default print view settings', () => {
      const settings = useSettingsStore.getState().settings;
      expect(settings.printViewSettings).toBeDefined();
      expect(settings.printViewSettings.showLabel).toBe(true);
      expect(settings.printViewSettings.showCategoryColor).toBe(true);
      expect(settings.printViewSettings.showBinList).toBe(false);
    });

    it('has default bin list sort order', () => {
      const settings = useSettingsStore.getState().settings;
      const sortOrder = settings.printViewSettings.binListSortOrder;
      expect(sortOrder).toBeDefined();
      expect(sortOrder.length).toBeGreaterThan(0);
      // Category and position should be enabled by default
      expect(sortOrder.find((s) => s.field === 'category')?.enabled).toBe(true);
      expect(sortOrder.find((s) => s.field === 'position')?.enabled).toBe(true);
    });

    it('updates print view setting', () => {
      const { updateSetting } = useSettingsStore.getState();
      const currentSettings = useSettingsStore.getState().settings.printViewSettings;

      updateSetting('printViewSettings', {
        ...currentSettings,
        showLabel: false,
      });

      expect(useSettingsStore.getState().settings.printViewSettings.showLabel).toBe(false);
    });

    it('updates sort order', () => {
      const { updateSetting } = useSettingsStore.getState();
      const currentSettings = useSettingsStore.getState().settings.printViewSettings;

      const newSortOrder = currentSettings.binListSortOrder.map((s) =>
        s.field === 'size' ? { ...s, enabled: true } : s
      );

      updateSetting('printViewSettings', {
        ...currentSettings,
        binListSortOrder: newSortOrder,
      });

      const sortOrder = useSettingsStore.getState().settings.printViewSettings.binListSortOrder;
      expect(sortOrder.find((s) => s.field === 'size')?.enabled).toBe(true);
    });
  });

  describe('DEFAULT_PRINT_VIEW_SETTINGS', () => {
    it('has all bin display options', () => {
      expect(DEFAULT_PRINT_VIEW_SETTINGS.showLabel).toBe(true);
      expect(DEFAULT_PRINT_VIEW_SETTINGS.showCategoryColor).toBe(true);
      expect(DEFAULT_PRINT_VIEW_SETTINGS.showSize).toBe(true);
      expect(DEFAULT_PRINT_VIEW_SETTINGS.showHeight).toBe(true);
      expect(DEFAULT_PRINT_VIEW_SETTINGS.showNotes).toBe(true);
      expect(DEFAULT_PRINT_VIEW_SETTINGS.showCustomProperties).toBe(true);
    });

    it('has all layout options', () => {
      expect(DEFAULT_PRINT_VIEW_SETTINGS.showGridCoordinates).toBe(true);
      expect(DEFAULT_PRINT_VIEW_SETTINGS.showLegend).toBe(false);
      expect(DEFAULT_PRINT_VIEW_SETTINGS.showBinList).toBe(false);
      expect(DEFAULT_PRINT_VIEW_SETTINGS.showDate).toBe(true);
    });

    it('has bin list sort order', () => {
      expect(DEFAULT_PRINT_VIEW_SETTINGS.binListSortOrder).toBeDefined();
      expect(DEFAULT_PRINT_VIEW_SETTINGS.binListSortOrder.length).toBe(6);
    });
  });

  describe('DEFAULT_BIN_LIST_SORT_ORDER', () => {
    it('has all sort fields', () => {
      const fields = DEFAULT_BIN_LIST_SORT_ORDER.map((s) => s.field);
      expect(fields).toContain('category');
      expect(fields).toContain('layer');
      expect(fields).toContain('position');
      expect(fields).toContain('size');
      expect(fields).toContain('height');
      expect(fields).toContain('label');
    });

    it('has category and position enabled by default', () => {
      expect(DEFAULT_BIN_LIST_SORT_ORDER.find((s) => s.field === 'category')?.enabled).toBe(true);
      expect(DEFAULT_BIN_LIST_SORT_ORDER.find((s) => s.field === 'position')?.enabled).toBe(true);
    });

    it('has other fields disabled by default', () => {
      expect(DEFAULT_BIN_LIST_SORT_ORDER.find((s) => s.field === 'layer')?.enabled).toBe(false);
      expect(DEFAULT_BIN_LIST_SORT_ORDER.find((s) => s.field === 'size')?.enabled).toBe(false);
      expect(DEFAULT_BIN_LIST_SORT_ORDER.find((s) => s.field === 'height')?.enabled).toBe(false);
      expect(DEFAULT_BIN_LIST_SORT_ORDER.find((s) => s.field === 'label')?.enabled).toBe(false);
    });
  });

  describe('normalizeSortOrder', () => {
    it('returns default order when stored is undefined', () => {
      const result = normalizeSortOrder(undefined);
      expect(result).toEqual(DEFAULT_BIN_LIST_SORT_ORDER);
    });

    it('returns default order when stored is not an array', () => {
      // @ts-expect-error - testing invalid input
      const result = normalizeSortOrder('not an array');
      expect(result).toEqual(DEFAULT_BIN_LIST_SORT_ORDER);
    });

    it('returns default order when stored is null', () => {
      // @ts-expect-error - testing null input
      const result = normalizeSortOrder(null);
      expect(result).toEqual(DEFAULT_BIN_LIST_SORT_ORDER);
    });

    it('preserves stored order when all fields present', () => {
      const stored: BinListSortOrder = [
        { field: 'label', enabled: true },
        { field: 'category', enabled: false },
        { field: 'position', enabled: true },
        { field: 'size', enabled: false },
        { field: 'height', enabled: true },
        { field: 'layer', enabled: false },
      ];
      const result = normalizeSortOrder(stored);
      expect(result).toEqual(stored);
    });

    it('adds missing fields at the end (disabled)', () => {
      // Old stored data missing 'size' and 'height' fields
      const stored: BinListSortOrder = [
        { field: 'category', enabled: true },
        { field: 'position', enabled: true },
        { field: 'layer', enabled: false },
        { field: 'label', enabled: false },
      ];
      const result = normalizeSortOrder(stored);

      // Original 4 fields in order
      expect(result[0]).toEqual({ field: 'category', enabled: true });
      expect(result[1]).toEqual({ field: 'position', enabled: true });
      expect(result[2]).toEqual({ field: 'layer', enabled: false });
      expect(result[3]).toEqual({ field: 'label', enabled: false });

      // Missing fields added at end, disabled
      const addedFields = result.slice(4);
      expect(addedFields.length).toBe(2);
      expect(addedFields.every((f) => !f.enabled)).toBe(true);
      expect(addedFields.map((f) => f.field).sort()).toEqual(['height', 'size']);
    });

    it('removes invalid fields', () => {
      const stored: BinListSortOrder = [
        { field: 'category', enabled: true },
        // @ts-expect-error - testing invalid field
        { field: 'invalid_field', enabled: true },
        { field: 'position', enabled: true },
      ];
      const result = normalizeSortOrder(stored);

      // Invalid field should be removed
      expect(result.find((s) => s.field === ('invalid_field' as string))).toBeUndefined();

      // Valid fields preserved
      expect(result.find((s) => s.field === 'category')?.enabled).toBe(true);
      expect(result.find((s) => s.field === 'position')?.enabled).toBe(true);
    });

    it('handles empty array', () => {
      const result = normalizeSortOrder([]);
      expect(result.length).toBe(6);
      // All fields added (disabled by default from DEFAULT_BIN_LIST_SORT_ORDER)
      expect(result.map((s) => s.field).sort()).toEqual(
        DEFAULT_BIN_LIST_SORT_ORDER.map((s) => s.field).sort()
      );
    });

    it('preserves enabled state from stored data', () => {
      const stored: BinListSortOrder = [
        { field: 'size', enabled: true }, // Originally disabled
        { field: 'category', enabled: false }, // Originally enabled
        { field: 'position', enabled: true },
        { field: 'layer', enabled: true }, // Originally disabled
        { field: 'height', enabled: false },
        { field: 'label', enabled: true }, // Originally disabled
      ];
      const result = normalizeSortOrder(stored);

      expect(result.find((s) => s.field === 'size')?.enabled).toBe(true);
      expect(result.find((s) => s.field === 'category')?.enabled).toBe(false);
      expect(result.find((s) => s.field === 'layer')?.enabled).toBe(true);
      expect(result.find((s) => s.field === 'label')?.enabled).toBe(true);
    });
  });

  describe('saveCategoriesAsDefaults', () => {
    it('saves categories as default categories', () => {
      const { saveCategoriesAsDefaults } = useSettingsStore.getState();
      const categories = [
        { id: categoryId('cat-1'), name: 'Tools', color: '#FF0000' },
        { id: categoryId('cat-2'), name: 'Parts', color: '#00FF00' },
      ];

      saveCategoriesAsDefaults(categories);

      const settings = useSettingsStore.getState().settings;
      expect(settings.defaultCategories).toEqual(categories);
    });

    it('deep copies categories to avoid reference issues', () => {
      const { saveCategoriesAsDefaults } = useSettingsStore.getState();
      const categories = [{ id: categoryId('cat-1'), name: 'Tools', color: '#FF0000' }];

      saveCategoriesAsDefaults(categories);

      const settings = useSettingsStore.getState().settings;
      expect(settings.defaultCategories).not.toBe(categories);
      expect(settings.defaultCategories![0]).not.toBe(categories[0]);
    });

    it('sets null when given empty array', () => {
      const { saveCategoriesAsDefaults, updateSetting } = useSettingsStore.getState();
      // First set some categories
      updateSetting('defaultCategories', [
        { id: categoryId('cat-1'), name: 'Tools', color: '#FF0000' },
      ]);

      // Then clear with empty array
      saveCategoriesAsDefaults([]);

      const settings = useSettingsStore.getState().settings;
      expect(settings.defaultCategories).toBeNull();
    });
  });

  // Note: Tests for loadSettings() initialization behavior are not feasible in unit tests
  // because Zustand stores initialize their state once at module load time.
  // The localStorage loading and normalization logic is tested via e2e tests instead.
});
