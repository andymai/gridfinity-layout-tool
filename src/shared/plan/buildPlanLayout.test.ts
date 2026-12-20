import { describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import { importLayoutJSON } from '@/core/storage/ShareService';
import { footprintsOverlap } from '@/shared/utils/collision';
import { buildPlanLayout } from './buildPlanLayout';
import type { PlanArrangement, PlanResult } from './buildPlanLayout';
import { mcpPlanInput, planInput, publicPlanInput } from './planInput';
import { cpuTimeMs, timeBudget } from '@/test/timeBudget';

function plan(value: unknown, arrangement?: PlanArrangement): PlanResult {
  const built = buildPlanLayout(planInput.parse(value), arrangement);
  if (!isOk(built)) throw new Error(JSON.stringify(built.error));
  return built.value;
}

const screwDrawer = {
  title: 'Screw drawer',
  drawer: { width: 40, depth: 30, height: 8, unit: 'cm' },
  categories: ['Screws', 'Tools'],
  bins: [
    { label: 'M3', width: 1, depth: 1, height: 3, category: 'Screws', count: 6 },
    {
      label: 'Hex keys',
      width: 3,
      depth: 1,
      height: 3,
      category: 'Tools',
      items: ['2 mm', '2.5 mm'],
    },
    { label: 'Drill bits', width: 2, depth: 2, height: 6, category: 'Tools' },
  ],
};

describe('buildPlanLayout', () => {
  it('fits the grid to the drawer and places every bin without overlap', () => {
    const result = plan(screwDrawer);
    const { layout } = result;
    expect(layout.drawer).toMatchObject({
      width: 9,
      depth: 7,
      measuredMm: { width: 400, depth: 300, height: 80 },
    });
    expect(result.placed).toHaveLength(8);
    expect(result.stashed).toEqual([]);
    const onGrid = layout.bins.filter((bin) => bin.layerId !== STAGING_ID);
    for (const [i, a] of onGrid.entries()) {
      for (const b of onGrid.slice(i + 1)) expect(footprintsOverlap(a, b)).toBe(false);
    }
    expect(
      layout.bins.find((bin) => bin.label === 'Hex keys')?.items?.map((item) => item.name)
    ).toEqual(['2 mm', '2.5 mm']);
  });

  // The placements that plan links before v3 opened to, so their answers' maps still match.
  it.each([
    [
      screwDrawer,
      'Drill bits 0,0 2x2; Hex keys 2,0 3x1; M3 5,0 1x1; M3 6,0 1x1; M3 7,0 1x1; M3 8,0 1x1; M3 2,1 1x1; M3 3,1 1x1',
      [],
    ],
    [
      {
        grid: { width: 6, depth: 4, height: 12 },
        bins: [
          { label: 'Base', width: 2, depth: 2, height: 3, count: 3 },
          { label: 'Tray', width: 2, depth: 2, height: 2, layer: 2, count: 2 },
          { label: 'Wide', width: 4, depth: 2, height: 2, layer: 2 },
        ],
      },
      'Base 0,0 2x2; Base 2,0 2x2; Base 4,0 2x2; Wide 0,0 4x2; Tray 4,0 2x2',
      [{ label: 'Tray', layer: 2, reason: 'no-support' }],
    ],
  ])('keeps the largest-first placement of older links', (input, placements, stashed) => {
    const result = plan(input, 'largest-first');
    expect(
      result.placed.map((b) => `${b.label} ${b.x},${b.y} ${b.width}x${b.depth}`).join('; ')
    ).toBe(placements);
    expect(result.stashed).toEqual(stashed);
    expect(result.splits).toEqual([]);
  });

  it('stashes what does not fit, with the reason', () => {
    const result = plan({
      grid: { width: 2, depth: 2, height: 6 },
      bins: [
        { label: 'Big', width: 2, depth: 2, height: 3 },
        { label: 'Extra', width: 1, depth: 1, height: 3 },
        { label: 'Tall', width: 1, depth: 1, height: 9 },
      ],
    });
    expect(result.placed.map((bin) => bin.label)).toEqual(['Big']);
    expect(result.stashed).toEqual([
      { label: 'Extra', layer: 1, reason: 'no-room' },
      { label: 'Tall', layer: 1, reason: 'too-tall' },
    ]);
    expect(result.layout.bins.filter((bin) => bin.layerId === STAGING_ID)).toHaveLength(2);
  });

  it('puts a layer-2 bin only where bins below carry it', () => {
    const carried = plan({
      grid: { width: 4, depth: 2, height: 12 },
      bins: [
        { label: 'Base', width: 2, depth: 2, height: 3 },
        { label: 'Tray', width: 2, depth: 2, height: 2, layer: 2 },
      ],
    });
    expect(carried.placed.find((bin) => bin.label === 'Tray')).toMatchObject({
      layer: 2,
      x: 0,
      y: 0,
    });

    const floating = plan({
      grid: { width: 4, depth: 2, height: 12 },
      bins: [
        { label: 'Base', width: 1, depth: 1, height: 3 },
        { label: 'Tray', width: 2, depth: 2, height: 2, layer: 2 },
      ],
    });
    expect(floating.stashed).toEqual([{ label: 'Tray', layer: 2, reason: 'no-support' }]);
  });

  it('uses a half grid, with padding from the half-unit slack, when a bin asks for one', () => {
    const result = plan({
      drawer: { width: 400, depth: 300, unit: 'mm' },
      bins: [{ label: 'Half', width: 1.5, depth: 1, height: 3 }],
    });
    expect(result.half).toBe(true);
    expect(result.layout.drawer.width).toBe(9.5);
    expect(result.layout.baseplateParams?.paddingLeft).toBe(0.5);
  });

  it('plans the drawer alone when there are no bins', () => {
    const result = plan({ drawer: { width: 52, depth: 44, height: 8, unit: 'cm' }, bins: [] });
    expect(result.half).toBe(false);
    expect(result.placed).toEqual([]);
    expect(result.stashed).toEqual([]);
    expect(result.layout.bins).toEqual([]);
    expect(result.layout.drawer).toMatchObject({
      width: 12,
      depth: 10,
      height: 11.42,
      measuredMm: { width: 520, depth: 440, height: 80 },
    });
    expect(result.layout.layers).toEqual([{ id: 'plan-layer-1', name: 'Layer 1', height: 3 }]);
    expect(result.layout.baseplateParams).toMatchObject({ paddingLeft: 8, paddingFront: 10 });
  });

  it('caps a layer at the whole units under a measured drawer', () => {
    const result = plan({
      drawer: { width: 40, depth: 30, height: 8, unit: 'cm' },
      bins: [{ label: 'Tall', width: 1, depth: 1, height: 12 }],
    });
    expect(result.layout.drawer.height).toBe(11.42);
    expect(result.layout.layers[0].height).toBe(11);
  });

  it('caps a layer at the grid height of a plan with no measured drawer', () => {
    const result = plan({
      grid: { width: 4, depth: 4, height: 6 },
      bins: [{ label: 'Tall', width: 1, depth: 1, height: 12 }],
    });
    expect(result.layout.layers[0].height).toBe(6);
  });

  it('fits a half grid for halfGrid where it fits tighter, and whole units where not', () => {
    const tighter = plan({
      drawer: { width: 330, depth: 400, unit: 'mm' },
      halfGrid: true,
      bins: [],
    });
    expect(tighter.half).toBe(true);
    expect(tighter.layout.drawer).toMatchObject({ width: 7.5, depth: 9.5 });
    expect(tighter.layout.baseplateParams).toMatchObject({ paddingLeft: 7.5, paddingFront: 0.5 });

    const whole = plan({
      drawer: { width: 38, depth: 51, unit: 'cm' },
      halfGrid: true,
      bins: [{ label: 'M3', width: 1, depth: 1, height: 3, count: 3 }],
    });
    expect(whole.half).toBe(false);
    expect(whole.layout.drawer).toMatchObject({ width: 9, depth: 12 });
    expect(whole.placed.map((bin) => [bin.x, bin.y])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
  });

  it('builds an empty drawer that the app imports', () => {
    const imported = importLayoutJSON(
      JSON.stringify(
        plan({ drawer: { width: 15, depth: 21, unit: 'in' }, halfGrid: true, bins: [] }).layout
      )
    );
    expect(imported.errors).toEqual([]);
    expect(imported.layout?.drawer).toMatchObject({ width: 9, depth: 12.5 });
    expect(imported.layout?.bins).toEqual([]);
  });

  it('opens with the print bed of the plan, and with the default bed without one', () => {
    const bins = [{ label: 'M3', width: 1, depth: 1, height: 3 }];
    const grid = { width: 4, depth: 4 };
    expect(plan({ grid, bins }).layout).toMatchObject({ printBedSize: 256 });
    expect(plan({ grid, bins }).layout).not.toHaveProperty('printBedDepth');
    const square = plan({ grid, bins, bed: { width: 18, unit: 'cm' } }).layout;
    expect(square.printBedSize).toBe(180);
    expect(square).not.toHaveProperty('printBedDepth');
    const wide = plan({
      drawer: { width: 400, depth: 300, unit: 'mm' },
      bins,
      bed: { width: 10, depth: 8, unit: 'in' },
    }).layout;
    expect([wide.printBedSize, wide.printBedDepth]).toEqual([254, 203.2]);
    expect(importLayoutJSON(JSON.stringify(wide)).layout).toMatchObject({
      printBedSize: 254,
      printBedDepth: 203.2,
    });
  });

  it.each([
    { width: 41, unit: 'mm' },
    { width: 220, depth: 3001, unit: 'mm' },
    { width: 200, unit: 'in' },
  ])('refuses a print bed outside what the app stores: %o', (bed) => {
    for (const schema of [planInput, mcpPlanInput]) {
      const parsed = schema.safeParse({ grid: { width: 4, depth: 4 }, bins: [], bed });
      expect(!parsed.success && parsed.error.issues.map((issue) => issue.message)).toEqual([
        'A print bed side must be from 42 to 3000 mm.',
      ]);
    }
  });

  it('keeps the print bed out of a plan from the docs door', () => {
    const plan = { grid: { width: 4, depth: 4 }, bins: [], bed: { width: 180, unit: 'mm' } };
    expect(publicPlanInput.safeParse(plan).success).toBe(false);
    expect(mcpPlanInput.safeParse(plan).success).toBe(true);
    expect(
      mcpPlanInput.safeParse({
        ...plan,
        bins: [{ label: 'M3', width: 1, depth: 1, height: 3, design: 'design-1' }],
      }).success
    ).toBe(false);
  });

  it('refuses a measured height outside what the app stores', () => {
    const built = buildPlanLayout(
      planInput.parse({
        drawer: { width: 40, depth: 30, height: 600, unit: 'cm' },
        bins: [{ label: 'M3', width: 1, depth: 1, height: 3 }],
      })
    );
    expect(isOk(built)).toBe(false);
  });

  it('builds a layout that the app imports as a shared layout', () => {
    const imported = importLayoutJSON(JSON.stringify(plan(screwDrawer).layout));
    expect(imported.errors).toEqual([]);
    expect(imported.layout?.bins).toHaveLength(8);
  });

  it('stays quick when many upper bins cannot be carried', () => {
    const started = cpuTimeMs();
    const result = plan({
      grid: { width: 50, depth: 50, height: 12 },
      bins: [
        { label: 'Base', width: 25, depth: 50, height: 3 },
        { label: 'Lid', width: 25.5, depth: 25.5, height: 2, layer: 2, count: 59 },
      ],
    });
    expect(result.stashed).toHaveLength(59);
    expect(result.stashed[0].reason).toBe('no-support');
    expect(cpuTimeMs() - started).toBeLessThan(timeBudget(5000));
  });

  it('plans 60 bins on a large drawer quickly', () => {
    const started = cpuTimeMs();
    const result = plan({
      grid: { width: 20, depth: 20, height: 12 },
      bins: [
        { label: 'Small', width: 1, depth: 1, height: 3, count: 40 },
        { label: 'Long', width: 4, depth: 1, height: 3, count: 20 },
      ],
    });
    expect(result.placed).toHaveLength(60);
    expect(cpuTimeMs() - started).toBeLessThan(timeBudget(5000));
  });

  it.each(['zones', 'largest-first'] as const)(
    'stays quick, %s, when upper bins fit the drawer but not the stack',
    (arrangement) => {
      const started = cpuTimeMs();
      const result = plan(
        {
          grid: { width: 50, depth: 50, height: 50 },
          bins: [
            { label: 'Base', width: 50, depth: 50, height: 30 },
            ...Array.from({ length: 59 }, (_, i) => ({
              label: `Top ${i}`,
              width: 0.5,
              depth: 1 + 0.5 * (i % 2),
              height: 21 + (i % 30),
              layer: 2,
            })),
          ],
        },
        arrangement
      );
      expect(result.stashed.map((bin) => bin.reason)).toEqual(Array(59).fill('stack-too-tall'));
      expect(cpuTimeMs() - started).toBeLessThan(timeBudget(5000));
    }
  );
});
