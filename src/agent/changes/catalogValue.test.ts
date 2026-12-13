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
});

describe('prepareAppearanceChanges with values of the wrong kind', () => {
  const saved: AppearanceSettings = {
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
    'stlSearchSites.printables.enabled': true,
    'stlSearchSites.makerworld.enabled': true,
    'stlSearchSites.thangs.enabled': false,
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
