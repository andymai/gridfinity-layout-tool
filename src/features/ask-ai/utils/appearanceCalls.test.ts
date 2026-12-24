import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROPOSE_APPEARANCE_CHANGES } from '@/agent/contract';
import { createLayoutWithSettings } from '@/core/constants';
import { createDefaultLabsPreferences } from '@/core/labs';
import type { FeatureId } from '@/core/labs';
import {
  DEFAULT_SETTINGS,
  LABS_STORAGE_KEY,
  onSettingsWrite,
  useHalfGridModeStore,
  useLabsStore,
  useLayoutStore,
  useSettingsStore,
} from '@/core/store';
import { binId, gridUnits } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { SETTINGS_STORAGE_KEY } from '@/core/storage/storageKeys';
import { detectBrowserLocale, registerLiveLocale } from '@/i18n';
import type { Locale } from '@/i18n';
import {
  SYNCED_SETTINGS_STAMP_KEY,
  __resetSyncedSettingsForTests,
  onSyncedSettingsTouched,
  syncedSettingsModifiedAt,
} from '@/core/store/syncedSettings';
import {
  isAppearancePreviewShown,
  setAppearancePreview,
  shownAppearance,
} from '@/shared/hooks/appearancePreview';
import {
  DEFAULT_SETTINGS as SPACE_MOUSE_DEFAULTS,
  SPACEMOUSE_SETTINGS_STORAGE_KEY,
} from '@/shared/spacemouse/constants';
import { useSpaceMouseStore } from '@/shared/spacemouse/settingsStore';
import { changeOwnerOf } from '../adapter';
import {
  applyAppearanceCall,
  isAppearanceCall,
  prepareAppearanceCall,
  showAppearancePreview,
} from './appearanceCalls';

const settings = () => useSettingsStore.getState().settings;
const enabled = (id: FeatureId): boolean => useLabsStore.getState().isFeatureEnabled(id);

const call = (set: readonly { path: string; value: string | number }[], id = 'c1') =>
  prepareAppearanceCall({
    id,
    name: PROPOSE_APPEARANCE_CHANGES,
    input: { summary: 'Lighter look', set },
  });

describe('appearance calls', () => {
  beforeEach(() => {
    useSettingsStore.getState().updateSettings({
      theme: 'dark',
      accentColor: 'amber',
      uiDensity: 'default',
      previewBackground: 'theme',
    });
  });

  afterEach(() => {
    setAppearancePreview(null);
    useLabsStore.setState({ preferences: createDefaultLabsPreferences() });
    localStorage.removeItem(LABS_STORAGE_KEY);
    useSettingsStore
      .getState()
      .resetSettingKeys([
        'theme',
        'accentColor',
        'uiDensity',
        'previewBackground',
        'defaultPrintBedSize',
        'defaultPrintBedDepth',
      ]);
  });

  it('prepares a card that lists the settings that move', () => {
    const card = call([{ path: 'theme', value: 'light' }]);
    expect(isAppearanceCall(card)).toBe(true);
    expect(card.settled).toBeUndefined();
    expect(card.title).toBe('Lighter look');
    expect(card.data).toMatchObject({ changes: [{ path: 'theme', from: 'dark', to: 'light' }] });
  });

  it('sends a refusal back at once, with no card', () => {
    const card = call([{ path: 'theme', value: 'sepia' }]);
    expect(card.settled).toMatchObject({ outcome: 'refused', path: 'theme' });
  });

  it('shows the theme, the accent and the background, and keeps the density for Apply', () => {
    const card = call([
      { path: 'theme', value: 'light' },
      { path: 'accentColor', value: 'sky' },
      { path: 'uiDensity', value: 'compact' },
      { path: 'previewBackground', value: '#34363b' },
    ]);
    showAppearancePreview(card);
    expect(shownAppearance('theme')).toBe('light');
    expect(shownAppearance('accentColor')).toBe('sky');
    expect(shownAppearance('previewBackground')).toBe('#34363b');
    expect(settings()).toMatchObject({ theme: 'dark', uiDensity: 'default' });
  });

  it('shows no preview for a card that moves only a setting that is not previewable', () => {
    const card = call([{ path: 'uiDensity', value: 'compact' }]);
    showAppearancePreview(card);
    expect(isAppearancePreviewShown()).toBe(false);
    expect(settings().uiDensity).toBe('default');
  });

  it('applies a previewed and a non-previewable setting, and Undo takes both back', () => {
    const card = call([
      { path: 'theme', value: 'light' },
      { path: 'uiDensity', value: 'compact' },
    ]);
    showAppearancePreview(card);
    expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied' });
    expect(settings()).toMatchObject({ theme: 'light', uiDensity: 'compact' });

    changeOwnerOf('appearance')?.undo('c1');
    expect(settings()).toMatchObject({ theme: 'dark', uiDensity: 'default' });
  });

  it('applies on the settings as they are at Apply, and the card Undo reverts it', () => {
    const card = call([{ path: 'previewBackground', value: '#ffffff' }]);
    useSettingsStore.getState().updateSetting('theme', 'light');

    expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied' });
    expect(settings()).toMatchObject({ theme: 'light', previewBackground: '#ffffff' });

    const owner = changeOwnerOf('appearance');
    expect(owner?.canUndo('c1')).toBe(true);
    owner?.undo('c1');
    expect(settings()).toMatchObject({ theme: 'light', previewBackground: 'theme' });
    expect(owner?.canUndo('c1')).toBe(false);
  });

  it('says when the browser refuses to save an applied set, which still shows', () => {
    const card = call([{ path: 'theme', value: 'light' }], 'c4');
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    try {
      expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied', unsaved: true });
    } finally {
      setItem.mockRestore();
    }
    expect(settings().theme).toBe('light');
    expect(changeOwnerOf('appearance')?.canUndo('c4')).toBe(true);
  });

  it('offers no Undo once a later edit changed the settings', () => {
    applyAppearanceCall(call([{ path: 'theme', value: 'light' }], 'c2'));
    useSettingsStore.getState().updateSetting('accentColor', 'rose');

    const owner = changeOwnerOf('appearance');
    expect(owner?.canUndo('c2')).toBe(false);
    owner?.undo('c2');
    expect(settings()).toMatchObject({ theme: 'light', accentColor: 'rose' });
  });

  it('applies a Labs switch to the Labs store, and the card Undo turns it back', () => {
    const card = prepareAppearanceCall({
      id: 'labs1',
      name: PROPOSE_APPEARANCE_CHANGES,
      input: {
        summary: 'Turn on Places',
        set: [
          { path: 'labs.places', value: true },
          { path: 'theme', value: 'light' },
        ],
      },
    });
    expect(card.settled).toBeUndefined();
    showAppearancePreview(card);
    expect(enabled('places')).toBe(false);

    expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied' });
    expect(enabled('places')).toBe(true);
    expect(settings().theme).toBe('light');

    const owner = changeOwnerOf('appearance');
    expect(owner?.canUndo('labs1')).toBe(true);
    owner?.undo('labs1');
    expect(enabled('places')).toBe(false);
    expect(settings().theme).toBe('dark');
    expect(owner?.canUndo('labs1')).toBe(false);
  });

  it('offers no Undo once the reader toggled the Labs switch by hand', () => {
    const card = prepareAppearanceCall({
      id: 'labs2',
      name: PROPOSE_APPEARANCE_CHANGES,
      input: { summary: 'Turn on the tray', set: [{ path: 'labs.sliding_tray', value: true }] },
    });
    const listener = vi.fn();
    const owner = changeOwnerOf('appearance');
    const stop = owner?.subscribe(listener);
    applyAppearanceCall(card);
    useLabsStore.getState().toggleFeature('sliding_tray');
    stop?.();

    expect(listener).toHaveBeenCalled();
    expect(owner?.canUndo('labs2')).toBe(false);
    owner?.undo('labs2');
    expect(enabled('sliding_tray')).toBe(false);
  });

  describe('half-grid mode', () => {
    const halfGrid = (): boolean => useHalfGridModeStore.getState().halfGridMode;
    const halfCall = (id: string, value: boolean) =>
      prepareAppearanceCall({
        id,
        name: PROPOSE_APPEARANCE_CHANGES,
        input: { summary: 'Half units', set: [{ path: 'halfGridMode', value }] },
      });
    const withBins = (...widths: number[]): void => {
      useLayoutStore.setState({
        layout: createTestLayout({
          bins: widths.map((width, i) =>
            createTestBin({ id: binId(`b${i}`), x: gridUnits(i * 2), width: gridUnits(width) })
          ),
        }),
      });
    };
    const keptLayout = useLayoutStore.getState().layout;

    afterEach(() => {
      useHalfGridModeStore.getState().setHalfGridMode(false);
      useLayoutStore.setState({ layout: keptLayout });
    });

    it('turns half-grid mode on as the sidebar switch does, and the card Undo turns it off', () => {
      withBins(1);
      const card = halfCall('hg1', true);
      expect(card.settled).toBeUndefined();
      expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied' });
      expect(halfGrid()).toBe(true);
      expect(localStorage.getItem('gridfinity-half-bin-mode')).toBe('true');

      const owner = changeOwnerOf('appearance');
      expect(owner?.canUndo('hg1')).toBe(true);
      owner?.undo('hg1');
      expect(halfGrid()).toBe(false);
      expect(owner?.canUndo('hg1')).toBe(false);
    });

    it('keeps it on while a bin on the grid has a half-unit size, at the card and at Apply', () => {
      useHalfGridModeStore.getState().setHalfGridMode(true);
      withBins(1.5, 1);
      expect(halfCall('hg2', false).settled).toMatchObject({
        outcome: 'refused',
        path: 'halfGridMode',
        reason: expect.stringContaining('1 bin '),
      });

      withBins(1, 1);
      const card = halfCall('hg3', false);
      expect(card.settled).toBeUndefined();
      withBins(1.5, 2.5);
      expect(applyAppearanceCall(card)).toMatchObject({ outcome: 'refused', path: 'halfGridMode' });
      expect(halfGrid()).toBe(true);
    });

    it('reports a half-grid change that the browser refuses to keep as unsaved', () => {
      withBins(1);
      const card = halfCall('hg5', true);
      const save = localStorage.setItem.bind(localStorage);
      const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
        if (key === 'gridfinity-half-bin-mode') {
          throw new DOMException('Full', 'QuotaExceededError');
        }
        save(key, value);
      });
      try {
        expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied', unsaved: true });
      } finally {
        setItem.mockRestore();
      }
      expect(halfGrid()).toBe(true);
    });

    it('offers no Undo of a turn-on once a bin takes a half-unit size', () => {
      withBins(1);
      const card = halfCall('hg4', true);
      const listener = vi.fn();
      const owner = changeOwnerOf('appearance');
      const stop = owner?.subscribe(listener);
      applyAppearanceCall(card);
      listener.mockClear();
      withBins(1.5);
      stop?.();

      expect(listener).toHaveBeenCalled();
      expect(owner?.canUndo('hg4')).toBe(false);
      owner?.undo('hg4');
      expect(halfGrid()).toBe(true);
    });
  });

  it('sends the 3D engine switch back refused, with no card', () => {
    const card = prepareAppearanceCall({
      id: 'labs3',
      name: PROPOSE_APPEARANCE_CHANGES,
      input: { summary: 'New engine', set: [{ path: 'labs.brepkit_kernel', value: true }] },
    });
    expect(card.settled).toMatchObject({ outcome: 'refused', path: 'labs.brepkit_kernel' });
    expect(enabled('brepkit_kernel')).toBe(false);
  });

  describe('the language', () => {
    let shown: Locale = 'en';
    let unregister: () => void = () => {};

    beforeEach(() => {
      shown = 'en';
      // As main.tsx wires LocaleProvider: setLocale shows the locale and stores it.
      unregister = registerLiveLocale((locale) => {
        shown = locale;
        useSettingsStore.getState().updateSetting('locale', locale);
      });
    });

    afterEach(() => {
      unregister();
      useSettingsStore.getState().resetSettingKeys(['locale']);
    });

    it('switches the shown language at Apply, and the card Undo switches it back', () => {
      useSettingsStore.getState().updateSetting('locale', 'fr');
      shown = 'fr';
      const card = call([{ path: 'locale', value: 'de' }], 'l1');
      expect(shown).toBe('fr');

      expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied' });
      expect(shown).toBe('de');
      expect(settings().locale).toBe('de');

      const owner = changeOwnerOf('appearance');
      expect(owner?.canUndo('l1')).toBe(true);
      owner?.undo('l1');
      expect(shown).toBe('fr');
      expect(settings().locale).toBe('fr');
    });

    it('keeps auto in the store when it applies or undoes to auto', () => {
      useSettingsStore.getState().updateSetting('locale', 'auto');
      const card = call([{ path: 'locale', value: 'ja' }], 'l2');

      applyAppearanceCall(card);
      expect(shown).toBe('ja');

      const owner = changeOwnerOf('appearance');
      owner?.undo('l2');
      expect(shown).toBe(detectBrowserLocale());
      expect(settings().locale).toBe('auto');
    });

    it('stores auto after the switch, so setLocale does not replace it', () => {
      useSettingsStore.getState().updateSetting('locale', 'ja');
      shown = 'ja';

      expect(applyAppearanceCall(call([{ path: 'locale', value: 'auto' }], 'l3'))).toEqual({
        outcome: 'applied',
      });
      expect(shown).toBe(detectBrowserLocale());
      expect(settings().locale).toBe('auto');
      expect(changeOwnerOf('appearance')?.canUndo('l3')).toBe(true);
    });

    it('says when the browser refuses to save a language-only change', () => {
      const card = call([{ path: 'locale', value: 'de' }], 'l4');
      const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new DOMException('Full', 'QuotaExceededError');
      });
      try {
        expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied', unsaved: true });
      } finally {
        setItem.mockRestore();
      }
      expect(shown).toBe('de');
      expect(settings().locale).toBe('de');
    });
  });

  describe('on the print settings', () => {
    afterEach(() => {
      useSettingsStore.getState().resetSettingKeys(['printSettings', 'splitMode']);
    });

    it('applies a price with its currency through the store, as a synced hand edit', () => {
      useSettingsStore.getState().resetSettingKeys(['printSettings', 'splitMode']);
      const touched = vi.fn();
      const stopTouch = onSyncedSettingsTouched(touched);
      const written = vi.fn();
      const stopWrite = onSettingsWrite(written);
      const card = call(
        [
          { path: 'printSettings.currency', value: 'GBP' },
          { path: 'printSettings.filamentCostPerKg', value: 22 },
          { path: 'splitMode', value: 'gridLines' },
        ],
        'p1'
      );
      try {
        expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied' });
      } finally {
        stopTouch();
        stopWrite();
      }
      expect(settings().printSettings).toEqual({
        ...DEFAULT_SETTINGS.printSettings,
        currency: 'GBP',
        filamentCostPerKg: 22,
      });
      expect(settings().splitMode).toBe('gridLines');
      expect(written).toHaveBeenCalledWith(['printSettings', 'splitMode']);
      expect(touched).toHaveBeenCalledTimes(1);

      changeOwnerOf('appearance')?.undo('p1');
      expect(settings().printSettings).toEqual(DEFAULT_SETTINGS.printSettings);
      expect(settings().splitMode).toBe('equal');
    });

    it('applies a currency alone with the typical price in it', () => {
      useSettingsStore.getState().updateSetting('printSettings', {
        ...DEFAULT_SETTINGS.printSettings,
        currency: 'EUR',
        filamentCostPerKg: 25,
        infillPercent: 20,
      });
      const card = call([{ path: 'printSettings.currency', value: 'JPY' }], 'p2');
      expect(card.data).toMatchObject({
        changes: [
          { path: 'printSettings.currency', from: 'EUR', to: 'JPY' },
          { path: 'printSettings.filamentCostPerKg', from: 25, to: null },
        ],
      });
      applyAppearanceCall(card);
      expect(settings().printSettings).toMatchObject({
        currency: 'JPY',
        filamentCostPerKg: null,
        infillPercent: 20,
      });
    });

    it('keeps a print setting that another tab saved since the card', () => {
      syncedSettingsModifiedAt();
      const card = call([{ path: 'printSettings.infillPercent', value: 40 }], 'p3');
      const otherTab = {
        ...DEFAULT_SETTINGS,
        printSettings: { ...DEFAULT_SETTINGS.printSettings, nozzleSizeMm: 0.6 },
      };
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(otherTab));
      localStorage.setItem(SYNCED_SETTINGS_STAMP_KEY, String(Date.now() + 1000));
      try {
        expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied' });
        expect(settings().printSettings).toMatchObject({ infillPercent: 40, nozzleSizeMm: 0.6 });
        changeOwnerOf('appearance')?.undo('p3');
        expect(settings().printSettings).toMatchObject({
          infillPercent: DEFAULT_SETTINGS.printSettings.infillPercent,
          nozzleSizeMm: 0.6,
        });
      } finally {
        localStorage.removeItem(SYNCED_SETTINGS_STAMP_KEY);
        __resetSyncedSettingsForTests();
      }
    });
  });

  it('applies a 300 x 300 mm default print bed, which the next new layout takes', () => {
    useSettingsStore
      .getState()
      .updateSettings({ defaultPrintBedSize: 256, defaultPrintBedDepth: 220 });
    const card = prepareAppearanceCall({
      id: 'c5',
      name: PROPOSE_APPEARANCE_CHANGES,
      input: {
        summary: 'A 300 mm square bed for new layouts',
        set: [
          { path: 'defaultPrintBedSize', value: 300 },
          { path: 'defaultPrintBedDepth', value: null },
        ],
      },
    });
    const openLayout = createLayoutWithSettings(settings());

    expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied' });
    expect(settings().defaultPrintBedSize).toBe(300);
    expect(settings().defaultPrintBedDepth).toBeUndefined();
    const next = createLayoutWithSettings(settings());
    expect(next.printBedSize).toBe(300);
    expect(next.printBedDepth).toBeUndefined();
    expect(openLayout).toMatchObject({ printBedSize: 256, printBedDepth: 220 });

    changeOwnerOf('appearance')?.undo('c5');
    expect(settings()).toMatchObject({ defaultPrintBedSize: 256, defaultPrintBedDepth: 220 });
  });

  it('refuses at Apply when the settings already hold the values', () => {
    const card = call([{ path: 'theme', value: 'light' }], 'c3');
    useSettingsStore.getState().updateSetting('theme', 'light');
    expect(applyAppearanceCall(card)).toMatchObject({ outcome: 'refused', path: null });
    expect(changeOwnerOf('appearance')?.canUndo('c3')).toBe(false);
  });
});

describe('SpaceMouse settings calls', () => {
  const mouse = () => useSpaceMouseStore.getState();
  const resetMouse = () => {
    useSpaceMouseStore.setState({ enabled: true, settings: SPACE_MOUSE_DEFAULTS });
    localStorage.removeItem(SPACEMOUSE_SETTINGS_STORAGE_KEY);
  };
  const mouseCall = (set: readonly { path: string; value: unknown }[], id: string) =>
    prepareAppearanceCall({
      id,
      name: PROPOSE_APPEARANCE_CHANGES,
      input: { summary: 'Calmer SpaceMouse', set },
    });

  beforeEach(resetMouse);

  afterEach(() => {
    setAppearancePreview(null);
    resetMouse();
    useSettingsStore.getState().resetSettingKeys(['measureUnit']);
  });

  it('lists a lower sensitivity on the card and shows no preview of it', () => {
    const card = mouseCall([{ path: 'spaceMouse.sensitivity', value: 0.4 }], 'm1');
    expect(card.settled).toBeUndefined();
    expect(card.data).toMatchObject({
      changes: [{ path: 'spaceMouse.sensitivity', from: 1, to: 0.4 }],
    });
    showAppearancePreview(card);
    expect(isAppearancePreviewShown()).toBe(false);
    expect(mouse().settings.sensitivity).toBe(1);
  });

  it('writes the SpaceMouse store at Apply, and the card Undo restores the old sensitivity', () => {
    const card = mouseCall([{ path: 'spaceMouse.sensitivity', value: 0.4 }], 'm2');
    expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied' });
    expect(mouse().settings.sensitivity).toBe(0.4);
    const stored = JSON.parse(localStorage.getItem(SPACEMOUSE_SETTINGS_STORAGE_KEY) ?? '{}') as {
      state?: { settings?: { sensitivity?: number } };
    };
    expect(stored.state?.settings?.sensitivity).toBe(0.4);

    const owner = changeOwnerOf('appearance');
    expect(owner?.canUndo('m2')).toBe(true);
    owner?.undo('m2');
    expect(mouse().settings).toEqual(SPACE_MOUSE_DEFAULTS);
    expect(owner?.canUndo('m2')).toBe(false);
  });

  it('undoes the SpaceMouse and the app settings of one Apply in one step', () => {
    const card = mouseCall(
      [
        { path: 'spaceMouse.enabled', value: false },
        { path: 'spaceMouse.translateSpeed', value: 2.5 },
        { path: 'spaceMouse.invert.orbitV', value: true },
        { path: 'measureUnit', value: 'in' },
      ],
      'm3'
    );
    expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied' });
    expect(mouse().enabled).toBe(false);
    expect(mouse().settings).toMatchObject({ translateSpeed: 2.5, invert: { orbitV: true } });
    expect(useSettingsStore.getState().settings.measureUnit).toBe('in');

    changeOwnerOf('appearance')?.undo('m3');
    expect(mouse().enabled).toBe(true);
    expect(mouse().settings).toEqual(SPACE_MOUSE_DEFAULTS);
    expect(useSettingsStore.getState().settings.measureUnit).toBe('mm');
  });

  it('tells the card when a hand edit in the SpaceMouse store ends its Undo', () => {
    applyAppearanceCall(mouseCall([{ path: 'spaceMouse.sensitivity', value: 2 }], 'm4'));
    const owner = changeOwnerOf('appearance');
    const listener = vi.fn();
    const stop = owner?.subscribe(listener);
    mouse().setRotateSpeed(0.5);
    stop?.();

    expect(listener).toHaveBeenCalled();
    expect(owner?.canUndo('m4')).toBe(false);
    owner?.undo('m4');
    expect(mouse().settings).toMatchObject({ sensitivity: 2, rotateSpeed: 0.5 });
  });

  it('finishes Apply with Undo when the browser refuses to save the SpaceMouse values', () => {
    const card = mouseCall(
      [
        { path: 'spaceMouse.sensitivity', value: 0.4 },
        { path: 'measureUnit', value: 'in' },
      ],
      'm5'
    );
    const save = localStorage.setItem.bind(localStorage);
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === SPACEMOUSE_SETTINGS_STORAGE_KEY) {
        throw new DOMException('Full', 'QuotaExceededError');
      }
      save(key, value);
    });
    try {
      expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied', unsaved: true });
    } finally {
      setItem.mockRestore();
    }
    expect(mouse().settings.sensitivity).toBe(0.4);
    expect(useSettingsStore.getState().settings.measureUnit).toBe('in');

    const owner = changeOwnerOf('appearance');
    expect(owner?.canUndo('m5')).toBe(true);
    owner?.undo('m5');
    expect(mouse().settings).toEqual(SPACE_MOUSE_DEFAULTS);
    expect(useSettingsStore.getState().settings.measureUnit).toBe('mm');
  });
});
