import { describe, expect, it } from 'vitest';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams, CompartmentConfig } from '@/features/bin-designer/types';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { compartmentCavityExact } from './compartmentDimensions';
import { createUniformGrid, mergeCells } from './compartments';
import { designRules } from './designRules';
import { paramsWithStyle } from './paramWrite';

const rules = designRules({ defaults: () => ({ ...DEFAULT_BIN_PARAMS }), t: (key) => key });

const binWith = (compartments: Partial<CompartmentConfig>, more: Partial<BinParams> = {}) => ({
  ...DEFAULT_BIN_PARAMS,
  width: 3,
  depth: 2,
  height: 6,
  ...more,
  compartments: { ...DEFAULT_BIN_PARAMS.compartments, ...compartments },
});
const plain = binWith(createUniformGrid(3, 2, 1.2));
/** A 3 x 2 grid whose two left compartments of the front row are one. */
const joined = binWith({ cols: 3, rows: 2, cells: [0, 0, 1, 2, 3, 4] });

const group = (columns: [number, number], rows: [number, number]) => ({
  firstColumn: columns[0],
  lastColumn: columns[1],
  firstRow: rows[0],
  lastRow: rows[1],
});
const FRONT_LEFT = group([1, 2], [1, 1]);
const ONE_PAIR = [{ parts: 2, into: 1 }];
const TWO_PAIRS = [{ parts: 4, into: 2 }];

const prepare = (open: BinParams, input: object) =>
  prepareDesignChanges(
    { ...open },
    { summary: 'Merge', target: 'open', set: [], ...input },
    { ...rules, layoutTools: true }
  );

function preview(open: BinParams, input: object) {
  const prepared = prepare(open, input);
  if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
  const compartments = prepared.params.compartments as CompartmentConfig;
  const rows = Object.fromEntries(prepared.changes.map(({ path, from, to }) => [path, [from, to]]));
  return { compartments, params: { ...open, ...prepared.params, compartments }, rows };
}

function refusal(open: BinParams, input: object): { path: string | null; reason: string } {
  const prepared = prepare(open, input);
  if (prepared.kind !== 'refused' || prepared.data.outcome !== 'refused') {
    throw new Error('not refused');
  }
  return prepared.data;
}

const widths = (params: BinParams): number[] =>
  [...new Set(params.compartments.cells)].map((id) =>
    Number(
      compartmentCavityExact(params.compartments, id, dividedInterior(params))?.width.toFixed(1)
    )
  );

const grid = (cols: number, rows: number) => [
  { path: 'compartments.cols', value: cols },
  { path: 'compartments.rows', value: rows },
];

describe('merges of a design change', () => {
  it('merges cells of the grid as it is, and says how many became one', () => {
    const { compartments, rows } = preview(plain, { compartmentMerges: [FRONT_LEFT] });
    expect(compartments.cells).toEqual([0, 0, 1, 2, 3, 4]);
    expect(rows).toEqual({
      'compartments.count': [6, 5],
      'compartments.merged': [null, ONE_PAIR],
    });
  });

  it('moves labels, colors, floors and removed tabs as the grid editor does', () => {
    const open = binWith({
      ...plain.compartments,
      compartmentTexts: ['A', 'B', 'C', 'D', 'E', 'F'],
      compartmentColors: ['#ff0000', null, null, '#00ff00'],
      floorRaises: [null, 4, 8],
      labelTabsOff: [null, null, true],
    });
    const { compartments, rows } = preview(open, { compartmentMerges: [group([2, 3], [1, 2])] });
    expect(compartments).toEqual(mergeCells(open.compartments, [1, 2, 4, 5]));
    // A color that only follows its compartment is no change for the reader.
    expect(Object.keys(rows)).toEqual([
      'compartments.compartmentTexts',
      'compartments.floorRaises',
      'compartments.labelTabsOff',
      'compartments.count',
      'compartments.merged',
    ]);
  });

  it('merges in a new grid, with lists that count the compartments after the merges', () => {
    const { compartments } = preview(binWith({}), {
      set: [
        ...grid(3, 2),
        { path: 'compartments.compartmentTexts', value: ['Bits', 'Nuts', 'M3', 'M4', 'M5'] },
        { path: 'compartments.floorRaises', value: [0, 0, 10, 0, 0] },
      ],
      compartmentMerges: [FRONT_LEFT],
    });
    expect(compartments).toMatchObject({
      cells: [0, 0, 1, 2, 3, 4],
      compartmentTexts: ['Bits', 'Nuts', 'M3', 'M4', 'M5'],
      floorRaises: [0, 0, 10, 0, 0],
    });
  });

  it('counts the columns and rows of the sizes, and leaves each shifted divider in its place', () => {
    const compartmentSizes = { columns: [20, 35, null], rows: [null, null] };
    const apart = preview(binWith({}), { compartmentSizes });
    const [first, second, third] = widths(apart.params);
    expect([first, second]).toEqual([20, 35]);
    const { compartments, params, rows } = preview(binWith({}), {
      compartmentSizes,
      compartmentMerges: [FRONT_LEFT],
    });
    const wide = Number((first + second + compartments.thickness).toFixed(1));
    expect(widths(params)).toEqual([wide, third, first, second, third]);
    expect(rows).toMatchObject({
      'compartments.columnSizes': [expect.anything(), `20 | 35 | ${third}`],
      'compartments.count': [1, 5],
      'compartments.merged': [null, ONE_PAIR],
    });
    // The same merge in a later call, on the grid that the sizes left.
    const sized = apart.compartments.cells.slice(0, apart.compartments.cols);
    const later = preview(apart.params, {
      compartmentMerges: [group([1, sized.lastIndexOf(1) + 1], [1, 1])],
    });
    expect(widths(later.params)).toEqual(widths(params));
  });

  it('adds to the merges that are there, and changes nothing for one that is', () => {
    expect(
      preview(joined, { compartmentMerges: [FRONT_LEFT, group([2, 3], [2, 2])] }).rows
    ).toEqual({
      'compartments.count': [5, 4],
      'compartments.merged': [ONE_PAIR, TWO_PAIRS],
    });
    expect(preview(joined, { compartmentMerges: [FRONT_LEFT] }).rows).toEqual({});
  });

  it('says when a new grid or new sizes drop the merges', () => {
    const gone = [ONE_PAIR, null];
    expect(preview(joined, { set: grid(4, 2) }).rows).toEqual({
      'compartments.cols': [3, 4],
      'compartments.merged': gone,
    });
    const compartmentSizes = { columns: [20, null], rows: [null] };
    expect(preview(joined, { compartmentSizes }).rows).toMatchObject({
      'compartments.merged': gone,
    });
    // Sizes put some compartments on two cells, and nobody merged those.
    const sized = preview(plain, { compartmentSizes }).params;
    expect(preview(sized, { set: grid(2, 2) }).rows).not.toHaveProperty(['compartments.merged']);
    const even = preview(sized, { compartmentSizes: { columns: [null, null], rows: [null] } });
    expect(even.rows).not.toHaveProperty(['compartments.merged']);
  });

  it('counts a merge in a grid of one row, as the grid editor shows it', () => {
    const left = binWith({ cols: 4, rows: 1, cells: [0, 0, 1, 2] });
    expect(preview(left, { compartmentMerges: [group([3, 4], [1, 1])] }).rows).toEqual({
      'compartments.count': [3, 2],
      'compartments.merged': [ONE_PAIR, TWO_PAIRS],
    });
    const compartmentSizes = { columns: [20, null], rows: [null] };
    expect(preview(left, { compartmentSizes }).rows).toMatchObject({
      'compartments.merged': [ONE_PAIR, null],
    });
  });

  it('says that the old merges go also where as many new ones come', () => {
    const merges = (compartmentMerges: object[], input: object = { set: grid(4, 2) }) => {
      const prepared = prepare(joined, { ...input, compartmentMerges });
      if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
      return prepared.changes
        .filter(({ path }) => path.startsWith('compartments.merge'))
        .map(({ from, to }) => [from, to]);
    };
    expect(merges([group([3, 4], [2, 2])])).toEqual([
      [ONE_PAIR, null],
      [null, ONE_PAIR],
    ]);
    expect(merges([FRONT_LEFT])).toEqual([]);
    const compartmentSizes = { columns: [20, 35, null], rows: [null, null] };
    expect(merges([FRONT_LEFT], { compartmentSizes })).toEqual([]);
    expect(merges([FRONT_LEFT, group([3, 4], [2, 2])])).toEqual([[ONE_PAIR, TWO_PAIRS]]);
    // Other counts tell the two apart, so one row says it.
    expect(merges([group([2, 4], [2, 2])])).toEqual([[ONE_PAIR, [{ parts: 3, into: 1 }]]]);
  });

  it('counts merges of another size apart, the largest first', () => {
    const { rows } = preview(joined, {
      set: grid(4, 3),
      compartmentMerges: [group([3, 4], [3, 3]), group([1, 2], [1, 3]), group([3, 4], [1, 1])],
    });
    expect(rows['compartments.merged']).toEqual([
      ONE_PAIR,
      [
        { parts: 6, into: 1 },
        { parts: 4, into: 2 },
      ],
    ]);
  });

  it('makes leftover space of a Bento bin a compartment of its own', () => {
    const open = binWith({
      cols: 3,
      rows: 1,
      cells: [0, 1, 1],
      mergeBackground: true,
      backgroundIds: [1],
      drawnUnitCells: [0],
    });
    const { compartments } = preview(open, { compartmentMerges: [group([1, 3], [1, 1])] });
    expect(compartments).toEqual({
      cols: 3,
      rows: 1,
      cells: [0, 0, 0],
      thickness: open.compartments.thickness,
      mergeBackground: true,
    });
  });

  it('names the whole group for one that cuts through a merged compartment', () => {
    const { path, reason } = refusal(joined, { compartmentMerges: [group([2, 3], [1, 2])] });
    expect(path).toBe('compartmentMerges.0');
    expect(reason).toContain('columns 1 to 3 and rows 1 to 2');
    const whole = preview(joined, { compartmentMerges: [group([1, 3], [1, 2])] });
    expect(whole.compartments.cells).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it.each([
    [
      'past the columns',
      [group([3, 4], [1, 1])],
      'compartmentMerges.0',
      'last column here is 3 and the last row is 2',
    ],
    [
      'past the rows',
      [group([1, 1], [2, 3])],
      'compartmentMerges.0',
      'last column here is 3 and the last row is 2',
    ],
    ['backward', [group([2, 1], [1, 1])], 'compartmentMerges.0', 'the same or higher'],
    ['of one cell', [group([2, 2], [1, 1])], 'compartmentMerges.0', 'two or more'],
    [
      'on another',
      [FRONT_LEFT, group([2, 2], [1, 2])],
      'compartmentMerges.1',
      'compartmentMerges.0',
    ],
  ])('refuses a group %s', (_name, compartmentMerges, path, words) => {
    const refused = refusal(plain, { compartmentMerges });
    expect(refused).toEqual({ outcome: 'refused', path, reason: expect.stringContaining(words) });
  });

  it.each([
    ['a solid bin', paramsWithStyle(plain, 'solid')],
    ['a slotted bin', paramsWithStyle(plain, 'slotted')],
    [
      'a custom shape',
      {
        ...plain,
        cellMask: { cols: 6, rows: 4, cells: Array.from({ length: 24 }, (_, i) => (i ? 1 : 0)) },
      },
    ],
    ['only a base', { ...plain, base: { ...plain.base, tile: true } }],
  ])('refuses merges in %s', (_name, open) => {
    expect(refusal(open, { compartmentMerges: [FRONT_LEFT] }).path).toBe('compartmentMerges');
  });
});

describe('lists by compartment beside a new grid', () => {
  it.each([
    ['a grid', { set: grid(3, 1) }],
    ['sizes', { set: [], compartmentSizes: { columns: [20, null, null], rows: [null] } }],
    ['merges', { set: grid(3, 2), compartmentMerges: [group([1, 3], [2, 2]), FRONT_LEFT] }],
  ])('puts floor raises, captions and removed tabs on the compartments of %s', (_name, input) => {
    const lists = {
      floorRaises: [0, 12],
      compartmentTexts: ['A', 'B'],
      labelTabsOff: [null, true],
    };
    const { compartments, rows } = preview(joined, {
      ...input,
      set: [
        ...Object.entries(lists).map(([key, value]) => ({ path: `compartments.${key}`, value })),
        ...input.set,
      ],
    });
    expect(compartments).toMatchObject(lists);
    expect(rows).toMatchObject({ 'compartments.floorRaises': [undefined, [0, 12]] });
  });

  it('does not hold the new entries to the kinds of the old ones', () => {
    const open = binWith({
      ...plain.compartments,
      floorRaises: [3, null],
      labelTabsOff: [true, null],
    });
    const { compartments } = preview(open, {
      set: [
        { path: 'compartments.floorRaises', value: [null, 12, null] },
        { path: 'compartments.labelTabsOff', value: [null, true] },
      ],
      compartmentMerges: [FRONT_LEFT],
    });
    expect(compartments).toMatchObject({
      floorRaises: [null, 12, null],
      labelTabsOff: [null, true],
    });
  });

  it.each([
    ['floorRaises', ['4']],
    ['floorRaises', [true]],
    ['floorRaises', 4],
    ['labelTabsOff', [1]],
    ['compartmentTexts', [1]],
    ['compartmentTexts', { 0: 'A' }],
  ])('refuses %s of another kind: %j', (field, value) => {
    const open = binWith({
      ...plain.compartments,
      floorRaises: [3],
      labelTabsOff: [true],
      compartmentTexts: ['A'],
    });
    const set = [{ path: `compartments.${field}`, value }];
    expect(refusal(open, { set, compartmentMerges: [FRONT_LEFT] }).path).toMatch(/^compartments/);
  });

  it('takes no more entries than there are compartments', () => {
    const set = [...grid(2, 1), { path: 'compartments.floorRaises', value: [1, 2, 3] }];
    expect(refusal(joined, { set })).toMatchObject({
      path: 'compartments.floorRaises',
      reason: expect.stringContaining('2 at most'),
    });
  });

  it('refuses one entry by its old id where the merges move it', () => {
    const labeled = binWith({ ...plain.compartments, compartmentTexts: ['A', 'B', 'C'] });
    const set = [{ path: 'compartments.compartmentTexts.2', value: 'New' }];
    const { path, reason } = refusal(labeled, { set, compartmentMerges: [FRONT_LEFT] });
    expect(path).toBe(set[0].path);
    expect(reason).toContain('second call');
  });

  it('points a raw cell list at the merges', () => {
    const set = [{ path: 'compartments.cells', value: [0, 0, 1, 2, 3, 4] }];
    expect(refusal(plain, { set }).reason).toContain('compartmentMerges');
  });
});
