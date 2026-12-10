import { describe, expect, it } from 'vitest';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import { heightUnits } from '@/core/types';
import type { Layout } from '@/core/types';
import { footprintsOverlap } from '@/shared/utils/collision';
import { findFirstFit } from '@/shared/utils/findFirstFit';
import { findUnevenlySupported, resolveRestingStack } from '@/shared/utils/restingStack';
import { insideDrawer } from '@/shared/utils/validationPlacement';
import { buildPlanLayout, placePlanBins } from './buildPlanLayout';
import type { PlanArrangement, PlannedBin, PlanResult } from './buildPlanLayout';
import { PLAN_LIMITS, planInput } from './planInput';
import type { PlanInput } from './planInput';
import { timeBudget } from '@/test/timeBudget';

function build(input: PlanInput, arrangement?: PlanArrangement): PlanResult {
  const built = buildPlanLayout(input, arrangement);
  if (!isOk(built)) throw new Error(JSON.stringify(built.error));
  return built.value;
}

/** Problems with a category's bins as one block: rows of one depth, flush, from one left edge. */
function blockProblems(bins: readonly PlannedBin[]): string[] {
  const problems: string[] = [];
  const left = Math.min(...bins.map((b) => b.x));
  const rows = [...new Set(bins.map((b) => b.y))].sort((a, b) => a - b);
  let next = rows[0];
  for (const y of rows) {
    const row = bins.filter((b) => b.y === y).sort((a, b) => a.x - b.x);
    if (y !== next) problems.push(`the row at y ${y} is not flush with the row in front`);
    if (new Set(row.map((b) => b.depth)).size > 1) problems.push(`the row at y ${y} mixes depths`);
    let x = left;
    for (const b of row) {
      if (b.x !== x) problems.push(`a gap before ${b.label} at y ${y}`);
      x = b.x + b.width;
    }
    next = y + row[0].depth;
  }
  return problems;
}

const RANK = { everyday: 0, occasional: 2 } as const;

/**
 * Pairs of a category where a less-used bin is not wholly behind a more-used
 * one, or, `strict` off, where it sits wholly in front of it.
 */
function tierProblems(input: PlanInput, bins: readonly PlannedBin[], strict = true): string[] {
  const rank = (b: PlannedBin): number => {
    const use = input.bins.find((p) => p.label === b.label)?.use;
    return use === undefined ? 1 : RANK[use];
  };
  const wrong = (more: PlannedBin, less: PlannedBin): boolean =>
    strict ? more.y + more.depth > less.y : less.y + less.depth <= more.y;
  return bins.flatMap((a) =>
    bins
      .filter((b) => rank(a) < rank(b) && wrong(a, b))
      .map((b) => `${b.label} is out of order with ${a.label}`)
  );
}

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A plan from a seed: some roomy, some crowded, some in half units, some with a second layer. */
function generated(seed: number): PlanInput {
  const next = random(seed);
  const pick = (n: number): number => Math.floor(next() * n);
  const unit = next() < 0.25 ? 0.5 : 1;
  const categories = Array.from({ length: 1 + pick(4) }, (_, i) => `Group ${i + 1}`);
  const bins = Array.from({ length: 2 + pick(8) }, (_, i) => ({
    label: `Bin ${i + 1}`,
    width: unit * (1 + pick(unit === 1 ? 3 : 5)),
    depth: unit * (1 + pick(unit === 1 ? 4 : 7)),
    height: 2 + pick(7),
    category: categories[pick(categories.length)],
    count: 1 + pick(3),
    ...(next() < 0.6
      ? { use: next() < 0.5 ? ('everyday' as const) : ('occasional' as const) }
      : {}),
  }));
  const upper =
    next() < 0.3
      ? [
          { label: 'Lid', width: 1, depth: 1, height: 2, category: categories[0], layer: 2 },
          { label: 'Tray', width: 2, depth: 1 + pick(2), height: 2 + pick(9), layer: 2 },
        ]
      : [];
  return planInput.parse({
    grid: {
      width: 4 + pick(10) + (unit === 0.5 ? 0.5 * pick(2) : 0),
      depth: 4 + pick(8),
      height: 12,
    },
    categories,
    bins: [...bins, ...upper],
  });
}

const plans = Array.from({ length: 200 }, (_, i) => generated(i + 1));
const binCount = (input: PlanInput): number =>
  input.bins.reduce((sum, bin) => sum + (bin.count ?? 1), 0);
const roomy = (input: PlanInput): boolean =>
  input.bins.reduce((sum, b) => sum + b.width * b.depth * (b.count ?? 1), 0) <=
  0.4 * (input.grid?.width ?? 0) * (input.grid?.depth ?? 0);

describe('zones across generated plans', () => {
  it('never overlaps, stays in the drawer on half steps, and places or stashes each bin', () => {
    for (const input of plans) {
      const { layout, placed, stashed } = build(input);
      expect(placed.length + stashed.length).toBe(binCount(input));
      for (const [i, a] of placed.entries()) {
        expect(insideDrawer(a as never, layout).valid).toBe(true);
        expect([a.x, a.y, a.width, a.depth].every((v) => Number.isInteger(v * 2))).toBe(true);
        for (const b of placed.slice(i + 1)) {
          if (a.layer === b.layer) expect(footprintsOverlap(a, b)).toBe(false);
        }
      }
    }
  });

  it('rests each upper bin fully and evenly on bins, under the drawer, and names true stash reasons', () => {
    for (const input of plans) {
      const { layout, stashed, half } = build(input);
      const stack = resolveRestingStack(layout.bins, layout.layers);
      const uneven = findUnevenlySupported(layout.bins, stack);
      const floor = layout.layers[0].id;
      for (const bin of layout.bins) {
        if (bin.layerId === floor || bin.layerId === STAGING_ID) continue;
        expect(stack.bins.get(bin.id)?.restsOn.length, bin.label).toBeGreaterThan(0);
        expect(uneven.has(bin.id), bin.label).toBe(false);
        expect(stack.bins.get(bin.id)?.stackTop).toBeLessThanOrEqual(layout.drawer.height);
      }
      // Support aside: "no-support" has a spot, "stack-too-tall" has one only in a
      // drawer with no top, and "no-room" has none.
      const staged = layout.bins.filter((bin) => bin.layerId === STAGING_ID);
      for (const [i, entry] of stashed.entries()) {
        if (entry.layer === 1 || entry.reason === 'too-tall') continue;
        const { width, depth, height } = staged[i];
        const on = layout.layers[entry.layer - 1].id;
        const spotIn = (drawer: typeof layout) =>
          findFirstFit(drawer, on, width, depth, heightUnits(height), { step: half ? 0.5 : 1 });
        const open = { ...layout.drawer, height: heightUnits(Number.MAX_SAFE_INTEGER) };
        const expected =
          spotIn(layout) !== null
            ? 'no-support'
            : spotIn({ ...layout, drawer: open }) !== null
              ? 'stack-too-tall'
              : 'no-room';
        expect(entry.reason, entry.label).toBe(expected);
      }
    }
  });

  it('gives each category that fits one block of straight, flush rows', () => {
    let checked = 0;
    for (const input of plans) {
      const { placed, splits, arrangement } = build(input);
      if (arrangement === 'largest-first') continue;
      for (const category of input.categories ?? []) {
        if (splits.some((s) => s.category === category && s.layer === 1)) continue;
        const bins = placed.filter((b) => b.category === category && b.layer === 1);
        if (bins.length === 0) continue;
        expect(blockProblems(bins), `${category} of ${JSON.stringify(input)}`).toEqual([]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(300);
  });

  // Gathering the free space may put a less-used bin beside a more-used one,
  // never in front of it; v3 keeps them in separate rows.
  it.each([
    ['zones', false],
    ['zones-v3', true],
  ] as const)(
    'puts no less-used bin in front of a more-used one, %s, where there is room',
    (arrangement, strict) => {
      const spacious = plans.filter(roomy);
      expect(spacious.length).toBeGreaterThan(30);
      for (const input of spacious) {
        const result = build(input, arrangement);
        expect(result.arrangement).toBe(arrangement);
        expect(result.splits.filter((s) => s.layer === 1)).toEqual([]);
        expect(result.stashed.filter((s) => s.layer === 1)).toEqual([]);
        for (const category of input.categories ?? []) {
          const bins = result.placed.filter((b) => b.category === category && b.layer === 1);
          expect(tierProblems(input, bins, strict), JSON.stringify(input)).toEqual([]);
        }
      }
    }
  );

  it('never stashes more bins than v3 zones or largest first', () => {
    // Three 1 x 3 bins in one row-up leave no room for the 3 x 3 bin.
    const tight = planInput.parse({
      grid: { width: 5, depth: 5 },
      bins: [
        { label: 'Thin', width: 1, depth: 3, height: 3, count: 3 },
        { label: 'Wide', width: 3, depth: 3, height: 3 },
      ],
    });
    expect(build(tight).stashed).toEqual([]);
    for (const input of plans) {
      const stashed = build(input).stashed.length;
      expect(stashed).toBeLessThanOrEqual(build(input, 'zones-v3').stashed.length);
      expect(stashed).toBeLessThanOrEqual(build(input, 'largest-first').stashed.length);
    }
  });

  it('leaves the free space in fewer and more compact areas than v3', () => {
    const total = (arrangement: PlanArrangement) => {
      const spaces = plans.map((input) => freeSpace(build(input, arrangement)));
      return {
        regions: spaces.reduce((sum, s) => sum + s.regions, 0),
        split: spaces.filter((s) => s.regions > 1).length,
        compactness: spaces.reduce((sum, s) => sum + s.compactness, 0),
      };
    };
    const [zones, v3] = [total('zones'), total('zones-v3')];
    expect(zones.regions).toBeLessThan(v3.regions);
    expect(zones.split).toBeLessThan(v3.split);
    expect(zones.compactness).toBeGreaterThan(v3.compactness);
  });

  it('gives the same layout for the same input', () => {
    for (const input of plans.slice(0, 40)) {
      const again = planInput.parse(JSON.parse(JSON.stringify(input)));
      expect(JSON.stringify(build(again))).toBe(JSON.stringify(build(input)));
    }
  });

  it('builds plans without the new fields, in both arrangements', () => {
    for (const input of plans.slice(0, 40)) {
      const old = planInput.parse({
        ...input,
        bins: input.bins.map(({ use: _use, ...bin }) => bin),
      });
      for (const arrangement of ['zones', 'zones-v3', 'largest-first'] as const) {
        const { placed, stashed } = build(old, arrangement);
        expect(placed.length + stashed.length).toBe(binCount(old));
      }
    }
  });
});

const stationery = planInput.parse({
  title: 'Stationery',
  grid: { width: 10, depth: 8, height: 12 },
  categories: ['Writing', 'Cutting & tape', 'Small parts'],
  bins: [
    { label: 'Pens', width: 2, depth: 4, height: 3, category: 'Writing' },
    { label: 'Pencils', width: 2, depth: 4, height: 3, category: 'Writing' },
    { label: 'Highlighters', width: 2, depth: 4, height: 3, category: 'Writing' },
    { label: 'Markers', width: 3, depth: 4, height: 3, category: 'Writing' },
    { label: 'Scissors', width: 2, depth: 5, height: 3, category: 'Cutting & tape' },
    { label: 'Stapler', width: 2, depth: 4, height: 6, category: 'Cutting & tape' },
    { label: 'Tape', width: 2, depth: 2, height: 6, category: 'Cutting & tape' },
    { label: 'Paper clips', width: 1, depth: 1, height: 3, category: 'Small parts' },
    { label: 'Push pins', width: 1, depth: 1, height: 3, category: 'Small parts' },
    { label: 'Binder clips', width: 1, depth: 2, height: 3, category: 'Small parts' },
    { label: 'Erasers', width: 1, depth: 2, height: 3, category: 'Small parts' },
  ],
});

/** The drawer from above, back row first, a letter for each bin's first letter. */
function picture(result: PlanResult): string[] {
  const { width, depth } = result.layout.drawer;
  const rows = Array.from({ length: depth }, () => Array.from({ length: width }, () => '.'));
  for (const b of result.placed) {
    for (let y = b.y; y < b.y + b.depth; y++) {
      for (let x = b.x; x < b.x + b.width; x++) rows[y][x] = b.label[0];
    }
  }
  return rows.map((row) => row.join('')).reverse();
}

/** The free cells on layer 1: separate areas, and the share in the largest free rectangle. */
function freeSpace(result: PlanResult): { regions: number; compactness: number } {
  const step = result.half ? 0.5 : 1;
  const cols = Math.round(result.layout.drawer.width / step);
  const rows = Math.round(result.layout.drawer.depth / step);
  const free = new Uint8Array(cols * rows).fill(1);
  for (const b of result.placed.filter((p) => p.layer === 1)) {
    for (let y = b.y / step; y < (b.y + b.depth) / step; y++) {
      for (let x = b.x / step; x < (b.x + b.width) / step; x++) free[y * cols + x] = 0;
    }
  }
  const seen = new Uint8Array(cols * rows);
  let regions = 0;
  for (let start = 0; start < cols * rows; start++) {
    if (!free[start] || seen[start]) continue;
    regions++;
    const queue = [start];
    seen[start] = 1;
    for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
      const [x, y] = [at % cols, Math.floor(at / cols)];
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        const next = ny * cols + nx;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || !free[next] || seen[next]) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
  }
  let largest = 0;
  for (let y0 = 0; y0 < rows; y0++) {
    for (let x0 = 0; x0 < cols; x0++) {
      let width = cols - x0;
      for (let y = y0; y < rows && width > 0; y++) {
        let w = 0;
        while (w < width && free[y * cols + x0 + w]) w++;
        width = w;
        largest = Math.max(largest, width * (y - y0 + 1));
      }
    }
  }
  const cells = free.reduce((sum, f) => sum + f, 0);
  return { regions, compactness: cells === 0 ? 1 : largest / cells };
}

describe('a stationery drawer', () => {
  it('reads as organized: a block for each category, short bins in front, free space together', () => {
    const result = build(stationery);
    expect(result.stashed).toEqual([]);
    expect(result.splits).toEqual([]);
    expect(picture(result)).toEqual([
      'SSSSTT....',
      'SSSSTT....',
      'SSSSS....E',
      'SSSSS....E',
      'PPPPHHMMMB',
      'PPPPHHMMMB',
      'PPPPHHMMMP',
      'PPPPHHMMMP',
    ]);
    for (const category of stationery.categories ?? []) {
      expect(blockProblems(result.placed.filter((b) => b.category === category))).toEqual([]);
    }
    expect(freeSpace(result)).toEqual({ regions: 1, compactness: 0.75 });
  });

  it('keeps everyday bins in front, and gathers the free space in one area', () => {
    const use: Record<string, 'everyday' | 'occasional'> = {
      Pens: 'everyday',
      Pencils: 'everyday',
      Markers: 'occasional',
      Scissors: 'everyday',
      Tape: 'everyday',
      Stapler: 'occasional',
      'Paper clips': 'everyday',
      'Binder clips': 'occasional',
    };
    const tagged = planInput.parse({
      ...stationery,
      bins: stationery.bins.map((bin) => ({ ...bin, use: use[bin.label] })),
    });
    const result = build(tagged);
    expect(result.stashed).toEqual([]);
    expect(picture(result)).toEqual([
      'SSSS......',
      'SSSS......',
      'SSSSSTT..B',
      'SSSSSTT..B',
      'PPPPHHMMME',
      'PPPPHHMMME',
      'PPPPHHMMMP',
      'PPPPHHMMMP',
    ]);
    expect(freeSpace(result)).toEqual({ regions: 1, compactness: 0.75 });
    for (const category of tagged.categories ?? []) {
      const bins = result.placed.filter((b) => b.category === category);
      expect(tierProblems(tagged, bins, false)).toEqual([]);
      expect(blockProblems(bins)).toEqual([]);
    }
    // A v3 link opens the layout that its answer drew.
    const v3 = build(tagged, 'zones-v3');
    expect(picture(v3)).toEqual([
      'BB...HHMMM',
      'PPEE.HHMMM',
      'SSSS.HHMMM',
      'SSSS.HHMMM',
      'TT...PPPP.',
      'TT...PPPP.',
      'SSSSSPPPP.',
      'SSSSSPPPP.',
    ]);
    expect(freeSpace(v3).regions).toBe(2);
  });

  it.each([
    ['zones', ['......', '......', '......', '......', 'RR....', 'DD....']],
    ['zones-v3', ['RR....', '......', '......', '......', '......', 'DD....']],
  ] as const)('puts a category of occasional bins behind, %s', (arrangement, expected) => {
    const bin = { width: 1, depth: 1, height: 3, count: 2 };
    const result = build(
      planInput.parse({
        grid: { width: 6, depth: 6 },
        categories: ['Daily', 'Rare'],
        bins: [
          { ...bin, label: 'Daily', category: 'Daily', use: 'everyday' },
          { ...bin, label: 'Rare', category: 'Rare', use: 'occasional' },
        ],
      }),
      arrangement
    );
    expect(picture(result)).toEqual(expected);
  });

  it('rests a category of occasional bins on the layer below', () => {
    const result = build(
      planInput.parse({
        grid: { width: 4, depth: 5, height: 12 },
        categories: ['A', 'B'],
        bins: [
          { label: 'F0', width: 1, depth: 1, height: 4, category: 'A', use: 'everyday' },
          { label: 'F1', width: 3, depth: 1, height: 3, category: 'B', use: 'occasional' },
          {
            label: 'U2',
            width: 3,
            depth: 1,
            height: 2,
            category: 'A',
            use: 'occasional',
            layer: 2,
          },
        ],
      })
    );
    expect(result.arrangement).toBe('zones');
    expect(result.stashed).toEqual([]);
  });

  it('fits the blocks to a shaped drawer', () => {
    const empty = build(planInput.parse({ ...stationery, bins: [] })).layout;
    // The back-right 4 x 4 corner of the drawer is cut away.
    const shaped: Layout = {
      ...empty,
      drawer: {
        ...empty.drawer,
        outline: {
          vertices: [
            { x: 0, y: 0 },
            { x: 420, y: 0 },
            { x: 420, y: 168 },
            { x: 252, y: 168 },
            { x: 252, y: 336 },
            { x: 0, y: 336 },
          ],
        },
      },
    };
    const result = placePlanBins(shaped, stationery.bins, false, 'zones');
    expect(result.placed.length + result.stashed.length).toBe(binCount(stationery));
    expect(result.placed.length).toBeGreaterThan(8);
    for (const bin of result.placed) {
      expect(insideDrawer(bin as never, shaped).valid, bin.label).toBe(true);
    }
    for (const category of stationery.categories ?? []) {
      if (result.splits.some((s) => s.category === category)) continue;
      expect(blockProblems(result.placed.filter((b) => b.category === category))).toEqual([]);
    }
  });
});

const halfStep = (i: number, mod: number): number => 0.5 * (1 + ((i * 7) % mod));
const tagOf = (i: number): 'everyday' | 'occasional' | undefined =>
  i % 3 === 0 ? 'everyday' : i % 3 === 1 ? 'occasional' : undefined;
const largest = { width: CONSTRAINTS.GRID_MAX, depth: CONSTRAINTS.GRID_MAX, height: 50 };

/** Plans at the input limits, with bins of many half-unit sizes. */
const atTheLimits = {
  'one category': {
    grid: largest,
    bins: Array.from({ length: PLAN_LIMITS.BINS_MAX }, (_, i) => ({
      label: `Bin ${i}`,
      width: halfStep(i, 59),
      depth: halfStep(i + 13, 61),
      height: 2 + (i % 40),
      use: tagOf(i),
    })),
  },
  'every category': {
    grid: largest,
    categories: Array.from({ length: PLAN_LIMITS.CATEGORIES_MAX }, (_, i) => `Group ${i}`),
    bins: Array.from({ length: PLAN_LIMITS.BINS_MAX }, (_, i) => ({
      label: `Bin ${i}`,
      width: halfStep(i, 23),
      depth: halfStep(i + 3, 29),
      height: 2 + (i % 40),
      category: `Group ${i % PLAN_LIMITS.CATEGORIES_MAX}`,
      use: tagOf(i),
    })),
  },
  'a busy second layer': {
    grid: largest,
    categories: Array.from({ length: PLAN_LIMITS.CATEGORIES_MAX }, (_, i) => `Group ${i}`),
    bins: [
      ...Array.from({ length: 20 }, (_, i) => ({
        label: `Floor ${i}`,
        width: 8 + (i % 5),
        depth: 8 + ((i * 3) % 5),
        height: 3,
        category: `Group ${i}`,
      })),
      ...Array.from({ length: 39 }, (_, i) => ({
        label: `Top ${i}`,
        width: 1 + (i % 4),
        depth: 1 + ((i + 1) % 4),
        height: 2 + (i % 5),
        category: `Group ${i % PLAN_LIMITS.CATEGORIES_MAX}`,
        layer: 2,
      })),
      { label: 'Lid', width: 49, depth: 49, height: 2, category: 'Group 0', layer: 2 },
    ],
  },
  'two busy layers': {
    grid: largest,
    categories: Array.from({ length: 9 }, (_, i) => `Group ${i}`),
    bins: Array.from({ length: PLAN_LIMITS.BINS_MAX }, (_, i) => ({
      label: `Bin ${i}`,
      width: halfStep(i, 43),
      depth: halfStep(i + 7, 13),
      height: 2 + (i % 4),
      category: `Group ${i % 9}`,
      use: tagOf(i + 1),
      layer: i < 40 ? 1 : 2,
    })),
  },
  'every layer': {
    grid: largest,
    categories: Array.from({ length: 6 }, (_, i) => `Group ${i}`),
    bins: Array.from({ length: PLAN_LIMITS.BINS_MAX }, (_, i) => ({
      label: `Bin ${i}`,
      width: halfStep(i, 17) + 2,
      depth: halfStep(i + 3, 19) + 2,
      height: 2 + (i % 3),
      category: `Group ${i % 6}`,
      layer: 1 + Math.floor(i / (PLAN_LIMITS.BINS_MAX / PLAN_LIMITS.LAYERS_MAX)),
    })),
  },
};

/** A full plan as a model writes one: 60 bins in a few sizes and categories. */
function busy(seed: number): PlanInput {
  const next = random(seed);
  const pick = (n: number): number => Math.floor(next() * n);
  const unit = next() < 0.3 ? 0.5 : 1;
  const categories = Array.from({ length: 1 + pick(8) }, (_, i) => `Group ${i}`);
  const bins: PlanInput['bins'] = [];
  for (let total = 0; total < PLAN_LIMITS.BINS_MAX;) {
    const count = Math.min(PLAN_LIMITS.BINS_MAX - total, 1 + pick(6));
    total += count;
    bins.push({
      label: `Bin ${bins.length}`,
      width: unit * (1 + pick(unit === 1 ? 4 : 8)),
      depth: unit * (1 + pick(unit === 1 ? 4 : 8)),
      height: 3 + pick(4),
      category: categories[pick(categories.length)],
      count,
      use: tagOf(pick(3)),
    });
  }
  return planInput.parse({
    grid: { width: 10 + pick(30), depth: 8 + pick(20), height: 15 },
    categories,
    bins,
  });
}

/** The plan as the budget leaves it, and the plan with no budget at all. */
function withAndWithoutBudget(input: PlanInput): [string, string] {
  const { layout, half } = build(input);
  const empty = { ...layout, bins: [] };
  return [
    JSON.stringify(placePlanBins(empty, input.bins, half, 'zones')),
    JSON.stringify(placePlanBins(empty, input.bins, half, 'zones', Infinity)),
  ];
}

describe('a bin that the plan may not turn', () => {
  const ARRANGEMENTS: readonly PlanArrangement[] = ['zones', 'zones-v3', 'largest-first'];
  const drawer = (
    grid: { width: number; depth: number },
    sizes: readonly (readonly [number, number])[],
    turn?: boolean
  ): PlanInput =>
    planInput.parse({
      grid,
      bins: sizes.map(([width, depth], i) => ({
        label: `Bin ${i + 1}`,
        width,
        depth,
        height: 3,
        ...(turn === undefined ? {} : { turn }),
      })),
    });
  const sizes = (result: PlanResult): string[] => result.placed.map((b) => `${b.width}x${b.depth}`);
  const CUTLERY = [
    [2, 8],
    [2, 8],
    [2, 8],
    [2, 6],
  ] as const;

  it('keeps cutlery front to back, where the zones would turn it', () => {
    expect(sizes(build(drawer({ width: 19, depth: 11 }, CUTLERY)))).toContain('8x2');
    for (const arrangement of ARRANGEMENTS) {
      const kept = build(drawer({ width: 19, depth: 11 }, CUTLERY, false), arrangement);
      expect(kept.stashed, arrangement).toEqual([]);
      expect(sizes(kept), arrangement).toEqual(['2x8', '2x8', '2x8', '2x6']);
    }
  });

  it('searches again for a twin that may turn after a fixed bin of its size found no place', () => {
    const input = planInput.parse({
      grid: { width: 10, depth: 14 },
      bins: [
        { label: 'Fixed', width: 12, depth: 3, height: 3, turn: false },
        { label: 'Free', width: 12, depth: 3, height: 3 },
      ],
    });
    const result = build(input, 'largest-first');
    expect(result.placed.map((b) => [b.label, b.width, b.depth])).toEqual([['Free', 3, 12]]);
    expect(result.stashed).toEqual([{ label: 'Fixed', layer: 1, reason: 'no-room' }]);
  });

  it('names the stash reason of a fixed bin and of its twin that may turn apart', () => {
    const base = { label: 'Base', width: 1, depth: 1, height: 3 };
    const fixed = { label: 'Fixed', width: 12, depth: 3, height: 3, layer: 2, turn: false };
    const free = { label: 'Free', width: 12, depth: 3, height: 3, layer: 2 };
    const plan = (bins: readonly object[]): PlanInput =>
      planInput.parse({ grid: { width: 10, depth: 14, height: 12 }, bins });
    for (const arrangement of ['zones', 'largest-first'] as const) {
      const alone = (bin: object) => build(plan([base, bin]), arrangement).stashed;
      const [fixedAlone, freeAlone] = [alone(fixed), alone(free)];
      expect(fixedAlone[0].reason, arrangement).not.toBe(freeAlone[0].reason);
      expect(build(plan([base, fixed, free]), arrangement).stashed, arrangement).toEqual([
        ...fixedAlone,
        ...freeAlone,
      ]);
    }
  });

  it('stashes a bin that fits only turned, and places it turned without the field', () => {
    for (const arrangement of ARRANGEMENTS) {
      const turned = build(drawer({ width: 10, depth: 14 }, [[12, 3]]), arrangement);
      expect(sizes(turned), arrangement).toEqual(['3x12']);
      const kept = build(drawer({ width: 10, depth: 14 }, [[12, 3]], false), arrangement);
      expect(kept.placed, arrangement).toEqual([]);
      expect(kept.stashed, arrangement).toEqual([{ label: 'Bin 1', layer: 1, reason: 'no-room' }]);
    }
  });
});

describe('the work budget', () => {
  // A smoke check on time. The work budget is the real bound.
  it.each(Object.entries(atTheLimits))(
    'places a plan with %s at the input limits, stashing no more than largest first',
    (_, value) => {
      const input = planInput.parse(value);
      const started = performance.now();
      const { stashed } = build(input);
      expect(performance.now() - started).toBeLessThan(timeBudget(3000));
      expect(stashed.length).toBeLessThanOrEqual(build(input, 'largest-first').stashed.length);
    }
  );

  it('falls back to a v3 search with the whole budget when gathering spends its quarter', () => {
    const bin = { height: 3, count: 6 };
    const input = planInput.parse({
      grid: { width: 30, depth: 20 },
      categories: ['Daily', 'Rare'],
      bins: [
        { ...bin, label: 'Daily', width: 2, depth: 2, category: 'Daily', use: 'everyday' },
        { ...bin, label: 'Rare', width: 3, depth: 1, category: 'Rare', use: 'occasional' },
      ],
    });
    const { layout } = build(input);
    const place = (budget: number): PlanResult =>
      placePlanBins({ ...layout, bins: [] }, input.bins, false, 'zones', budget);
    // The gathering search needs 49,607 units here, a quarter of 198,428.
    expect(place(200_000).arrangement).toBe('zones');
    const spent = place(190_000);
    expect(spent.arrangement).toBe('zones-v3');
    expect(JSON.stringify(spent)).toBe(JSON.stringify(build(input, 'zones-v3')));
  });

  it('never binds a full 60-bin plan', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const [budgeted, free] = withAndWithoutBudget(busy(seed));
      expect(budgeted).toBe(free);
    }
  });

  it('places the bins largest first, the same way each time, when the search spends its budget', () => {
    const input = planInput.parse(atTheLimits['every category']);
    const { layout, half } = build(input);
    const spent = placePlanBins({ ...layout, bins: [] }, input.bins, half, 'zones', 1000);
    expect(spent.arrangement).toBe('largest-first');
    expect(JSON.stringify(spent)).toBe(JSON.stringify(build(input, 'largest-first')));
  });
});
