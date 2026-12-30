import { describe, expect, it } from 'vitest';
import de from '@/i18n/locales/de.json';
import en from '@/i18n/locales/en';
import { getStaticTranslation } from '@/i18n';
import { SETTINGS_CATALOG } from '@/agent/contract';
import type { SettingsCatalogEntry } from '@/agent/contract';
import { baseplateRows, catalogRows, designRows, labsWarnings } from './settingRows';

const t = (key: string): string => en[key] ?? key;

describe('baseplateRows', () => {
  it('groups the changed settings by kind, with the panel labels and plain values', () => {
    const groups = baseplateRows(
      [
        { path: 'magnetHoles', from: false, to: true },
        { path: 'paddingLeft', from: 0, to: 5 },
        { path: 'screwHoles.diameter', from: undefined, to: 4 },
        { path: 'mysteryKey', from: 'a', to: 'b' },
      ],
      t
    );
    expect(groups.map((group) => group.group)).toEqual(['padding', 'magnets', 'screws', 'plate']);
    expect(groups[0].rows[0]).toEqual({
      path: 'paddingLeft',
      label: 'Left',
      from: '0',
      to: '5',
    });
    expect(groups[1].rows[0]).toMatchObject({ label: 'Magnet holes', from: 'Off', to: 'On' });
    expect(groups[2].rows[0]).toMatchObject({ from: 'Default', to: '4' });
    expect(groups[3].rows[0]).toMatchObject({ label: 'Mystery key' });
  });

  it('names a stored magnet size as the hole that it is', () => {
    const filled = (key: string, params?: Record<string, string | number>): string =>
      t(key).replace('{hole}', String(params?.hole));
    const hole = (path: string) => ({ path, from: 6.5, to: 8.5 });
    const rows = [
      ...baseplateRows([hole('magnetDiameter')], filled),
      ...designRows([hole('base.magnetDiameter')], filled),
    ].flatMap((group) => group.rows);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toMatchObject({ from: 'Hole: 6.5mm', to: 'Hole: 8.5mm' });
  });

  it('names the drawer size and the padding anchor that a centering moves', () => {
    const rows = baseplateRows(
      [
        { path: 'paddingAnchor', from: 'custom', to: 'c' },
        { path: 'drawerWidth', from: 4.5, to: 4 },
        { path: 'drawerDepth', from: 3.5, to: 3 },
      ],
      t
    );
    expect(rows.map(({ group }) => group)).toEqual(['padding', 'shape']);
    expect(rows[0].rows[0]).toMatchObject({
      label: 'Padding anchor',
      from: 'Custom',
      to: 'Center bins',
    });
    expect(rows[1].rows.map(({ label, from, to }) => [label, from, to])).toEqual([
      ['Drawer width in grid units', '4.5', '4'],
      ['Drawer depth in grid units', '3.5', '3'],
    ]);
  });

  it('names a setting that the panel does not label in plain words, with no raw key', () => {
    const labels = baseplateRows(
      [
        { path: 'screwHoles.enabled', from: false, to: true },
        { path: 'screwHoles.headStyle', from: 'flat', to: 'countersink' },
        { path: 'splitOverride', from: undefined, to: { cols: 2, rows: 1 } },
        { path: 'cornerRadii.0', from: 0, to: 4 },
      ],
      t
    ).flatMap((group) => group.rows.map((row) => row.label));
    expect(labels).toEqual([
      'Screw holes',
      'Screw holes › head style',
      'Split override',
      'Corner radii › 0',
    ]);
  });

  it("labels the grid shift with its steppers' labels, in the shape group", () => {
    const groups = baseplateRows(
      [
        { path: 'gridShiftX', from: 0, to: -4 },
        { path: 'gridShiftY', from: 2, to: 0 },
      ],
      t
    );
    expect(groups).toEqual([
      {
        group: 'shape',
        label: en['askAi.setting.group.shape'],
        rows: [
          {
            path: 'gridShiftX',
            label: en['drawerShape.gridAlignment.shiftX'],
            from: '0',
            to: '-4',
          },
          { path: 'gridShiftY', label: en['drawerShape.gridAlignment.shiftY'], from: '2', to: '0' },
        ],
      },
    ]);
  });
});

describe('catalogRows', () => {
  const highContrast: SettingsCatalogEntry = {
    path: 'highContrast',
    kind: 'boolean',
    tab: 'accessibility',
    label: 'settings.highContrast',
    previewable: false,
  };

  it('groups the settings by Settings tab, in the dialog order, with their own labels', () => {
    const groups = catalogRows(
      [
        { path: 'highContrast', from: false, to: true },
        { path: 'uiDensity', from: 'default', to: 'compact' },
        { path: 'previewBackground', from: 'theme', to: '#34363b' },
      ],
      t,
      [...SETTINGS_CATALOG, highContrast]
    );
    expect(groups).toEqual([
      {
        group: 'appearance',
        label: 'Appearance',
        rows: [
          { path: 'uiDensity', label: 'UI density', from: 'Default', to: 'Compact' },
          {
            path: 'previewBackground',
            label: '3D preview background',
            from: 'Theme default',
            to: 'Charcoal',
          },
        ],
      },
      {
        group: 'accessibility',
        label: 'Accessibility',
        rows: [{ path: 'highContrast', label: 'High contrast', from: 'Off', to: 'On' }],
      },
    ]);
  });

  it('shows the SpaceMouse settings under General, by the labels of their controls', () => {
    const groups = catalogRows(
      [
        { path: 'spaceMouse.sensitivity', from: 1, to: 0.5 },
        { path: 'spaceMouse.invert.zoom', from: false, to: true },
      ],
      t
    );
    expect(groups).toEqual([
      {
        group: 'general',
        label: 'General',
        rows: [
          {
            path: 'spaceMouse.sensitivity',
            label: 'SpaceMouse › Sensitivity',
            from: '1',
            to: '0.5',
          },
          {
            path: 'spaceMouse.invert.zoom',
            label: 'SpaceMouse › Invert axes › Zoom',
            from: 'Off',
            to: 'On',
          },
        ],
      },
    ]);
  });

  it('shows the measure unit and the start tool under General, with their own words', () => {
    const groups = catalogRows(
      [
        { path: 'measureUnit', from: 'mm', to: 'in' },
        { path: 'startIn', from: 'last', to: 'designer' },
      ],
      t
    );
    expect(groups).toEqual([
      {
        group: 'general',
        label: 'General',
        rows: [
          { path: 'measureUnit', label: 'Measure in', from: 'Millimeters', to: 'Inches' },
          { path: 'startIn', label: 'Start in', from: 'Where I left off', to: 'Bins' },
        ],
      },
    ]);
  });

  it('shows the language under General by the name that the General tab shows', () => {
    expect(catalogRows([{ path: 'locale', from: 'auto', to: 'de' }], t)).toEqual([
      {
        group: 'general',
        label: 'General',
        rows: [
          { path: 'locale', label: 'Language', from: 'Auto (browser default)', to: 'Deutsch' },
        ],
      },
    ]);
    expect(catalogRows([{ path: 'locale', from: 'ja', to: 'pt-BR' }], t)[0].rows[0]).toMatchObject({
      from: '日本語',
      to: 'Português (Brasil)',
    });
  });

  it('lists the print settings under Print & material, with the labels of the Print tab', () => {
    const groups = catalogRows(
      [
        { path: 'printSettings.currency', from: null, to: 'GBP' },
        { path: 'printSettings.filamentCostPerKg', from: null, to: 22 },
        { path: 'splitMode', from: 'equal', to: 'gridLines' },
      ],
      t
    );
    expect(groups).toEqual([
      {
        group: 'print',
        label: 'Print & material',
        rows: [
          { path: 'printSettings.currency', label: 'Currency', from: 'Default', to: 'GBP' },
          {
            path: 'printSettings.filamentCostPerKg',
            label: 'Filament cost',
            from: 'Default',
            to: '22',
          },
          {
            path: 'splitMode',
            label: 'Cut oversized bins',
            from: 'Equal pieces',
            to: 'Along grid lines',
          },
        ],
      },
    ]);
  });

  it('labels every catalog setting with a key that the locale holds', () => {
    for (const entry of SETTINGS_CATALOG as readonly SettingsCatalogEntry[]) {
      if (entry.kind === 'labsFeature') continue;
      expect(t(entry.label)).not.toBe(entry.label);
      if (entry.kind === 'number' && entry.unset !== undefined) {
        expect(t(entry.unset.label)).not.toBe(entry.unset.label);
      }
    }
  });

  it('lists the print bed defaults under Defaults, with a square bed in words', () => {
    expect(
      catalogRows(
        [
          { path: 'defaultPrintBedSize', from: 256, to: 300 },
          { path: 'defaultPrintBedDepth', from: 220, to: undefined },
        ],
        t
      )
    ).toEqual([
      {
        group: 'defaults',
        label: 'Layout defaults',
        rows: [
          { path: 'defaultPrintBedSize', label: 'Print bed width', from: '256', to: '300' },
          {
            path: 'defaultPrintBedDepth',
            label: 'Print bed depth',
            from: '220',
            to: 'Same as width',
          },
        ],
      },
    ]);
  });

  it('shows half-grid mode under the layout editor, after the Settings tabs, with its switch label', () => {
    const groups = catalogRows(
      [
        { path: 'halfGridMode', from: false, to: true },
        { path: 'theme', from: 'dark', to: 'light' },
      ],
      t
    );
    expect(groups.map((group) => group.group)).toEqual(['appearance', 'layout']);
    expect(groups[1]).toEqual({
      group: 'layout',
      label: 'Layout',
      rows: [{ path: 'halfGridMode', label: 'Half-grid mode', from: 'Off', to: 'On' }],
    });
  });

  it("shows each Labs switch under Labs, with its feature card's name", () => {
    const groups = catalogRows(
      [
        { path: 'labs.places', from: false, to: true },
        { path: 'labs.sliding_tray', from: true, to: false },
        { path: 'labs.show_generation_perf', from: false, to: true },
      ],
      t
    );
    expect(groups).toEqual([
      {
        group: 'labs',
        label: 'Labs',
        rows: [
          { path: 'labs.places', label: 'Find What Your Bins Hold', from: 'Off', to: 'On' },
          { path: 'labs.sliding_tray', label: 'Sliding Tray', from: 'On', to: 'Off' },
          {
            path: 'labs.show_generation_perf',
            label: 'Generation Performance Overlay',
            from: 'Off',
            to: 'On',
          },
        ],
      },
    ]);
  });

  it('warns as the Labs tab does when the changes turn on a risky feature', () => {
    const warnings = labsWarnings(
      [
        { path: 'labs.sliding_tray', from: false, to: true },
        { path: 'labs.places', from: false, to: true },
        { path: 'theme', from: 'dark', to: 'light' },
      ],
      t
    );
    expect(warnings).toEqual([
      {
        path: 'labs.sliding_tray',
        name: 'Sliding Tray',
        warning: expect.stringContaining('the printed fit is unverified'),
      },
    ]);
    expect(labsWarnings([{ path: 'labs.sliding_tray', from: true, to: false }], t)).toEqual([]);
  });

  it('words every value of each enum setting with a key that the locale holds', () => {
    for (const entry of SETTINGS_CATALOG) {
      if (entry.kind !== 'enum') continue;
      for (const value of entry.values) {
        const [row] = catalogRows([{ path: entry.path, from: value, to: value }], t)[0].rows;
        expect(row.to).not.toContain(entry.label);
        expect(row.to).not.toBe(value);
      }
    }
  });
});

describe('designRows', () => {
  it('groups a whole-object change by the fields that change in it', () => {
    const group = (from: object, to: object): string[] =>
      designRows([{ path: 'base', from, to }], t).map((g) => g.group);
    expect(
      group({ solid: false, stackingLip: true }, { solid: false, stackingLip: false })
    ).toEqual(['top']);
    expect(group({ solid: false, stackingLip: true }, { solid: true, stackingLip: true })).toEqual([
      'base',
    ]);
    expect(group({ solid: false, stackingLip: true }, { solid: true, stackingLip: false })).toEqual(
      ['base']
    );
  });

  it('shows compartment sizes in mm, and the interior by its card name', () => {
    const [group] = designRows(
      [
        { path: 'compartments.columnSizes', from: '40.6 | 40.6', to: '54 | 27.1' },
        { path: 'compartments.rowSizes', from: '39.8', to: '20 | 18.6' },
        { path: 'compartments.interiorCard', from: 'standard', to: 'bento' },
      ],
      t
    );
    expect(group.rows.map(({ label, from, to }) => [label, from, to])).toEqual([
      ['Columns › Width (mm)', '40.6 | 40.6', '54 | 27.1'],
      ['Rows › Depth (mm)', '39.8', '20 | 18.6'],
      ['Interior', 'Grid dividers', 'Bento'],
    ]);
  });

  it('shows merges as how many compartments became one, and says when they go', () => {
    const merged = [{ parts: 2, into: 1 }];
    const more = [
      { parts: 6, into: 1 },
      { parts: 4, into: 2 },
    ];
    const [group] = designRows(
      [
        { path: 'compartments.count', from: 6, to: 5 },
        { path: 'compartments.mergedBefore', from: merged, to: null },
        { path: 'compartments.merged', from: null, to: more },
      ],
      getStaticTranslation
    );
    expect(group.rows.map(({ label, from, to }) => [label, from, to])).toEqual([
      ['Compartments', '6', '5'],
      ['Merged compartments', '2 into 1', 'None'],
      ['Merged compartments', 'None', '6 into 1, 4 into 2'],
    ]);
  });

  it("groups a design's settings by the panel group that holds them, in the panel order", () => {
    const groups = designRows(
      [
        { path: 'featureColors.enabled', from: false, to: true },
        { path: 'lid.enabled', from: false, to: true },
        { path: 'wallThickness', from: 1.2, to: 1.6 },
        { path: 'compartments', from: null, to: { columns: 2 } },
        { path: 'base.stackingLip', from: true, to: false },
        { path: 'surfaceText', from: null, to: { lidText: 'Fuses' } },
      ],
      t
    );
    expect(
      groups.map((group) => [group.group, group.label, group.rows.map((row) => row.label)])
    ).toEqual([
      ['shape', 'Shape', ['Wall thickness']],
      ['top', 'Top', ['Lid', 'Base › stacking lip']],
      ['interior', 'Interior', ['Compartments']],
      ['text', 'Text', ['Surface text']],
      ['appearance', 'Appearance', ['Feature colors']],
    ]);
  });

  it('leaves the enabled leaf to the Off and On values, at any depth', () => {
    const labels = designRows(
      [
        { path: 'base.solid', from: false, to: true },
        { path: 'handles.front.enabled', from: false, to: true },
        { path: 'wallPattern.enabled', from: false, to: true },
        { path: 'scoop.enabled', from: false, to: true },
      ],
      t
    ).flatMap((group) => group.rows.map((row) => row.label));
    expect(labels).toEqual(['Handles › front', 'Finger scoop', 'Base › solid', 'Wall pattern']);
  });
});

describe('designRows labels', () => {
  it("uses the designer panel's labels in the reader's language", () => {
    const de = (key: string): string =>
      ({ 'binDesigner.labelTabs': 'Beschriftungslaschen', 'common.height': 'Höhe' })[key] ?? key;
    const rows = designRows(
      [
        { path: 'height', from: 3, to: 6 },
        { path: 'label.enabled', from: false, to: true },
      ],
      de
    ).flatMap((group) => group.rows.map((row) => row.label));
    expect(rows).toEqual(['Höhe', 'Beschriftungslaschen']);
  });
});

describe('designRows for the compartments', () => {
  const german: Readonly<Record<string, string>> = de;
  const tDe = (key: string): string => german[key] ?? key;
  const cells = (path: string, from: unknown, to: unknown, translate = tDe): string[] => {
    const [{ rows }] = designRows([{ path: `compartments.${path}`, from, to }], translate);
    return [rows[0].label, rows[0].from, rows[0].to];
  };

  it('names the grid, the texts, the floor raises and the tabs in German, with no code', () => {
    const rows = [
      cells('cols', 1, 3),
      cells('rows', 1, 2),
      cells('compartmentTexts', undefined, ['Bits', 'Nuts', 'M3']),
      cells('floorRaises', [null, null], [15, null, 4.5]),
      cells('labelTabsOff', undefined, [true, null, false]),
    ];
    expect(rows).toEqual([
      ['Spalten', '1', '3'],
      ['Reihen', '1', '2'],
      ['Beschriftungstext', 'Keine', 'Bits | Nuts | M3'],
      ['Bodenerhöhung', 'Keine', '15 | – | 4.5'],
      ['Etikettenhalter', 'Standard', 'Keine Lasche | …'],
    ]);
    expect(rows.flat().join('\n')).not.toMatch(
      /[[{]|\b(cols|rows|compartment ?texts|floor ?raises|label ?tabs ?off)\b/i
    );
  });

  it.each([
    [undefined, 'None'],
    [[], 'None'],
    [['', ' '], 'None'],
    [['Bits', '', 'M3', ''], 'Bits | – | M3'],
    [[null, 'Nuts'], '– | Nuts'],
  ])('lists the texts of %j as %s', (texts, shown) => {
    expect(cells('compartmentTexts', texts, ['A'], t)).toEqual(['Label text', shown, 'A']);
  });

  it.each([
    [undefined, 'Default'],
    [[], 'Default'],
    [[null, false], 'Default'],
    [[true], 'No tab | …'],
    [[null, true, null], 'Tab | No tab | …'],
  ])('says of the tabs %j that the other compartments keep theirs', (off, shown) => {
    expect(cells('labelTabsOff', off, [true], t)).toEqual(['Label tabs', shown, 'No tab | …']);
  });

  it('shows one entry of a list in the same words', () => {
    expect(cells('compartmentTexts.1', 'Bits', '')).toEqual(['Beschriftungstext › 1', 'Bits', '–']);
    expect(cells('floorRaises.0', null, 15)).toEqual(['Bodenerhöhung › 0', '–', '15']);
    expect(cells('labelTabsOff.2', undefined, true)).toEqual([
      'Etikettenhalter › 2',
      'Lasche',
      'Keine Lasche',
    ]);
  });

  it.each(['🔩', '👩‍🔧', '🇩🇪'])('ends a long list with … and keeps each %s whole', (emoji) => {
    const [, , shown] = cells('compartmentTexts', undefined, ['a', emoji.repeat(60)]);
    expect(shown).toBe(`a | ${emoji.repeat(43)}…`);
  });

  it('shows no key name for the other settings of the compartments', () => {
    const tilt = { compartmentA: 0, compartmentB: 1, startOffset: 2, endOffset: 0 };
    expect([
      cells('thickness', 1.2, 2),
      cells('dividerHeight', undefined, 20),
      cells('mergeBackground', undefined, true),
      cells('dividerOverrides', [tilt, tilt], undefined),
      cells('labelIcons', ['bolt', null], undefined),
      cells('labelPlateWidths', [1, 2], [1]),
      cells('compartmentColors', ['#ff0000', null, '#00ff00'], ['#ff0000']),
      cells('compartmentColorScopes', ['floor', 'floorAndWalls'], ['floor']),
    ]).toEqual([
      ['Trennwandstärke', '1.2', '2'],
      ['Trennwandhöhe', 'Standard', '20'],
      ['Restfläche verschmelzen', 'Standard', 'an'],
      [german['binDesigner.angledDividers.title'], '2', 'Standard'],
      [
        `${german['binDesigner.plates.title']} › ${german['binDesigner.cutoutSocket.icon']}`,
        german['binDesigner.plateIcon.bolt'],
        'Standard',
      ],
      [`${german['binDesigner.plates.title']} › ${german['common.width']}`, '1 | 2', '1'],
      [`Fächer › ${german['common.color']}`, '#ff0000 | – | #00ff00', '#ff0000'],
      [
        `Fächer › ${german['common.color']}`,
        `${german['binDesigner.cutouts.color.floor']} | ${german['binDesigner.cutouts.color.floorAndWalls']}`,
        german['binDesigner.cutouts.color.floor'],
      ],
    ]);
  });

  it.each(['labelIcons', 'compartmentColorScopes'])(
    'says that an id of %s is unknown when the app does not have it',
    (field) => {
      expect(cells(field, ['oldId', null], ['', 'searchPlaceholder']).slice(1)).toEqual([
        'Unbekannt',
        '– | Unbekannt',
      ]);
      expect(cells(`${field}.0`, 'oldId', null).slice(1)).toEqual(['Unbekannt', '–']);
    }
  );

  it('shows what the stash holds, and names each field of an entry', () => {
    const small = { w: 1, h: 1, label: 'Bits' };
    expect([
      cells('stash', [small], [small, { w: 2, h: 3 }], t),
      cells('stash.0', small, { w: 2, h: 2, label: 'Nuts' }, t),
      cells('stash.0.w', 1, 2, t),
      cells('stash.0.h', 1, 3, t),
      cells('stash.0.label', 'Bits', 'Nuts', t),
      cells('stash.0.cells', [true, false], [false, true], t),
      cells('stash.0.cells.0', true, false, t),
      cells('stash.0.cells.3', false, true, t),
    ]).toEqual([
      ['Stash', '1×1 Bits', '1×1 Bits | 2×3'],
      ['Stash › 0', '1×1 Bits', '2×2 Nuts'],
      ['Stash › 0 › Width', '1', '2'],
      ['Stash › 0 › Depth', '1', '3'],
      ['Stash › 0 › Label', 'Bits', 'Nuts'],
      ['Stash › 0 › Cells', 'On | Off', 'Off | On'],
      ['Stash › 0 › Cells › 0', 'On', 'Off'],
      ['Stash › 0 › Cells › 3', 'Off', 'On'],
    ]);
  });
});
