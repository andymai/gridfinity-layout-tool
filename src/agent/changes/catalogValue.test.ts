import { describe, expect, it } from 'vitest';
import type { SettingsCatalogEntry } from '@/agent/contract';
import { spaceMouseCatalogValues } from '@/shared/spacemouse/catalogSettings';
import { DEFAULT_SETTINGS as SPACE_MOUSE_DEFAULTS } from '@/shared/spacemouse/constants';
import { catalogValue, prepareAppearanceChanges } from './appearanceChanges';
import type { AppearanceSettings } from './appearanceChanges';

const base = { path: 'x', tab: 'general', label: 'x', previewable: false } as const;
const level: SettingsCatalogEntry = { ...base, kind: 'number', min: 10, max: 100, step: 5 };
const flag: SettingsCatalogEntry = { ...base, kind: 'boolean' };
const folder: SettingsCatalogEntry = {
  ...base,
  kind: 'string',
  nullable: true,
  values: ['inbox'],
  format: null,
  takes: 'inbox',
};

describe('catalogValue', () => {
  it.each([10, 55, 100])('takes the number %j inside the bounds and on the step', (value) => {
    expect(catalogValue(level, value)).toBe(value);
  });

  it.each([5, 105, 12, Number.NaN, '50', true, null])(
    'refuses %j for a number, without clamping',
    (value) => {
      expect(catalogValue(level, value)).toBeUndefined();
    }
  );

  it('takes null only where the number can be unset', () => {
    const depth: SettingsCatalogEntry = {
      ...base,
      kind: 'number',
      min: 10,
      max: 100,
      step: 5,
      unset: { label: 'x', means: 'none' },
    };
    expect(catalogValue(depth, null)).toBeNull();
    expect(catalogValue(depth, 105)).toBeUndefined();
  });

  it('takes a boolean and refuses its words', () => {
    expect(catalogValue(flag, false)).toBe(false);
    expect(catalogValue(flag, 'true')).toBeUndefined();
    expect(catalogValue(flag, 1)).toBeUndefined();
  });

  it('takes null only where the string is nullable', () => {
    expect(catalogValue(folder, null)).toBeNull();
    expect(catalogValue(folder, ' inbox ')).toBe('inbox');
    expect(catalogValue(folder, 'outbox')).toBeUndefined();
    expect(catalogValue({ ...folder, nullable: false }, null)).toBeUndefined();
  });

  it('takes null for a number only where the number is nullable', () => {
    expect(catalogValue({ ...level, nullable: true }, null)).toBeNull();
    expect(catalogValue({ ...level, nullable: true }, 12)).toBeUndefined();
    expect(catalogValue(level, null)).toBeUndefined();
  });

  it('takes a currency code that the browser knows, in capitals', () => {
    const currency: SettingsCatalogEntry = { ...folder, values: [], format: 'currency' };
    expect(catalogValue(currency, 'GBP')).toBe('GBP');
    expect(catalogValue(currency, ' gbp ')).toBe('GBP');
    expect(catalogValue(currency, 'XXY')).toBeUndefined();
    expect(catalogValue(currency, 'pounds')).toBeUndefined();
  });
});

describe('prepareAppearanceChanges with values of the wrong kind', () => {
  const saved: AppearanceSettings = {
    locale: 'auto',
    theme: 'dark',
    accentColor: 'amber',
    uiDensity: 'default',
    previewBackground: 'theme',
    startIn: 'last',
    measureUnit: 'mm',
    showUpdateSummaries: true,
    reduceMotion: false,
    highContrast: false,
    distinguishCategoriesByPattern: false,
    defaultDrawerWidth: 10,
    defaultDrawerDepth: 8,
    defaultDrawerHeight: 12,
    defaultLayerHeight: 3,
    defaultGridUnitMm: 42,
    defaultPrintBedSize: 256,
    defaultPrintBedDepth: undefined,
    'printSettings.currency': null,
    'printSettings.filamentCostPerKg': null,
    'printSettings.layerHeightMm': 0.2,
    'printSettings.infillPercent': 15,
    'printSettings.nozzleSizeMm': 0.4,
    'printSettings.maxPrintHeightMm': 250,
    splitMode: 'equal',
    'stlSearchSites.printables.enabled': true,
    'stlSearchSites.makerworld.enabled': true,
    'stlSearchSites.thangs.enabled': false,
    'labs.show_generation_perf': false,
    'labs.sliding_tray': false,
    'labs.places': false,
    ...spaceMouseCatalogValues({ enabled: false, settings: SPACE_MOUSE_DEFAULTS }),
  };

  it.each([
    ['theme', 1],
    ['accentColor', true],
    ['uiDensity', null],
    ['previewBackground', null],
    ['previewBackground', 0x3d5a80],
    ['measureUnit', 25.4],
    ['highContrast', 'true'],
    ['highContrast', null],
    ['spaceMouse.sensitivity', '2'],
    ['spaceMouse.enabled', 'on'],
    ['locale', null],
    ['locale', false],
    ['printSettings.currency', 826],
    ['printSettings.filamentCostPerKg', '22'],
    ['printSettings.layerHeightMm', null],
    ['splitMode', true],
  ])('refuses %s = %j and names the values it takes', (path, value) => {
    const prepared = prepareAppearanceChanges(saved, {
      summary: 'Change it',
      set: [{ path, value }],
    });
    expect(prepared).toMatchObject({ kind: 'refused', data: { outcome: 'refused', path } });
  });

  it('still takes the dark theme', () => {
    const prepared = prepareAppearanceChanges(
      { ...saved, theme: 'light' },
      { summary: 'Dark', set: [{ path: 'theme', value: 'dark' }] }
    );
    expect(prepared).toEqual({
      kind: 'preview',
      next: saved,
      changes: [{ path: 'theme', from: 'light', to: 'dark' }],
    });
  });
});
