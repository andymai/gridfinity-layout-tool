import { describe, expect, it } from 'vitest';
import type { Cutout } from '@/shared/types/bin';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import { TOOL_FAMILIES } from './catalog';
import { generateToolSet, shiftCutout } from './generateToolSet';
import { MAX_LINKED_SETS, compactToolSets, expandLinkedSets } from './linkedSets';

const hexKeys: ToolSetSpec = {
  family: 'hexKey',
  units: 'metric',
  sizes: ['2', '3', '4'],
  style: 'flat',
  clearanceMm: 0.4,
  labelSizeMm: 5,
  fingerChannel: true,
};
const wrenches: ToolSetSpec = { ...hexKeys, family: 'combinationWrench', sizes: ['8', '10', '13'] };

const box = (id: string, zIndex: number): Cutout => ({
  id,
  shape: 'rectangle',
  x: 1,
  y: 1,
  width: 10,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  zIndex,
});

interface Placing {
  readonly id: string;
  readonly spec: ToolSetSpec;
  readonly dx: number;
  readonly dy: number;
  readonly ids?: (count: number) => string;
  readonly maxWidthMm?: number;
  readonly cellMm?: { readonly width: number; readonly depth: number };
}

/** Parts as Add a tool set writes them, on top of `before`. */
function withSet(before: readonly Cutout[], placing: Placing): Cutout[] {
  let count = 0;
  const made = generateToolSet(placing.spec, TOOL_FAMILIES[placing.spec.family], {
    setId: placing.id,
    idFor: () => {
      count += 1;
      return placing.ids?.(count) ?? `${placing.id}-${count}`;
    },
    names: { pocket: (size) => `${size} mm tool`, channel: 'Finger channel' },
    ...(placing.maxWidthMm === undefined ? {} : { maxWidthMm: placing.maxWidthMm }),
    ...(placing.cellMm === undefined ? {} : { cellMm: placing.cellMm }),
  });
  if (!made) throw new Error('expected a set');
  let cutouts = [...before];
  for (const part of made.cutouts) {
    const top = cutouts.reduce((max, cutout) => Math.max(max, cutout.zIndex ?? 0), -1);
    cutouts = [...cutouts, { ...shiftCutout(part, placing.dx, placing.dy), zIndex: top + 1 }];
  }
  return cutouts;
}

const design = (cutouts: Cutout[], recipes: Record<string, ToolSetSpec>): object => ({
  width: 4,
  cutouts,
  cutoutToolSets: recipes,
});

const first: Placing = { id: 'S', spec: hexKeys, dx: 12.5, dy: 7.25, maxWidthMm: 246 };

function compacted(params: object): NonNullable<ReturnType<typeof compactToolSets>> {
  const compact = compactToolSets(params);
  if (compact === null) throw new Error('expected a compact form');
  return compact;
}

describe('compactToolSets', () => {
  it('takes the parts of a set out and gives its place', () => {
    const whole = design(withSet([box('a', 0)], first), { S: hexKeys });
    const compact = compacted(whole);
    expect(compact.params.cutouts).toEqual([box('a', 0)]);
    expect(compact.sets).toEqual([
      {
        id: 'S',
        at: 1,
        dx: 12.5,
        dy: 7.25,
        z: 1,
        bed: 246,
        pocket: '{size} mm tool',
        channel: 'Finger channel',
        ids: null,
      },
    ]);
    expect(expandLinkedSets(compact.params, compact.sets)).toEqual(whole);
  });

  it('is much smaller than the design', () => {
    const whole = design(withSet([], { ...first, spec: wrenches }), { S: wrenches });
    const compact = compacted(whole);
    const size = JSON.stringify([compact.params, compact.sets]).length;
    expect(size * 10).toBeLessThan(JSON.stringify(whole).length);
  });

  it('keeps two sets and a pocket between them in their places', () => {
    const one = withSet([box('a', 0)], first);
    const two = withSet([...one, box('b', 40)], { id: 'T', spec: wrenches, dx: 0, dy: 90 });
    const whole = design(two, { S: hexKeys, T: wrenches });
    const compact = compacted(whole);
    expect(compact.params.cutouts).toEqual([box('a', 0), box('b', 40)]);
    expect(compact.sets.map((set) => [set.id, set.bed])).toEqual([
      ['S', 246],
      ['T', 246],
    ]);
    expect(expandLinkedSets(compact.params, compact.sets)).toEqual(whole);
  });

  it('holds the part ids that do not come from the set id', () => {
    const ids = (count: number): string => `part_${count * 7}`;
    const whole = design(withSet([], { ...first, ids }), { S: hexKeys });
    const compact = compacted(whole);
    expect(compact.sets[0]?.ids?.slice(0, 2)).toEqual(['part_7', 'part_14']);
    expect(expandLinkedSets(compact.params, compact.sets)).toEqual(whole);
  });

  it('finds a set that was laid out with no bed limit', () => {
    const wide: ToolSetSpec = { ...wrenches, sizes: ['8', '10', '13', '17', '19', '22', '24'] };
    const narrow = withSet([], { id: 'S', spec: wide, dx: 0, dy: 0, maxWidthMm: 246 });
    const free = withSet([], { id: 'S', spec: wide, dx: 0, dy: 0 });
    const compact = compacted(design(free, { S: wide }));
    expect(compact.sets[0]?.bed).toBe(JSON.stringify(narrow) === JSON.stringify(free) ? 246 : null);
    expect(expandLinkedSets(compact.params, compact.sets)?.cutouts).toEqual(free);
  });

  it.each([
    [
      'a part that the user changed',
      (parts: Cutout[]) => parts.map((part, i) => (i === 0 ? { ...part, cutDepth: 9 } : part)),
    ],
    ['a part that the user removed', (parts: Cutout[]) => parts.slice(1)],
    [
      'a pocket of the user between the parts',
      (parts: Cutout[]) => [...parts.slice(0, 2), box('mid', 90), ...parts.slice(2)],
    ],
  ])('leaves a set with %s as it is', (_name, edit) => {
    expect(compactToolSets(design(edit(withSet([], first)), { S: hexKeys }))).toBeNull();
  });

  it('gives the same design back for a set at any offset, or leaves the set as it is', () => {
    let short = 0;
    for (let i = 0; i < 40; i += 1) {
      const fine = { ...first, dx: (i * 7.123457) % 50, dy: (i * 3.004987) % 30 };
      const whole = design(withSet([], fine), { S: hexKeys });
      const compact = compactToolSets(whole);
      if (compact === null) continue;
      short += 1;
      expect(expandLinkedSets(compact.params, compact.sets)).toEqual(whole);
    }
    expect(short).toBeGreaterThan(0);
  });

  it('leaves a set with a size that the catalog does not hold as it is', () => {
    const odd = { ...hexKeys, sizes: ['2', '3', '99'] };
    const parts = withSet([], { ...first, spec: odd });
    expect(parts.some((part) => part.toolSetPart === 'pocket:3')).toBe(true);
    expect(compactToolSets(design(parts, { S: odd }))).toBeNull();
  });

  describe('a set of batteries on a grid of another size', () => {
    const cells: ToolSetSpec = {
      ...hexKeys,
      family: 'roundCell',
      sizes: Array.from({ length: 10 }, () => 'AA'),
      fingerChannel: false,
    };
    const on = (width: number, depth: number, grid: object): object => ({
      ...design(withSet([], { ...first, spec: cells, cellMm: { width, depth } }), { S: cells }),
      ...grid,
    });

    it('is laid out again by the grid unit of the design', () => {
      expect(on(30, 30, {})).not.toEqual(on(42, 42, {}));
      for (const [width, depth, grid] of [
        [30, 30, { gridUnitMm: 30 }],
        [42, 22, { gridUnitMm: 42, gridUnitMmY: 22 }],
      ] as const) {
        const params = on(width, depth, grid);
        const { params: compact, sets } = compacted(params);
        expect(expandLinkedSets(compact, sets)).toEqual(params);
      }
    });

    it('takes the standard grid for a unit that no design has', () => {
      for (const gridUnitMm of [0, -5, 1e9, NaN, '30', null, undefined]) {
        expect(compacted(on(42, 42, { gridUnitMm })).sets).toHaveLength(1);
      }
    });
  });

  it('gives null for a design with no tool set', () => {
    expect(compactToolSets(design([box('a', 0)], {}))).toBeNull();
    expect(compactToolSets({ width: 2 })).toBeNull();
  });
});

describe('expandLinkedSets', () => {
  const whole = design(withSet([box('a', 0)], first), { S: hexKeys });
  const compact = compacted(whole);
  const [set] = compact.sets;

  it.each([
    ['a set with no recipe in the design', [{ ...set, id: 'other' }]],
    ['a place past the end of the list', [{ ...set, at: 5 }]],
    ['the same set twice', [set, set]],
    ['an offset that is not a number', [{ ...set, dx: 'far' }]],
    ['an offset past any bin', [{ ...set, dy: 1e9 }]],
    ['a part id with other characters', [{ ...set, ids: ['<script>'] }]],
    ['fewer part ids than parts', [{ ...set, ids: ['one', 'two'] }]],
    ['the same part id twice', [{ ...set, ids: Array.from({ length: 7 }, () => 'same') }]],
    ['a name that is too long', [{ ...set, pocket: 'x'.repeat(200) }]],
    ['sets that are not a list', { 0: set }],
  ])('refuses %s', (_name, sets) => {
    expect(expandLinkedSets(compact.params, sets)).toBeNull();
  });

  it.each([
    ['more sizes than a set holds', { sizes: Array.from({ length: 31 }, (_, i) => String(i)) }],
    ['an unknown family', { family: 'hammer' }],
    ['a clearance past the limit', { clearanceMm: 50 }],
    ['a label size that is not a number', { labelSizeMm: Number.NaN }],
    ['sizes that the catalog does not hold', { sizes: ['99'] }],
  ])('refuses a recipe with %s', (_name, change) => {
    const params = { ...compact.params, cutoutToolSets: { S: { ...hexKeys, ...change } } };
    expect(expandLinkedSets(params, compact.sets)).toBeNull();
  });

  it('refuses a part id that a cutout of the design has', () => {
    const taken = { ...compact.params, cutouts: [{ ...box('S-2', 0) }] };
    expect(expandLinkedSets(taken, compact.sets)).toBeNull();
  });

  it('refuses more sets than a link holds, and takes the most that it holds', () => {
    const many = (count: number): [object, object[]] => {
      const names = Array.from({ length: count }, (_, i) => `S${i}`);
      const recipes = Object.fromEntries(names.map((id) => [id, hexKeys]));
      return [
        { cutouts: [], cutoutToolSets: recipes },
        names.map((id, i) => ({ ...set, id, at: 0, dy: i * 60 })),
      ];
    };
    expect(expandLinkedSets(...many(MAX_LINKED_SETS))).not.toBeNull();
    expect(expandLinkedSets(...many(MAX_LINKED_SETS + 1))).toBeNull();
  });

  it('refuses a design that is not an object', () => {
    expect(expandLinkedSets(null, compact.sets)).toBeNull();
    expect(expandLinkedSets([], compact.sets)).toBeNull();
  });

  it('gives the design back as it is for an empty list of sets', () => {
    expect(expandLinkedSets(whole, [])).toEqual(whole);
  });
});
