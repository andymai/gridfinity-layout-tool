import { describe, expect, it } from 'vitest';
import { isPreviewable } from '@/agent/contract';
import { prepareAppearanceChanges } from './appearanceChanges';
import type { AppearanceSettings } from './appearanceChanges';
import { spaceMouseCatalogValues } from '@/shared/spacemouse/catalogSettings';
import { DEFAULT_SETTINGS as SPACE_MOUSE_DEFAULTS } from '@/shared/spacemouse/constants';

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
  'labs.show_generation_perf': false,
  'labs.sliding_tray': false,
  'labs.places': false,
  halfGridMode: false,
  ...spaceMouseCatalogValues({ enabled: false, settings: SPACE_MOUSE_DEFAULTS }),
};

const input = (set: readonly { path: string; value: string | number | boolean | null }[]) => ({
  summary: 'Change it',
  set,
});

// A reader in Germany, whose region reads costs in euros.
const GERMAN = { languages: ['de-DE'] };

describe('prepareAppearanceChanges on half-grid mode', () => {
  it('turns half-grid mode on and off, as the switch in the layout sidebar does', () => {
    expect(prepareAppearanceChanges(saved, input([{ path: 'halfGridMode', value: true }]))).toEqual(
      {
        kind: 'preview',
        next: { ...saved, halfGridMode: true },
        changes: [{ path: 'halfGridMode', from: false, to: true }],
      }
    );
    const on = { ...saved, halfGridMode: true };
    expect(
      prepareAppearanceChanges(on, input([{ path: 'halfGridMode', value: false }]), {
        halfUnitBins: 0,
      })
    ).toMatchObject({
      kind: 'preview',
      changes: [{ path: 'halfGridMode', from: true, to: false }],
    });
  });

  it('keeps half-grid mode on while bins on the grid have a half-unit size or place', () => {
    const on = { ...saved, halfGridMode: true };
    const prepared = prepareAppearanceChanges(
      on,
      input([
        { path: 'theme', value: 'light' },
        { path: 'halfGridMode', value: false },
      ]),
      { halfUnitBins: 3 }
    );
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'halfGridMode' } });
    expect(prepared.kind === 'refused' && prepared.data.outcome === 'refused').toBe(true);
    if (prepared.kind !== 'refused' || prepared.data.outcome !== 'refused') return;
    expect(prepared.data.reason).toContain('3 bins');
    expect(prepared.data.reason).toContain('propose_changes');
    expect(
      prepareAppearanceChanges(on, input([{ path: 'halfGridMode', value: false }]), {
        halfUnitBins: 1,
      })
    ).toMatchObject({ kind: 'refused', data: { reason: expect.stringContaining('1 bin ') } });
  });
});

describe('prepareAppearanceChanges on the print settings', () => {
  it('takes a price with its currency, as both rows of the card', () => {
    const prepared = prepareAppearanceChanges(
      saved,
      input([
        { path: 'printSettings.currency', value: 'GBP' },
        { path: 'printSettings.filamentCostPerKg', value: 22 },
      ]),
      GERMAN
    );
    expect(prepared).toMatchObject({
      kind: 'preview',
      changes: [
        { path: 'printSettings.currency', from: null, to: 'GBP' },
        { path: 'printSettings.filamentCostPerKg', from: null, to: 22 },
      ],
    });
  });

  it('gives a price alone the currency that the estimates show', () => {
    const prepared = prepareAppearanceChanges(
      saved,
      input([{ path: 'printSettings.filamentCostPerKg', value: 30 }]),
      GERMAN
    );
    expect(prepared).toMatchObject({
      kind: 'preview',
      changes: [
        { path: 'printSettings.filamentCostPerKg', from: null, to: 30 },
        { path: 'printSettings.currency', from: null, to: 'EUR' },
      ],
    });
  });

  it('sets a typed price to the typical one when the currency changes alone', () => {
    const prepared = prepareAppearanceChanges(
      { ...saved, 'printSettings.currency': 'EUR', 'printSettings.filamentCostPerKg': 25 },
      input([{ path: 'printSettings.currency', value: 'JPY' }]),
      GERMAN
    );
    expect(prepared).toMatchObject({
      kind: 'preview',
      changes: [
        { path: 'printSettings.currency', from: 'EUR', to: 'JPY' },
        { path: 'printSettings.filamentCostPerKg', from: 25, to: null },
      ],
    });
  });

  it('keeps a typed price when the currency named is the one it is in', () => {
    const prepared = prepareAppearanceChanges(
      { ...saved, 'printSettings.filamentCostPerKg': 25 },
      input([{ path: 'printSettings.currency', value: 'EUR' }]),
      GERMAN
    );
    expect(prepared).toMatchObject({
      kind: 'preview',
      changes: [{ path: 'printSettings.currency', from: null, to: 'EUR' }],
    });
  });

  it('refuses a price with the currency of the region, which would read it elsewhere in another', () => {
    const prepared = prepareAppearanceChanges(
      saved,
      input([
        { path: 'printSettings.currency', value: null },
        { path: 'printSettings.filamentCostPerKg', value: 22 },
      ]),
      GERMAN
    );
    expect(prepared).toMatchObject({
      kind: 'refused',
      data: { path: 'printSettings.filamentCostPerKg' },
    });
  });

  it.each([
    ['printSettings.layerHeightMm', 0.12],
    ['printSettings.layerHeightMm', 0.32],
    ['printSettings.infillPercent', 100],
    ['printSettings.nozzleSizeMm', 0.6],
    ['printSettings.maxPrintHeightMm', 256],
    ['printSettings.maxPrintHeightMm', 180],
    ['printSettings.filamentCostPerKg', 100_000_000],
    ['printSettings.filamentCostPerKg', 0],
  ])('takes %s = %j on the step, inside the bounds', (path, value) => {
    const prepared = prepareAppearanceChanges(saved, input([{ path, value }]), GERMAN);
    expect(prepared.kind === 'preview' && prepared.next[path as keyof AppearanceSettings]).toBe(
      value
    );
  });

  it.each([
    ['printSettings.layerHeightMm', 0.04, 'from 0.08 to 0.32'],
    ['printSettings.layerHeightMm', 0.1, 'in steps of 0.04'],
    ['printSettings.infillPercent', 101, 'from 5 to 100'],
    ['printSettings.infillPercent', 12, 'in steps of 5'],
    ['printSettings.nozzleSizeMm', 0.5, 'in steps of 0.2'],
    ['printSettings.nozzleSizeMm', 1.2, 'from 0.2 to 1'],
    ['printSettings.maxPrintHeightMm', 30, 'from 40 to 1000'],
    ['printSettings.maxPrintHeightMm', 180.5, 'in steps of 1'],
    ['printSettings.filamentCostPerKg', -1, 'from 0 to 100000000'],
    ['printSettings.filamentCostPerKg', 22.5, 'in steps of 1'],
    ['printSettings.currency', 'pounds', 'ISO 4217'],
    ['splitMode', 'diagonal', 'equal, gridLines'],
  ])('refuses %s = %j and names the values it takes', (path, value, takes) => {
    const prepared = prepareAppearanceChanges(saved, input([{ path, value }]), GERMAN);
    expect(prepared).toMatchObject({ kind: 'refused', data: { path } });
    if (prepared.kind === 'refused' && prepared.data.outcome === 'refused') {
      expect(prepared.data.reason).toContain(takes);
    }
  });

  it('takes the split mode', () => {
    const prepared = prepareAppearanceChanges(
      saved,
      input([{ path: 'splitMode', value: 'gridLines' }])
    );
    expect(prepared).toMatchObject({
      kind: 'preview',
      changes: [{ path: 'splitMode', from: 'equal', to: 'gridLines' }],
    });
  });
});

describe('prepareAppearanceChanges', () => {
  it('lists each setting that moves, with its old and new value', () => {
    const prepared = prepareAppearanceChanges(
      saved,
      input([
        { path: 'theme', value: 'light' },
        { path: 'previewBackground', value: '#3D5A80' },
        { path: 'uiDensity', value: 'default' },
      ])
    );
    expect(prepared).toEqual({
      kind: 'preview',
      next: { ...saved, theme: 'light', previewBackground: '#3d5a80' },
      changes: [
        { path: 'theme', from: 'dark', to: 'light' },
        { path: 'previewBackground', from: 'theme', to: '#3d5a80' },
      ],
    });
  });

  it.each([
    ['3d5a80', '#3d5a80'],
    ['#abc', '#aabbcc'],
    [' #FFFFFF ', '#ffffff'],
  ])('stores the background %j as %j', (value, stored) => {
    const prepared = prepareAppearanceChanges(saved, input([{ path: 'previewBackground', value }]));
    expect(prepared.kind === 'preview' && prepared.next.previewBackground).toBe(stored);
  });

  it('sets the background back to the theme', () => {
    const prepared = prepareAppearanceChanges(
      { ...saved, previewBackground: '#ffffff' },
      input([{ path: 'previewBackground', value: 'theme' }])
    );
    expect(prepared.kind === 'preview' && prepared.next.previewBackground).toBe('theme');
  });

  it.each([
    ['theme', 'sepia', 'dark, light, system'],
    ['accentColor', 'teal', 'amber, rose, fuchsia, emerald, sky, violet'],
    ['uiDensity', 'tiny', 'compact, default, comfortable'],
    ['previewBackground', 'navy', 'a hex color'],
    ['previewBackground', '#12345', 'a hex color'],
  ])('refuses %s = %j and names the values it takes', (path, value, choices) => {
    const prepared = prepareAppearanceChanges(saved, input([{ path, value }]));
    expect(prepared.kind).toBe('refused');
    if (prepared.kind !== 'refused' || prepared.data.outcome !== 'refused') return;
    expect(prepared.data.path).toBe(path);
    expect(prepared.data.reason).toContain(choices);
  });

  it('refuses a setting set twice', () => {
    const prepared = prepareAppearanceChanges(
      saved,
      input([
        { path: 'theme', value: 'light' },
        { path: 'theme', value: 'system' },
      ])
    );
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'theme' } });
  });

  it('refuses changes that move nothing', () => {
    const prepared = prepareAppearanceChanges(saved, input([{ path: 'theme', value: 'dark' }]));
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: null } });
  });

  it('prepares the measure unit', () => {
    const prepared = prepareAppearanceChanges(saved, input([{ path: 'measureUnit', value: 'in' }]));
    expect(prepared).toEqual({
      kind: 'preview',
      next: { ...saved, measureUnit: 'in' },
      changes: [{ path: 'measureUnit', from: 'mm', to: 'in' }],
    });
  });

  it('prepares the start tool and the accessibility switches', () => {
    const prepared = prepareAppearanceChanges(saved, {
      summary: 'Change it',
      set: [
        { path: 'startIn', value: 'designer' },
        { path: 'showUpdateSummaries', value: false },
        { path: 'reduceMotion', value: true },
        { path: 'highContrast', value: true },
        { path: 'distinguishCategoriesByPattern', value: true },
      ],
    });
    expect(prepared.kind === 'preview' && prepared.changes.map((change) => change.path)).toEqual([
      'startIn',
      'showUpdateSummaries',
      'reduceMotion',
      'highContrast',
      'distinguishCategoriesByPattern',
    ]);
  });

  it.each([
    ['measureUnit', 'ft', 'mm, cm, in'],
    ['startIn', 'print', 'last, layout, designer, baseplate'],
    ['reduceMotion', 'yes', 'true or false'],
    ['locale', 'klingon', 'auto, en, de'],
    ['locale', 'de-DE', 'pt-BR'],
  ])('refuses %s = %j and names the values it takes', (path, value, choices) => {
    const prepared = prepareAppearanceChanges(saved, input([{ path, value }]));
    expect(prepared).toMatchObject({ kind: 'refused', data: { path } });
    expect(prepared.kind === 'refused' && prepared.data.outcome === 'refused').toBe(true);
    if (prepared.kind === 'refused' && prepared.data.outcome === 'refused') {
      expect(prepared.data.reason).toContain(choices);
    }
  });

  it('prepares a lower SpaceMouse sensitivity, a speed and an inverted axis', () => {
    const prepared = prepareAppearanceChanges(saved, {
      summary: 'Calmer SpaceMouse',
      set: [
        { path: 'spaceMouse.sensitivity', value: 0.5 },
        { path: 'spaceMouse.rotateSpeed', value: 1.25 },
        { path: 'spaceMouse.invert.zoom', value: true },
        { path: 'spaceMouse.enabled', value: true },
      ],
    });
    expect(prepared).toEqual({
      kind: 'preview',
      next: {
        ...saved,
        'spaceMouse.sensitivity': 0.5,
        'spaceMouse.rotateSpeed': 1.25,
        'spaceMouse.invert.zoom': true,
        'spaceMouse.enabled': true,
      },
      changes: [
        { path: 'spaceMouse.sensitivity', from: 1, to: 0.5 },
        { path: 'spaceMouse.rotateSpeed', from: 1, to: 1.25 },
        { path: 'spaceMouse.invert.zoom', from: false, to: true },
        { path: 'spaceMouse.enabled', from: false, to: true },
      ],
    });
  });

  it.each([
    ['spaceMouse.sensitivity', 0.05, 'from 0.1 to 5'],
    ['spaceMouse.sensitivity', 5.1, 'from 0.1 to 5'],
    ['spaceMouse.translateSpeed', -0.05, 'from 0 to 3'],
    ['spaceMouse.rotateSpeed', 3.05, 'from 0 to 3'],
    ['spaceMouse.invert.panX', 1, 'true or false'],
  ])('refuses %s = %j and names its bounds', (path, value, takes) => {
    const prepared = prepareAppearanceChanges(saved, {
      summary: 'Change it',
      set: [{ path, value }],
    });
    expect(prepared).toMatchObject({ kind: 'refused', data: { path } });
    if (prepared.kind === 'refused' && prepared.data.outcome === 'refused') {
      expect(prepared.data.reason).toContain(takes);
    }
  });

  it('takes the SpaceMouse bounds themselves', () => {
    const prepared = prepareAppearanceChanges(saved, {
      summary: 'Change it',
      set: [
        { path: 'spaceMouse.sensitivity', value: 5 },
        { path: 'spaceMouse.translateSpeed', value: 0 },
        { path: 'spaceMouse.rotateSpeed', value: 3 },
      ],
    });
    expect(prepared.kind).toBe('preview');
  });

  it('refuses a SpaceMouse setting that the store does not hold', () => {
    const prepared = prepareAppearanceChanges(
      saved,
      input([{ path: 'spaceMouse.invert.roll', value: 'true' }])
    );
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'spaceMouse.invert.roll' } });
  });

  it.each([
    ['de', 'auto'],
    ['auto', 'fr'],
    ['pt-BR', 'en'],
  ] as const)('prepares the language %s from %s, with no preview', (to, from) => {
    const prepared = prepareAppearanceChanges(
      { ...saved, locale: from },
      input([{ path: 'locale', value: to }])
    );
    expect(prepared).toEqual({
      kind: 'preview',
      next: { ...saved, locale: to },
      changes: [{ path: 'locale', from, to }],
    });
    expect(isPreviewable('locale')).toBe(false);
  });

  it('refuses a setting outside the catalog', () => {
    const prepared = prepareAppearanceChanges(saved, input([{ path: 'splitMode', value: 'off' }]));
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'splitMode' } });
  });

  it('prepares the Labs switches', () => {
    const prepared = prepareAppearanceChanges(
      { ...saved, 'labs.sliding_tray': true },
      {
        summary: 'Change it',
        set: [
          { path: 'labs.places', value: true },
          { path: 'labs.sliding_tray', value: false },
          { path: 'labs.show_generation_perf', value: true },
        ],
      }
    );
    expect(prepared).toEqual({
      kind: 'preview',
      next: {
        ...saved,
        'labs.places': true,
        'labs.sliding_tray': false,
        'labs.show_generation_perf': true,
      },
      changes: [
        { path: 'labs.places', from: false, to: true },
        { path: 'labs.sliding_tray', from: true, to: false },
        { path: 'labs.show_generation_perf', from: false, to: true },
      ],
    });
  });

  it('refuses a Labs switch that is not true or false', () => {
    const prepared = prepareAppearanceChanges(saved, input([{ path: 'labs.places', value: 'on' }]));
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'labs.places' } });
    expect(prepared.kind === 'refused' && prepared.data.outcome === 'refused').toBe(true);
    if (prepared.kind === 'refused' && prepared.data.outcome === 'refused') {
      expect(prepared.data.reason).toContain('true or false');
    }
  });

  it('refuses the 3D engine switch, which needs a reload', () => {
    const prepared = prepareAppearanceChanges(saved, {
      summary: 'Change it',
      set: [
        { path: 'labs.places', value: true },
        { path: 'labs.brepkit_kernel', value: true },
      ],
    });
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'labs.brepkit_kernel' } });
    if (prepared.kind === 'refused' && prepared.data.outcome === 'refused') {
      expect(prepared.data.reason).toContain('reload');
      expect(prepared.data.reason).toContain('Labs tab');
    }
  });

  it('refuses a change to an STL search site', () => {
    const path = 'stlSearchSites.printables.enabled';
    const prepared = prepareAppearanceChanges(saved, {
      summary: 'Stop searching Printables',
      set: [{ path, value: false }],
    });
    expect(prepared).toMatchObject({ kind: 'refused', data: { path } });
  });
});

describe('prepareAppearanceChanges on the new-layout defaults', () => {
  it('sets a 300 x 300 mm print bed', () => {
    const prepared = prepareAppearanceChanges(
      { ...saved, defaultPrintBedDepth: 220 },
      input([
        { path: 'defaultPrintBedSize', value: 300 },
        { path: 'defaultPrintBedDepth', value: null },
      ])
    );
    expect(prepared).toEqual({
      kind: 'preview',
      next: { ...saved, defaultPrintBedSize: 300, defaultPrintBedDepth: undefined },
      changes: [
        { path: 'defaultPrintBedSize', from: 256, to: 300 },
        { path: 'defaultPrintBedDepth', from: 220, to: undefined },
      ],
    });
  });

  it('takes each bound itself and a half grid unit', () => {
    const prepared = prepareAppearanceChanges(
      saved,
      input([
        { path: 'defaultDrawerWidth', value: 0.5 },
        { path: 'defaultDrawerDepth', value: 50 },
        { path: 'defaultDrawerHeight', value: 2 },
        { path: 'defaultLayerHeight', value: 2 },
        { path: 'defaultGridUnitMm', value: 60 },
        { path: 'defaultPrintBedSize', value: 42 },
        { path: 'defaultPrintBedDepth', value: 3000 },
      ])
    );
    expect(prepared.kind).toBe('preview');
  });

  it.each([
    ['defaultDrawerWidth', 0, '0.5 to 50'],
    ['defaultDrawerWidth', 50.5, '0.5 to 50'],
    ['defaultDrawerDepth', 4.25, 'steps of 0.5'],
    ['defaultDrawerHeight', 0, '2 to 50'],
    ['defaultDrawerHeight', 1, '2 to 50'],
    ['defaultDrawerHeight', 51, '2 to 50'],
    ['defaultLayerHeight', 1, '2 to 50'],
    ['defaultGridUnitMm', 19, '20 to 60'],
    ['defaultGridUnitMm', 61, '20 to 60'],
    ['defaultPrintBedSize', 41, '42 to 3000'],
    ['defaultPrintBedSize', 3001, '42 to 3000'],
    ['defaultPrintBedSize', null, '42 to 3000'],
    ['defaultPrintBedDepth', 5000, '42 to 3000, in steps of 1, or null'],
  ])('refuses %s = %j without clamping it', (path, value, takes) => {
    const prepared = prepareAppearanceChanges(saved, input([{ path, value }]));
    expect(prepared).toMatchObject({ kind: 'refused', data: { outcome: 'refused', path } });
    if (prepared.kind !== 'refused' || prepared.data.outcome !== 'refused') return;
    expect(prepared.data.reason).toContain(takes);
  });
});
