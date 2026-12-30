import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { effectiveLabelSocketClearance, labelPlateWidthMm } from '@/shared/constants/labelPlates';
import type { BinParams, LowFrontConfig } from '@/shared/types/bin';
import { lowFrontLabelFallback, planLowFrontLabel } from './lowFrontLabelPlan';
import { lowFrontHeightRange, resolveLowFront } from './lowFrontPlan';

const grid = (
  cols: number,
  rows: number,
  compartmentTexts?: string[]
): BinParams['compartments'] => ({
  ...DEFAULT_BIN_PARAMS.compartments,
  cols,
  rows,
  cells: Array.from({ length: cols * rows }, (_, i) => i),
  compartmentTexts,
});

const bin = (over: Partial<BinParams> = {}, front: Partial<LowFrontConfig> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 3,
  depth: 3,
  height: 6,
  lowFront: { side: 'front', heightMm: 13, angleDeg: 45, label: { plates: 'cells' }, ...front },
  ...over,
});
const wide = (text?: string): Partial<LowFrontConfig> => ({
  label: { plates: 'wide', ...(text === undefined ? {} : { text }) },
});

describe('the wide plate', () => {
  it.each([
    [1, 36],
    [2, 78],
    [3, 120],
  ])('takes the standard plate of a front %s cells wide', (width, mm) => {
    const { plates } = planLowFrontLabel(bin({ width }, wide()));
    expect(plates).toHaveLength(1);
    expect(plates[0].widthU).toBe(width);
    expect(labelPlateWidthMm(plates[0].widthU)).toBeCloseTo(mm, 3);
  });

  it('fits a front between two standard sizes, and stops at six units', () => {
    const between = planLowFrontLabel(bin({ width: 2.5 }, wide())).plates[0];
    expect(labelPlateWidthMm(between.widthU)).toBeCloseTo(2.5 * 42 - 0.5 - 5.5, 2);
    expect(planLowFrontLabel(bin({ width: 8 }, wide())).plates[0].widthU).toBe(6);
  });

  it('shows the first caption along the front until it has a text of its own', () => {
    const params = bin({ compartments: grid(2, 2, ['', 'M4\nnuts', 'back']) }, wide());
    expect(planLowFrontLabel(params).plates[0]).toMatchObject({
      text: 'M4 nuts',
      compartmentId: 1,
    });
    expect(lowFrontLabelFallback(params)).toBe('M4 nuts');
    const own = bin({ compartments: params.compartments }, wide('Screws'));
    expect(planLowFrontLabel(own).plates[0]).toMatchObject({ text: 'Screws', compartmentId: null });
    const blank = bin({ compartments: params.compartments }, wide(''));
    expect(planLowFrontLabel(blank).plates[0].text).toBe('');
  });

  it('reads the captions of the compartments at the side that is low', () => {
    const compartments = grid(2, 2, ['a', 'b', 'c', 'd']);
    const at = (side: LowFrontConfig['side']): string =>
      lowFrontLabelFallback(bin({ compartments }, { side, ...wide() }));
    expect([at('front'), at('back'), at('left'), at('right')]).toEqual(['a', 'c', 'a', 'b']);
  });
});

describe('a plate on each cell', () => {
  it('reads the compartment that a moved divider leaves behind the plate', () => {
    const compartments = {
      ...grid(1, 2, ['near', 'far']),
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 15, offsetEnd: 15 }],
    };
    const texts = (side: LowFrontConfig['side']): string[] =>
      planLowFrontLabel(bin({ compartments }, { side })).plates.map(({ text }) => text);
    expect(texts('left')).toEqual(['near', 'near', 'far']);
    expect(texts('right')).toEqual(['near', 'near', 'far']);
  });

  it('carries the caption and the icon of the compartment behind it', () => {
    const compartments = { ...grid(3, 1, ['M3', '', 'M5']), labelIcons: ['screw', null, null] };
    const { plates } = planLowFrontLabel(bin({ compartments }));
    expect(plates.map((p) => [p.offset, p.text, p.compartmentId])).toEqual([
      [-42, 'M3', 0],
      [0, '', 1],
      [42, 'M5', 2],
    ]);
    expect(plates.every((p) => p.widthU === 1)).toBe(true);
  });

  it('repeats the caption where one compartment spans two cells', () => {
    const { plates } = planLowFrontLabel(bin({ width: 4, compartments: grid(2, 1, ['A', 'B']) }));
    expect(plates.map((p) => p.text)).toEqual(['A', 'A', 'B', 'B']);
  });

  it('stays on the grid cells of a bin with an uneven overhang', () => {
    const { plates } = planLowFrontLabel(
      bin({ width: 2, overhang: { enabled: true, left: 6, right: 0, front: 0, back: 0 } })
    );
    expect(plates.map((p) => p.offset)).toEqual([-18, 24]);
  });
});

describe('a front that holds no plate', () => {
  it('is none without a label or without a low front', () => {
    expect(planLowFrontLabel(bin({}, { label: undefined }))).toMatchObject({
      plates: [],
      problem: null,
    });
    expect(planLowFrontLabel(bin({ lowFront: undefined })).plates).toEqual([]);
  });

  it.each<[string, BinParams]>([
    ['tooShort', bin({ height: 2 })],
    [
      'taper',
      bin({
        overhang: {
          enabled: true,
          left: 0,
          right: 0,
          front: 6,
          back: 0,
          taper: {
            enabled: true,
            profile: 'chamfer',
            bandHeight: 10,
            front: 6,
            back: 0,
            left: 0,
            right: 0,
          },
        },
      }),
    ],
    ['tooNarrow', bin({ width: 0.5, depth: 1 })],
  ])('says %s and keeps the low front', (problem, params) => {
    expect(planLowFrontLabel(params)).toMatchObject({ plates: [], joint: null, problem });
    expect(resolveLowFront(params)).not.toBeNull();
  });
});

describe('the height of a front with a label', () => {
  const lightweight = { ...DEFAULT_BIN_PARAMS.base, lightweight: true };

  it.each([
    ['a floor', bin({}, { heightMm: 5 }), 12],
    ['an open floor', bin({ base: lightweight }, { heightMm: 5 }), 14],
  ])('rises to hold the plate over %s', (_name, params, min) => {
    expect(lowFrontHeightRange(params)?.min).toBe(min);
    expect(resolveLowFront(params)?.heightMm).toBe(min);
    expect(planLowFrontLabel(params).problem).toBeNull();
  });

  it('stays free in a bin that is too low for a plate', () => {
    const low = bin({ height: 2 }, { heightMm: 3 });
    expect(resolveLowFront(low)?.heightMm).toBe(3);
  });
});

describe('a front that takes no plate', () => {
  const sides = { front: 6, back: 0, left: 0, right: 0 };
  const taper: BinParams['overhang'] = {
    enabled: true,
    ...sides,
    taper: { enabled: true, profile: 'chamfer', bandHeight: 10, ...sides },
  };

  it.each<[string, Partial<BinParams>, LowFrontConfig['label'], string]>([
    ['with a tapered wall', { overhang: taper }, { plates: 'wide' }, 'taper'],
    ['narrower than a cell', { width: 0.5 }, { plates: 'cells' }, 'tooNarrow'],
    ['on a grid too small for the slot', { gridUnitMm: 38 }, { plates: 'cells' }, 'tooNarrow'],
  ])('keeps the height that the maker set: %s', (_, over, label, problem) => {
    const params = bin(over, { heightMm: 5, label });
    expect(planLowFrontLabel(params)).toMatchObject({ plates: [], joint: null, problem });
    expect(resolveLowFront(params)?.heightMm).toBe(5);
  });

  it('judges the slot by the clearance of the nozzle that prints it', () => {
    const params = bin({ gridUnitMm: 38.35 });
    expect(planLowFrontLabel(params).plates).toHaveLength(3);
    const coarse = effectiveLabelSocketClearance(0.6, params.label.plateFitOffset);
    expect(planLowFrontLabel(params, coarse)).toMatchObject({ plates: [], problem: 'tooNarrow' });
    expect(planLowFrontLabel({ ...params, nozzleSizeMm: 0.6 }).plates).toEqual([]);
  });
});
