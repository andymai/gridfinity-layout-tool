// @vitest-environment node
/** Rays through the floor: a divider over a gap is a closed solid like any other. */
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TRAY_BOTTOM } from '@/shared/types/bin';
import type { BinParams, DividerOverride } from '@/shared/types/bin';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { assertWatertight, verticalSolidSpans } from './__kernel-tests__/meshAssertions';
import { getGenerateBin, initBrepjs, type GenerateBinFn } from './__kernel-tests__/wasmInit';
import { deriveDimensions } from './pipeline/context';
import { clearAllCaches } from './shapeCache';

let generateBin: GenerateBinFn;
beforeAll(async () => {
  await initBrepjs();
  generateBin = getGenerateBin();
}, 30_000);

const moved = (
  compartmentA: number,
  compartmentB: number,
  offsetStart: number,
  offsetEnd = offsetStart,
  rakeDeg = 0
): DividerOverride => ({ compartmentA, compartmentB, offsetStart, offsetEnd, rakeDeg });

const divided = (
  cols: number,
  rows: number,
  cells: number[],
  dividerOverrides: DividerOverride[] = [],
  rest: Partial<BinParams['compartments']> = {}
): Pick<BinParams, 'compartments'> => ({
  compartments: { cols, rows, cells, thickness: 1.2, dividerOverrides, ...rest },
});

const nesting = (compartments: Pick<BinParams, 'compartments'>): BinParams => {
  const p = buildParams({ width: 2, depth: 2, height: 4, ...compartments });
  const trayBottom = { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true, attachment: 'friction' as const };
  return { ...p, base: { ...p.base, style: 'lid', trayBottom } };
};

/** One foot, so that the dividers run across it and not between two. */
const lightweight = (compartments: Pick<BinParams, 'compartments'>): BinParams => {
  const p = buildParams({ width: 1, depth: 1, height: 4, ...compartments });
  return { ...p, base: { ...p.base, lightweight: true } };
};

/** The top of the material that stands on the bed at a point, or 0 where the bed is bare. */
function reachesFromBed(mesh: ReturnType<GenerateBinFn>, x: number, y: number): number {
  const spans = verticalSolidSpans(mesh, x, y);
  return spans.length > 0 && spans[0][0] < 0.01 ? spans[0][1] : 0;
}

describe('the ground under a divider', () => {
  it('follows a leaning divider to its foot in a nesting base', () => {
    const params = nesting(divided(2, 1, [0, 1], [moved(0, 1, 0, 0, 20)]));
    const dim = deriveDimensions(params, true);
    const drift = Math.tan((20 * Math.PI) / 180) * dim.interiorHeight;
    const mesh = generateBin(params, undefined, true);
    assertWatertight(mesh, 'a leaning divider in a nesting base');
    const foot = reachesFromBed(mesh, drift + 0.07, 15.7);
    expect(foot).toBeGreaterThan(dim.floorThickness + 1);
    // Where the top of the divider is, the floor lies open.
    expect(reachesFromBed(mesh, 0.07, 15.7)).toBeCloseTo(dim.floorThickness, 3);
  });

  it.each([
    ['a thin divider that leans far', 0.4, 45],
    ['a common divider that leans a little', 1.2, 20],
  ])('carries %s through the floor of a nesting base', (_title, thickness, rakeDeg) => {
    const leaning = divided(2, 1, [0, 1], [moved(0, 1, 0, 0, rakeDeg)], { thickness });
    const params = nesting(leaning);
    const dim = deriveDimensions(params, true);
    const slope = Math.tan((rakeDeg * Math.PI) / 180);
    const mesh = generateBin(params, undefined, true);
    assertWatertight(mesh, _title);
    for (const z of [0.1, 0.5, 1, 1.5, 2, dim.floorThickness].map((at) => at + 0.03)) {
      const middle = slope * (dim.interiorHeight - z);
      expect(reachesFromBed(mesh, middle, 15.7), `${z} mm up`).toBeGreaterThan(dim.baseOffsetZ + z);
    }
  });

  it.each<[string, Pick<BinParams, 'compartments'>, Array<[number, number]>]>([
    [
      'low dividers',
      divided(2, 2, [0, 1, 2, 3], [], { dividerHeight: 6 }),
      [
        [0.07, 12.3],
        [12.3, 0.07],
      ],
    ],
    [
      'dividers round a corner',
      divided(2, 2, [0, 0, 0, 1]),
      [
        [0.07, 12.3],
        [12.3, 0.07],
      ],
    ],
    [
      'dividers that cross at four angles',
      divided(
        2,
        2,
        [0, 1, 2, 3],
        [moved(0, 1, -18, 10), moved(2, 3, 10, -8), moved(0, 2, 12, -4), moved(1, 3, -4, 16)]
      ),
      [
        [-4, -9.775],
        [1, 9.775],
        [-9.775, 4],
        [9.775, 6],
      ],
    ],
  ])('keeps the feet solid under %s', (_title, compartments, points) => {
    const params = lightweight(compartments);
    const dim = deriveDimensions(params, true);
    const mesh = generateBin(params, undefined, true);
    assertWatertight(mesh, _title);
    for (const [x, y] of points) {
      const [[bottom, top]] = verticalSolidSpans(mesh, x, y);
      expect(bottom).toBeLessThan(0.01);
      expect(top).toBeGreaterThan(dim.baseOffsetZ + dim.floorThickness + 1);
    }
  });

  it.each<[string, Pick<BinParams, 'compartments'>]>([
    ['a bin without dividers', divided(1, 1, [0])],
    ['full dividers', divided(2, 1, [0, 1])],
    ['low dividers', divided(2, 1, [0, 1], [], { dividerHeight: 6 })],
  ])('keeps the feet solid under a wall thickened for a pull tab: %s', (_title, compartments) => {
    const pullTab = { ...DEFAULT_PULL_TAB, enabled: true, walls: ['front' as const], thickness: 4 };
    for (const params of [lightweight(compartments), nesting(compartments)]) {
      const thick = { ...params, pullTab };
      const dim = deriveDimensions(thick, true);
      const mesh = generateBin(thick, undefined, true);
      assertWatertight(mesh, _title);
      const inner = dim.innerOffsetY - dim.innerD / 2;
      const wall = reachesFromBed(mesh, 12.3, inner - 0.2);
      expect(wall).toBeGreaterThan(dim.baseOffsetZ + dim.floorThickness + 1);
      expect(reachesFromBed(mesh, 12.3, inner + 0.5)).toBeLessThan(dim.baseOffsetZ);
    }
  });

  it.each<[string, Pick<BinParams, 'compartments'>]>([
    ['between two pockets', divided(1, 2, [0, 1])],
    ['beside a moved divider', divided(2, 2, [0, 0, 1, 2], [moved(1, 2, 3)])],
  ])('keeps the feet solid under a divider thickened for a pull tab: %s', (title, compartments) => {
    const pullTab = {
      ...DEFAULT_PULL_TAB,
      enabled: true,
      walls: ['center' as const],
      thickness: 4,
    };
    for (const params of [lightweight(compartments), nesting(compartments)]) {
      const thick = { ...params, pullTab };
      const dim = deriveDimensions(thick, true);
      const mesh = generateBin(thick, undefined, true);
      assertWatertight(mesh, title);
      for (const y of [-1.8, 1.8]) {
        expect(reachesFromBed(mesh, 12.3, y)).toBeGreaterThan(
          dim.baseOffsetZ + dim.floorThickness + 1
        );
      }
      for (const y of [-2.3, 2.3]) {
        expect(reachesFromBed(mesh, 12.3, y)).toBeLessThan(dim.baseOffsetZ);
      }
    }
  });

  const halves = divided(2, 1, [0, 1]);
  const full = lightweight(halves);
  const low = lightweight(divided(2, 1, [0, 1], [], { dividerHeight: 6 }));
  const slotted: BinParams = { ...full, style: 'slotted' };
  const tabbed: BinParams = {
    ...full,
    pullTab: { ...DEFAULT_PULL_TAB, enabled: true, walls: ['center'], thickness: 4 },
  };
  const columns = (params: BinParams) => {
    const mesh = generateBin(params, undefined, true);
    return [0.07, 1.3].map((x) => verticalSolidSpans(mesh, x, 12.3));
  };

  it.each([
    ['low dividers after full ones', full, low],
    ['full dividers after low ones', low, full],
    ['a slotted bin after one with dividers', full, slotted],
    ['low dividers after a slotted bin', slotted, low],
    ['a center pull tab after its bin without one', full, tabbed],
  ])('builds %s as it builds them first', (_title, before, params) => {
    clearAllCaches();
    const first = columns(params);
    clearAllCaches();
    columns(before);
    expect(columns(params)).toEqual(first);
  });
});
