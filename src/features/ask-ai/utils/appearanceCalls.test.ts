import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROPOSE_APPEARANCE_CHANGES } from '@/agent/contract';
import { createLayoutWithSettings } from '@/core/constants';
import { createDefaultLabsPreferences } from '@/core/labs';
import type { FeatureId } from '@/core/labs';
import { LABS_STORAGE_KEY, useLabsStore, useSettingsStore } from '@/core/store';
import { DEFAULT_STL_SEARCH_SITES } from '@/core/store/settings.types';
import {
  isAppearancePreviewShown,
  setAppearancePreview,
  shownAppearance,
} from '@/shared/hooks/appearancePreview';
import { changeOwnerOf } from '../adapter';
import {
  applyAppearanceCall,
  isAppearanceCall,
  prepareAppearanceCall,
  showAppearancePreview,
} from './appearanceCalls';

const settings = () => useSettingsStore.getState().settings;
const enabled = (id: FeatureId): boolean => useLabsStore.getState().isFeatureEnabled(id);

const call = (set: readonly { path: string; value: string }[], id = 'c1') =>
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

  it('sends the 3D engine switch back refused, with no card', () => {
    const card = prepareAppearanceCall({
      id: 'labs3',
      name: PROPOSE_APPEARANCE_CHANGES,
      input: { summary: 'New engine', set: [{ path: 'labs.brepkit_kernel', value: true }] },
    });
    expect(card.settled).toMatchObject({ outcome: 'refused', path: 'labs.brepkit_kernel' });
    expect(enabled('brepkit_kernel')).toBe(false);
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

describe('STL search site calls', () => {
  const enabledById = (): Record<string, boolean> =>
    Object.fromEntries(settings().stlSearchSites.map((site) => [site.id, site.enabled]));

  beforeEach(() => {
    // Another order than the defaults, so a write by index would hit the wrong site.
    useSettingsStore
      .getState()
      .updateSetting('stlSearchSites', [...DEFAULT_STL_SEARCH_SITES].reverse());
  });

  afterEach(() => {
    useSettingsStore.getState().resetSettingKeys(['stlSearchSites']);
  });

  it('turns Thangs on by its id at Apply, and the card Undo turns it off again', () => {
    const card = prepareAppearanceCall({
      id: 's1',
      name: PROPOSE_APPEARANCE_CHANGES,
      input: {
        summary: 'Search Thangs too',
        set: [{ path: 'stlSearchSites.thangs.enabled', value: true }],
      },
    });
    expect(card.data).toMatchObject({
      changes: [{ path: 'stlSearchSites.thangs.enabled', from: false, to: true }],
    });

    expect(applyAppearanceCall(card)).toEqual({ outcome: 'applied' });
    expect(enabledById()).toEqual({ thangs: true, makerworld: true, printables: true });
    expect(settings().stlSearchSites.map((site) => site.id)).toEqual([
      'thangs',
      'makerworld',
      'printables',
    ]);

    changeOwnerOf('appearance')?.undo('s1');
    expect(enabledById()).toEqual({ thangs: false, makerworld: true, printables: true });
  });
});
