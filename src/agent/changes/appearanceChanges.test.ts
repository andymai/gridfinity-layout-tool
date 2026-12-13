import { describe, expect, it } from 'vitest';
import { prepareAppearanceChanges } from './appearanceChanges';
import type { AppearanceSettings } from './appearanceChanges';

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
  'labs.show_generation_perf': false,
  'labs.sliding_tray': false,
  'labs.places': false,
};

const input = (set: readonly { path: string; value: string }[]) => ({ summary: 'Change it', set });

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
  ])('refuses %s = %j and names the values it takes', (path, value, choices) => {
    const prepared = prepareAppearanceChanges(saved, input([{ path, value }]));
    expect(prepared).toMatchObject({ kind: 'refused', data: { path } });
    expect(prepared.kind === 'refused' && prepared.data.outcome === 'refused').toBe(true);
    if (prepared.kind === 'refused' && prepared.data.outcome === 'refused') {
      expect(prepared.data.reason).toContain(choices);
    }
  });

  it('refuses a setting outside the catalog', () => {
    const prepared = prepareAppearanceChanges(saved, input([{ path: 'locale', value: 'de' }]));
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'locale' } });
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

  it('turns an STL search site off by its id', () => {
    const prepared = prepareAppearanceChanges(saved, {
      summary: 'Stop searching Printables',
      set: [{ path: 'stlSearchSites.printables.enabled', value: false }],
    });
    expect(prepared).toEqual({
      kind: 'preview',
      next: { ...saved, 'stlSearchSites.printables.enabled': false },
      changes: [{ path: 'stlSearchSites.printables.enabled', from: true, to: false }],
    });
  });

  it.each(['stlSearchSites.cults.enabled', 'stlSearchSites.2.enabled', 'stlSearchSites'])(
    'refuses the unknown site path %s',
    (path) => {
      const prepared = prepareAppearanceChanges(saved, {
        summary: 'Change it',
        set: [{ path, value: true }],
      });
      expect(prepared).toMatchObject({ kind: 'refused', data: { path } });
    }
  );

  it('refuses a site that the STL search on this device does not list', () => {
    const prepared = prepareAppearanceChanges(
      { ...saved, 'stlSearchSites.thangs.enabled': undefined },
      { summary: 'Search Thangs', set: [{ path: 'stlSearchSites.thangs.enabled', value: true }] }
    );
    expect(prepared).toMatchObject({
      kind: 'refused',
      data: { path: 'stlSearchSites.thangs.enabled' },
    });
  });
});
