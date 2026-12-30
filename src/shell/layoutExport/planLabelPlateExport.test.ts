import { describe, it, expect } from 'vitest';
import { designId, gridUnits, mm } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { SavedDesign, BinParams } from '@/features/bin-designer';
import { LABEL_PLATE_HEIGHT_MM, labelPlateWidthMm } from '@/shared/constants/labelPlates';
import { planLabelPlateExport } from './planLabelPlateExport';
import { countLabelPlates } from '@/features/bin-designer/domain';
import { STAGING_ID } from '@/core/constants';
import type { LoadedDesign } from './planLayoutBinExport';

const BED = 256;
const layoutOf = (bins: Bin[], bedMm = BED): Layout =>
  createTestLayout({ bins, printBedSize: mm(bedMm) });
const MIXED = { sheets: 'mixed', withColors: true } as const;

function socketDesign(id: string, name: string, params: Partial<BinParams> = {}): SavedDesign {
  return {
    id: designId(id),
    name,
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 1,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 2,
        rows: 1,
        cells: [0, 1],
        compartmentTexts: ['SCREWS', 'BOLTS'],
      },
      ...params,
    },
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    exportFileNameConfig: null,
  };
}

function linkedBin(idStr: string, overrides: Partial<Bin> = {}): Bin {
  return createTestBin({ linkedDesignId: designId(idStr), ...overrides });
}

describe('planLabelPlateExport', () => {
  it('ignores designs without socket-mode labels', () => {
    const loaded: LoadedDesign[] = [
      {
        id: designId('d1'),
        design: socketDesign('d1', 'Text tabs', {
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        }),
      },
    ];
    const plan = planLabelPlateExport(layoutOf([linkedBin('d1')]), loaded, 0.4, MIXED);
    expect(plan.groups).toHaveLength(0);
    expect(plan.totalPlates).toBe(0);
  });

  it('makes no plates for a design with more columns than the designer allows', () => {
    const grid = { ...DEFAULT_BIN_PARAMS.compartments, cols: 13, cells: [...Array(13).keys()] };
    const design = socketDesign('d1', 'Wide', { width: 20, compartments: grid });
    const layout = layoutOf([linkedBin('d1')]);
    const plan = planLabelPlateExport(layout, [{ id: design.id, design }], 0.4, MIXED);
    expect(plan).toEqual({ groups: [], totalPlates: 0 });
  });

  it('keeps plates with the same text but different icons distinct in the manifest', () => {
    const loaded: LoadedDesign[] = [
      {
        id: designId('d1'),
        design: socketDesign('d1', 'Icons', {
          compartments: {
            ...DEFAULT_BIN_PARAMS.compartments,
            cols: 2,
            rows: 1,
            cells: [0, 1],
            compartmentTexts: ['M3', 'M3'],
            labelIcons: ['bolt', 'nut'],
          },
        }),
      },
    ];
    const plan = planLabelPlateExport(layoutOf([linkedBin('d1')]), loaded, 0.4, MIXED);
    expect(plan.groups[0].designs[0].manifestPlates).toHaveLength(2);
    const icons = plan.groups[0].designs[0].manifestPlates.map((p) => p.icon).sort();
    expect(icons).toEqual(['bolt', 'nut']);
    const placedIcons = plan.groups[0].sheets.flat().map((p) => p.icon);
    expect(placedIcons.filter(Boolean)).toHaveLength(2);
  });

  it('carries the design featureColors onto the group for 3MF paint_color', () => {
    const coloredParams: Partial<BinParams> = {
      featureColors: {
        ...DEFAULT_BIN_PARAMS.featureColors,
        enabled: true,
        labelTab: '#112233',
        text: '#ffffff',
      },
    };
    const loaded: LoadedDesign[] = [
      { id: designId('d1'), design: socketDesign('d1', 'Colored', coloredParams) },
    ];
    const plan = planLabelPlateExport(layoutOf([linkedBin('d1')]), loaded, 0.4, MIXED);
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0].featureColors?.enabled).toBe(true);
    expect(plan.groups[0].featureColors?.labelTab).toBe('#112233');
  });

  it('multiplies per-compartment plates by placed-bin quantity and collapses manifest duplicates', () => {
    const loaded: LoadedDesign[] = [{ id: designId('d1'), design: socketDesign('d1', 'Hardware') }];
    const bins: Bin[] = [
      linkedBin('d1'),
      { ...linkedBin('d1'), id: createTestBin({ x: gridUnits(3) }).id, x: gridUnits(3) },
    ];

    const plan = planLabelPlateExport(layoutOf(bins), loaded, 0.4, MIXED);
    expect(plan.totalPlates).toBe(4);
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0].designs[0].manifestPlates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: 'SCREWS', quantity: 2 }),
        expect.objectContaining({ text: 'BOLTS', quantity: 2 }),
      ])
    );
  });

  // `edges: 'both'` cuts a socket on each compartment wall, so the
  // sheet has to carry a plate for each. It used to ship one per compartment,
  // leaving the user half the plates they needed.
  it('ships a plate per socket when tabs sit on both edges', () => {
    const loaded: LoadedDesign[] = [
      {
        id: designId('d1'),
        design: socketDesign('d1', 'Both edges', {
          label: {
            ...DEFAULT_BIN_PARAMS.label,
            enabled: true,
            mode: 'socket',
            depth: 14,
            edges: 'both',
          },
        }),
      },
    ];
    const plan = planLabelPlateExport(layoutOf([linkedBin('d1')]), loaded, 0.4, MIXED);
    expect(plan.totalPlates).toBe(4);
    expect(plan.groups[0].designs[0].manifestPlates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: 'SCREWS', quantity: 2 }),
        expect.objectContaining({ text: 'BOLTS', quantity: 2 }),
      ])
    );
  });

  it('ships no plate for a front socket the worker drops as colliding', () => {
    // 2·20mm of tab body against a ~39mm compartment: the front tab never gets
    // cut, so a plate for it would print a part that fits nowhere.
    const loaded: LoadedDesign[] = [
      {
        id: designId('d1'),
        design: socketDesign('d1', 'Colliding', {
          label: {
            ...DEFAULT_BIN_PARAMS.label,
            enabled: true,
            mode: 'socket',
            depth: 20,
            edges: 'both',
          },
        }),
      },
    ];
    const plan = planLabelPlateExport(layoutOf([linkedBin('d1')]), loaded, 0.4, MIXED);
    expect(plan.totalPlates).toBe(2);
  });

  it('uses per-bin labels (falling back to the design name) for spanning sockets', () => {
    // 4 narrow columns → no per-compartment socket fits → spanning socket.
    const loaded: LoadedDesign[] = [
      {
        id: designId('d1'),
        design: socketDesign('d1', 'Spanner', {
          compartments: {
            ...DEFAULT_BIN_PARAMS.compartments,
            cols: 4,
            rows: 1,
            cells: [0, 1, 2, 3],
          },
        }),
      },
    ];
    const bins: Bin[] = [
      linkedBin('d1', { label: 'Nails' }),
      {
        ...linkedBin('d1', { label: '' }),
        id: createTestBin({ x: gridUnits(3) }).id,
        x: gridUnits(3),
      },
    ];

    const plan = planLabelPlateExport(layoutOf(bins), loaded, 0.4, MIXED);
    expect(plan.totalPlates).toBe(2);
    expect(plan.groups[0].designs[0].manifestPlates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: 'Nails', quantity: 1 }),
        expect.objectContaining({ text: 'Spanner', quantity: 1 }),
      ])
    );
  });

  it('captions a blank single-compartment plate with each bin label', () => {
    const loaded: LoadedDesign[] = [
      {
        id: designId('d1'),
        design: socketDesign('d1', 'Single', { compartments: DEFAULT_BIN_PARAMS.compartments }),
      },
    ];
    const bins: Bin[] = [
      linkedBin('d1', { label: 'Screws' }),
      { ...linkedBin('d1', { label: 'Bolts' }), x: gridUnits(2) },
      { ...linkedBin('d1', { label: ' ' }), x: gridUnits(4) },
    ];

    const plan = planLabelPlateExport(layoutOf(bins), loaded, 0.4, MIXED);
    expect(plan.totalPlates).toBe(3);
    expect(
      plan.groups[0].designs[0].manifestPlates.map((p) => [p.text, p.quantity]).sort()
    ).toEqual([
      ['', 1],
      ['Bolts', 1],
      ['Screws', 1],
    ]);
  });

  it('keeps the design caption on every plate when it has its own', () => {
    const loaded: LoadedDesign[] = [
      {
        id: designId('d1'),
        design: socketDesign('d1', 'Single', {
          compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['M3'] },
        }),
      },
    ];
    const bins: Bin[] = [
      linkedBin('d1', { label: 'Screws' }),
      { ...linkedBin('d1', { label: 'Bolts' }), x: gridUnits(2) },
    ];

    const plan = planLabelPlateExport(layoutOf(bins), loaded, 0.4, MIXED);
    expect(plan.groups[0].designs[0].manifestPlates).toEqual([
      expect.objectContaining({ text: 'M3', quantity: 2 }),
    ]);
  });

  it('packs plates within the usable bed and centers each sheet', () => {
    const loaded: LoadedDesign[] = [{ id: designId('d1'), design: socketDesign('d1', 'Hardware') }];
    const bins: Bin[] = Array.from({ length: 6 }, (_, i) => ({
      ...linkedBin('d1'),
      id: createTestBin({ x: gridUnits(i) }).id,
      x: gridUnits(i),
    }));

    const plan = planLabelPlateExport(layoutOf(bins), loaded, 0.4, MIXED);
    const sheets = plan.groups[0].sheets;
    expect(sheets.length).toBeGreaterThan(0);
    const placed = sheets.flat();
    expect(placed).toHaveLength(12);
    for (const p of placed) {
      const halfW = labelPlateWidthMm(p.widthU) / 2;
      expect(Math.abs(p.position[0]) + halfW).toBeLessThanOrEqual(BED / 2);
      expect(Math.abs(p.position[1]) + LABEL_PLATE_HEIGHT_MM / 2).toBeLessThanOrEqual(BED / 2);
    }
  });

  it('splits onto multiple sheets when the bed is small', () => {
    const loaded: LoadedDesign[] = [{ id: designId('d1'), design: socketDesign('d1', 'Hardware') }];
    const bins: Bin[] = Array.from({ length: 10 }, (_, i) => ({
      ...linkedBin('d1'),
      id: createTestBin({ x: gridUnits(i) }).id,
      x: gridUnits(i),
    }));

    // Tiny 60mm bed: one 1U plate per row, few rows per sheet.
    const plan = planLabelPlateExport(layoutOf(bins, 60), loaded, 0.4, MIXED);
    expect(plan.groups[0].sheets.length).toBeGreaterThan(1);
    const placed = plan.groups[0].sheets.flat();
    expect(placed).toHaveLength(20);
  });

  it('lays the longest front plate on a 256 mm bed, alone in its row', () => {
    const design = socketDesign('d1', 'Wide', {
      width: 6,
      height: 6,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: false },
      lowFront: { side: 'front', heightMm: 13, angleDeg: 45, label: { plates: 'wide', text: 'A' } },
    });
    const bins = [
      linkedBin('d1'),
      { ...linkedBin('d1'), id: createTestBin({ x: gridUnits(1) }).id },
    ];
    const loaded: LoadedDesign[] = [{ id: designId('d1'), design }];
    const { groups } = planLabelPlateExport(layoutOf(bins, 256), loaded, 0.4, MIXED);
    expect(groups[0].designs[0].oversizedCount).toBe(0);
    const [first, second] = groups[0].sheets.flat();
    expect([first.position[0], second.position[0]]).toEqual([0, 0]);
    expect(first.position[1]).not.toBe(second.position[1]);
  });

  it('skips plates wider than the usable bed and reports the count', () => {
    // Single-compartment 2U design → 2U plates (78mm). A 60mm bed has only
    // 40mm usable width, so nothing can ship — but the skip is surfaced.
    const loaded: LoadedDesign[] = [
      {
        id: designId('d1'),
        design: socketDesign('d1', 'Wide', {
          compartments: {
            ...DEFAULT_BIN_PARAMS.compartments,
            cols: 1,
            rows: 1,
            cells: [0],
            compartmentTexts: ['BIG'],
          },
        }),
      },
    ];
    const plan = planLabelPlateExport(layoutOf([linkedBin('d1')], 60), loaded, 0.4, MIXED);
    expect(plan.totalPlates).toBe(0);
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0].sheets).toHaveLength(0);
    expect(plan.groups[0].designs[0].oversizedCount).toBe(1);
  });

  it("sizes the plates for sockets at the layout's grid pitch", () => {
    const loaded: LoadedDesign[] = [{ id: designId('d1'), design: socketDesign('d1', 'Wide') }];
    const layout = layoutOf([linkedBin('d1')]);
    const widths = (gridUnitMm: number): number[] =>
      planLabelPlateExport({ ...layout, gridUnitMm: mm(gridUnitMm) }, loaded, 0.4, MIXED)
        .groups.flatMap((group) => group.sheets.flat())
        .map((plate) => plate.widthU);
    expect(widths(42)).toEqual([1, 1]);
    expect(widths(90)).toEqual([2, 2]);
  });

  it('sizes the plates of a turned bin for the cells that it stands on', () => {
    const design = socketDesign('d1', 'Turned');
    const { width, depth } = design.params ?? DEFAULT_BIN_PARAMS;
    const loaded: LoadedDesign[] = [{ id: designId('d1'), design }];
    const widths = (bin: Bin): number[] =>
      planLabelPlateExport(
        { ...layoutOf([bin]), gridUnitMm: mm(42), gridUnitMmY: mm(90) },
        loaded,
        0.4,
        MIXED
      )
        .groups.flatMap((group) => group.sheets.flat())
        .map((plate) => plate.widthU);
    const placed = { width: gridUnits(width), depth: gridUnits(depth) };
    expect(widths(linkedBin('d1', placed))).toEqual([1, 1]);
    expect(widths(linkedBin('d1', { width: placed.depth, depth: placed.width }))).toEqual([2, 2]);
  });

  it('sizes the plates of a bin for the interior that its overhang gives it', () => {
    const compartments = { ...DEFAULT_BIN_PARAMS.compartments, cols: 1, rows: 1, cells: [0] };
    const design = socketDesign('d1', 'Edge', { width: 1, compartments });
    const loaded: LoadedDesign[] = [{ id: designId('d1'), design }];
    const overhang = { left: 4, right: 4, front: 0, back: 0, enabled: true };
    const bins = [linkedBin('d1', { label: 'In' }), linkedBin('d1', { label: 'Edge', overhang })];
    const layout = { ...layoutOf(bins), gridUnitMm: mm(35) };
    const plan = planLabelPlateExport(layout, loaded, 0.4, MIXED);
    expect(plan.groups.flatMap((g) => g.sheets.flat()).map((p) => p.text)).toEqual(['Edge']);
    expect(countLabelPlates(layout, () => design.params ?? null, 0.4)).toBe(1);
  });

  it('plans as many plates as countLabelPlates counts', () => {
    const plain = socketDesign('d1', 'Plain');
    const span = socketDesign('d2', 'Span', {
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14, span: true },
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 1, rows: 2, cells: [0, 1] },
    });
    const loaded: LoadedDesign[] = [
      { id: designId('d1'), design: plain },
      { id: designId('d2'), design: span },
      { id: designId('d3'), design: null },
    ];
    const bins = [
      linkedBin('d1', { label: 'Left' }),
      linkedBin('d1', { label: 'Right' }),
      createTestBin({ layerId: STAGING_ID, linkedDesignId: designId('d2') }),
      linkedBin('d3'),
      createTestBin(),
    ];
    const params = new Map(
      loaded.flatMap((l) => (l.design ? [[l.id, l.design.params] as const] : []))
    );
    const plan = planLabelPlateExport(layoutOf(bins), loaded, 0.4, MIXED);
    expect(plan.totalPlates).toBeGreaterThan(2);
    expect(countLabelPlates(layoutOf(bins), (id) => params.get(id) ?? null, 0.4)).toBe(
      plan.totalPlates
    );
  });
});

describe('planLabelPlateExport sheet sharing', () => {
  const STYLE = DEFAULT_BIN_PARAMS.textDefaults;
  const COLORS = { ...DEFAULT_BIN_PARAMS.featureColors, enabled: true, labelTab: '#112233' };

  function plan(
    designs: readonly SavedDesign[],
    options: Parameters<typeof planLabelPlateExport>[3] = MIXED
  ) {
    const loaded: LoadedDesign[] = designs.map((d) => ({ id: d.id, design: d }));
    const bins = designs.map((d) => linkedBin(d.id));
    return planLabelPlateExport(layoutOf(bins), loaded, 0.4, options);
  }

  it('puts designs with one text style on shared sheets, each with its own text size', () => {
    const { groups } = plan([socketDesign('d1', 'Screws'), socketDesign('d2', 'Bits')]);

    expect(groups).toHaveLength(1);
    expect(groups[0].designs.map((d) => d.designName)).toEqual(['Screws', 'Bits']);
    expect(groups[0].sheets).toHaveLength(1);
    expect(new Set(groups[0].sheets[0].map((p) => p.textSizeGroup))).toEqual(new Set(['d1', 'd2']));
    expect(groups[0].sheetNames).toEqual(['label-plates_1']);
  });

  it('gives every sheet the captions of each design on all the sheets', () => {
    const designs = [socketDesign('d1', 'Screws'), socketDesign('d2', 'Bits')];
    const loaded: LoadedDesign[] = designs.map((d) => ({ id: d.id, design: d }));
    const bins = designs.flatMap((d) => [linkedBin(d.id), linkedBin(d.id)]);
    const { groups } = planLabelPlateExport(layoutOf(bins, 60), loaded, 0.4, MIXED);

    expect(groups[0].sheets.length).toBeGreaterThan(1);
    expect(groups[0].textSizeCaptions).toEqual({
      d1: ['SCREWS', 'BOLTS', 'SCREWS', 'BOLTS'],
      d2: ['SCREWS', 'BOLTS', 'SCREWS', 'BOLTS'],
    });
  });

  it('keeps designs with different text styles on their own sheets', () => {
    const { groups } = plan([
      socketDesign('d1', 'Screws'),
      socketDesign('d2', 'Bits', { textDefaults: { ...STYLE, font: 'jetbrains-mono' } }),
    ]);

    expect(groups.map((g) => g.sheetNames)).toEqual([['screws_plates_1'], ['bits_plates_1']]);
  });

  it('shares sheets across a margin difference, which a plate does not use', () => {
    const { groups } = plan([
      socketDesign('d1', 'Screws'),
      socketDesign('d2', 'Bits', { textDefaults: { ...STYLE, margin: STYLE.margin + 2 } }),
    ]);

    expect(groups).toHaveLength(1);
  });

  it('splits sheets by plate colors only when the export carries them', () => {
    const designs = [
      socketDesign('d1', 'Screws'),
      socketDesign('d2', 'Bits', { featureColors: COLORS }),
    ];

    expect(plan(designs).groups).toHaveLength(2);
    expect(plan(designs, { sheets: 'mixed', withColors: false }).groups).toHaveLength(1);
  });

  it('gives each design its own sheets when asked', () => {
    const { groups } = plan([socketDesign('d1', 'Screws'), socketDesign('d2', 'Bits')], {
      sheets: 'perDesign',
      withColors: true,
    });

    expect(groups.map((g) => g.sheetNames)).toEqual([['screws_plates_1'], ['bits_plates_1']]);
  });

  it('numbers shared sheets across style groups', () => {
    const mono = { textDefaults: { ...STYLE, font: 'jetbrains-mono' as const } };
    const { groups } = plan([
      socketDesign('d1', 'Screws'),
      socketDesign('d2', 'Bits'),
      socketDesign('d3', 'Nuts', mono),
      socketDesign('d4', 'Pins', mono),
    ]);

    expect(groups.map((g) => g.sheetNames)).toEqual([['label-plates_1'], ['label-plates_2']]);
  });
});
