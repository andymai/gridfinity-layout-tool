import { describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { binId, designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { withLayoutUnits } from '@/shared/generation/layoutUnits';
import type { BinParams } from '@/shared/types/bin';
import { createTestBin, createTestKnifePair, createTestLayout } from '@/test/testUtils';
import { planBinDesigns } from './planBinDesigns';

const bin = (id: string, x: number, y: number, over: Partial<Bin> = {}): Bin =>
  createTestBin({ id: binId(id), x: gridUnits(x), y: gridUnits(y), ...over });
const sized = (width: number, depth: number, height = 3): Partial<Bin> => ({
  width: gridUnits(width),
  depth: gridUnits(depth),
  height: heightUnits(height),
});
const layoutOf = (bins: Bin[], over: Partial<Layout> = {}): Layout =>
  createTestLayout({
    drawer: { width: gridUnits(8), depth: gridUnits(8), height: heightUnits(12) },
    baseplateParams: {
      magnetHoles: false,
      magnetDiameter: mm(6),
      magnetDepth: mm(2),
      paddingLeft: mm(5),
      paddingRight: mm(5),
      paddingFront: mm(0),
      paddingBack: mm(0),
    },
    bins,
    ...over,
  });
const plan = (bins: Bin[], defaults: BinParams = DEFAULT_BIN_PARAMS) =>
  planBinDesigns(layoutOf(bins), defaults);
const idsOf = (bins: Bin[], defaults?: BinParams) =>
  plan(bins, defaults).groups.map((group) => group.bins.map((b) => b.id));

describe('planBinDesigns', () => {
  it('gives the bins of one size one plain design, and each other size its own', () => {
    const { groups, left } = plan([
      bin('a', 1, 0),
      bin('b', 2, 0, { label: 'Screws' }),
      bin('tall', 3, 0, sized(1, 1, 6)),
      bin('wide', 1, 1, sized(2, 1)),
      bin('deep', 4, 0, sized(1, 2)),
    ]);
    expect(groups.map((g) => g.bins.map((b) => b.id))).toEqual([
      ['a', 'b'],
      ['tall'],
      ['wide'],
      ['deep'],
    ]);
    expect(groups[0].params).toMatchObject({ width: 1, depth: 1, height: 3 });
    expect(groups[2].params).toMatchObject({ width: 2, depth: 1, height: 3 });
    expect(groups.every((g) => g.lent === null && g.shape === undefined)).toBe(true);
    expect(left).toBe(0);
  });

  it('gives a design the units of the layout, so it prints the same from the bin designer', () => {
    const layout = layoutOf([bin('a', 1, 0, sized(2, 1))], {
      gridUnitMm: mm(60),
      gridUnitMmY: mm(50),
      heightUnitMm: mm(5),
      magnetAnchor: 'edge',
      lowProfileBase: true,
    });
    const [{ params }] = planBinDesigns(layout, DEFAULT_BIN_PARAMS).groups;
    expect(params).toMatchObject({ gridUnitMm: 60, gridUnitMmY: 50, heightUnitMm: 5 });
    expect(withLayoutUnits(params, layout)).toBe(params);

    const square = layoutOf([bin('a', 1, 0)]);
    const [fresh] = planBinDesigns(square, { ...DEFAULT_BIN_PARAMS, gridUnitMmY: 50 }).groups;
    expect(fresh.params.gridUnitMmY).toBeUndefined();
  });

  it('makes no design that the export would leave out, as it does for a bin too low for its floor', () => {
    const low = { heightUnitMm: mm(1) };
    const bins = [bin('low', 1, 0, sized(1, 1, 2)), bin('high', 2, 0, sized(1, 1, 21))];
    const { groups, left } = planBinDesigns(layoutOf(bins, low), DEFAULT_BIN_PARAMS);
    expect(groups.map((g) => g.bins.map((b) => b.id))).toEqual([['high']]);
    expect(left).toBe(1);
    // The same bin at the usual height unit is a bin that prints.
    expect(plan([bin('low', 1, 0, sized(1, 1, 2))]).left).toBe(0);
  });

  it('gives an upright design where the default of the person leans, as the grid shows the bins', () => {
    const slant = { angleDeg: 15, side: 'right', endSupport: true } as const;
    const { groups, left } = plan([bin('a', 1, 0), bin('b', 2, 0)], {
      ...DEFAULT_BIN_PARAMS,
      wallThickness: 1.6,
      slant,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].params).toMatchObject({ wallThickness: 1.6 });
    expect(groups[0].params.slant).toBeUndefined();
    expect(left).toBe(0);
  });

  it('leaves alone each bin that has a design', () => {
    expect(idsOf([bin('a', 1, 0, { linkedDesignId: designId('d') }), bin('b', 2, 0)])).toEqual([
      ['b'],
    ]);
  });

  it('gives bins that extend into the same margin a design with that margin', () => {
    const { groups } = plan([
      bin('left1', 0, 0, { extendToMargin: true }),
      bin('left2', 0, 1, { extendToMargin: true }),
      bin('right', 7, 0, { extendToMargin: true }),
      bin('off', 0, 2),
      bin('middle', 3, 3, { extendToMargin: true }),
    ]);
    expect(groups.map((g) => g.bins.map((b) => b.id))).toEqual([
      ['left1', 'left2'],
      ['right'],
      ['off', 'middle'],
    ]);
    expect(groups[0].params.overhang).toMatchObject({ left: 5, right: 0 });
    expect(groups[0].lent).toMatchObject({ written: { left: 5 }, previous: { left: 0 } });
    expect(groups[2].lent).toBeNull();
  });

  it('keeps a bin with an overhang of its own on the plain design, as the export adds it', () => {
    const overhang = { enabled: true, left: 3, right: 0, front: 0, back: 0, feet: false };
    const { groups } = plan([bin('a', 2, 0, { overhang }), bin('b', 4, 0)]);
    expect(groups).toHaveLength(1);
    expect(groups[0].params.overhang).toEqual(DEFAULT_BIN_PARAMS.overhang);
  });

  it('separates bins whose feet or half cells stand another way', () => {
    expect(idsOf([bin('on', 1, 0), bin('half', 2.5, 0)])).toEqual([['on'], ['half']]);
    expect(idsOf([bin('end', 1, 0, sized(1.5, 1)), bin('start', 3.5, 0, sized(1.5, 1))])).toEqual([
      ['end'],
      ['start'],
    ]);
  });

  it('puts a stashed bin on the design of its size, whatever its old position', () => {
    const stashed = { layerId: STAGING_ID };
    expect(
      idsOf([bin('s', 0.5, 0.5, { ...stashed, extendToMargin: true }), bin('a', 1, 0)])
    ).toEqual([['a', 's']]);
    expect(idsOf([bin('s', 0.5, 0.5, stashed), bin('t', 0, 0, stashed)])).toEqual([['s', 't']]);
  });

  it('gives a custom shape a design of that shape as it stands', () => {
    const ones = Array<0 | 1>(12).fill(1);
    const cells = [...ones, 1, 1, 0, 0] as (0 | 1)[];
    const turned = [0, 0, 1, 1, ...ones] as (0 | 1)[];
    const size = sized(2, 2);
    const { groups } = plan([
      bin('plain', 0, 0, size),
      bin('l', 2, 0, { ...size, cellMask: { cols: 4, rows: 4, cells } }),
      bin('same', 4, 0, {
        ...size,
        cellMask: { cols: 4, rows: 4, cells: turned },
        halfTurned: true,
      }),
    ]);
    expect(groups.map((g) => g.bins.map((b) => b.id))).toEqual([['plain'], ['l', 'same']]);
    expect(groups[1].params.cellMask?.cells).toEqual(cells);
    expect(groups[1].shape?.cells).toEqual(cells);
  });

  it('counts the bins that no design can hold, and the rest of a knife block', () => {
    const [, rest] = createTestKnifePair({ linkedDesignId: undefined });
    const { groups, left } = plan([bin('low', 1, 0, sized(1, 1, 0.5)), rest, bin('a', 3, 0)]);
    expect(groups.map((g) => g.bins.map((b) => b.id))).toEqual([['a']]);
    expect(left).toBe(2);
  });

  it('uses the factory bin for a size that the default of the person does not allow', () => {
    const defaults: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true },
    };
    const layout = layoutOf([bin('a', 0, 0), bin('long', 0, 1, sized(30, 1))], {
      drawer: { width: gridUnits(40), depth: gridUnits(8), height: heightUnits(12) },
    });
    const { groups, left } = planBinDesigns(layout, defaults);
    expect(groups.map((g) => g.params.wallPattern.enabled)).toEqual([true, false]);
    expect(left).toBe(0);
  });
});
