import { describe, expect, it } from 'vitest';
import { CONSTRAINTS } from '@/core/constants';
import { isOk } from '@/core/result';
import type { Layout } from '@/core/types';
import { footprintsOverlap } from '@/shared/utils/collision';
import { insideDrawer } from '@/shared/utils/validationPlacement';
import { PLAN_WORK_BUDGET, buildPlanLayout, placePlanBins } from './buildPlanLayout';
import type { PlanArrangement, PlannedBin, PlanResult } from './buildPlanLayout';
import { PLAN_LIMITS, planInput } from './planInput';
import type { PlanInput } from './planInput';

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

/** Pairs of a category where the more-used bin is not wholly in front of the less-used one. */
function tierProblems(input: PlanInput, bins: readonly PlannedBin[]): string[] {
  const rank = (b: PlannedBin): number => {
    const use = input.bins.find((p) => p.label === b.label)?.use;
    return use === undefined ? 1 : RANK[use];
  };
  return bins.flatMap((a) =>
    bins
      .filter((b) => rank(a) < rank(b) && a.y + a.depth > b.y)
      .map((b) => `${b.label} is not behind ${a.label}`)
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
    next() < 0.2
      ? [{ label: 'Lid', width: 1, depth: 1, height: 2, category: categories[0], layer: 2 }]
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

  it('gives each category that fits one block of straight, flush rows', () => {
    let checked = 0;
    for (const input of plans) {
      const { placed, splits } = build(input);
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

  it('puts everyday bins in front of the others, and occasional bins behind, where there is room', () => {
    const spacious = plans.filter(roomy);
    expect(spacious.length).toBeGreaterThan(30);
    for (const input of spacious) {
      const { placed, splits, stashed } = build(input);
      expect(splits).toEqual([]);
      expect(stashed).toEqual([]);
      for (const category of input.categories ?? []) {
        const bins = placed.filter((b) => b.category === category && b.layer === 1);
        expect(tierProblems(input, bins), JSON.stringify(input)).toEqual([]);
      }
    }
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
      for (const arrangement of ['zones', 'largest-first'] as const) {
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
  });

  it('moves the everyday bins to the front and the occasional bins to the back', () => {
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
    expect(result.splits).toEqual([]);
    const at = (label: string): PlannedBin => {
      const bin = result.placed.find((b) => b.label === label);
      if (bin === undefined) throw new Error(`${label} is not placed`);
      return bin;
    };
    for (const label of ['Pens', 'Pencils', 'Scissors']) expect(at(label).y, label).toBe(0);
    for (const [front, back] of [
      ['Pens', 'Markers'],
      ['Pencils', 'Markers'],
      ['Scissors', 'Stapler'],
      ['Tape', 'Stapler'],
      ['Paper clips', 'Binder clips'],
    ]) {
      expect(at(back).y, `${back} behind ${front}`).toBeGreaterThanOrEqual(
        at(front).y + at(front).depth
      );
    }
    for (const category of tagged.categories ?? []) {
      expect(blockProblems(result.placed.filter((b) => b.category === category))).toEqual([]);
    }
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
const useOf = (i: number): 'everyday' | 'occasional' | undefined =>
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
      use: useOf(i),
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
      use: useOf(i),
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

describe('the work budget', () => {
  it.each(Object.entries(atTheLimits))(
    'places a plan with %s at the input limits in zones, inside the budget',
    (_, value) => {
      const started = performance.now();
      expect(build(planInput.parse(value)).arrangement).toBe('zones');
      expect(performance.now() - started).toBeLessThan(1000);
    }
  );

  it('places the bins largest first, the same way each time, when the search spends its budget', () => {
    const input = planInput.parse(atTheLimits['every category']);
    const { layout, half } = build(input);
    const spent = placePlanBins({ ...layout, bins: [] }, input.bins, half, 'zones', 1000);
    expect(spent.arrangement).toBe('largest-first');
    expect(JSON.stringify(spent)).toBe(JSON.stringify(build(input, 'largest-first')));
    expect(PLAN_WORK_BUDGET).toBeGreaterThan(1000);
  });
});
