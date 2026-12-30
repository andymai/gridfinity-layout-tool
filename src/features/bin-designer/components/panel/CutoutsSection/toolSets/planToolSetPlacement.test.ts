import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import type { GeneratedToolSet } from '@/shared/toolSets/generateToolSet';
import {
  boxesOverlap,
  cutBoxes,
  planToolSetPlacement,
  type GrowRules,
} from './planToolSetPlacement';

const box = (id: string, x: number, y: number, w: number, d: number): Cutout => ({
  id,
  shape: 'rectangle',
  x,
  y,
  width: w,
  depth: d,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
});

function set(width: number, depth: number, deepestCutMm = 8): GeneratedToolSet {
  return {
    cutouts: [box('p', 0, 0, width, depth)],
    width,
    depth,
    deepestCutMm,
    channelDropped: false,
  };
}

const repeat = (id: string, x: number, y: number, cols: number, rows: number): Cutout => ({
  ...box(id, x, y, 4, 4),
  array: {
    mode: 'grid',
    cols,
    rows,
    pitchX: 7,
    pitchY: 7,
    count: 1,
    radius: 0,
    startAngle: 0,
    rotateToCenter: false,
  },
});

const params: BinParams = { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 3, cutouts: [] };

const rules: GrowRules = { halfGridMode: false, printBedSize: 256, printBedDepth: undefined };

function placed(p: BinParams, s: GeneratedToolSet, over: Partial<GrowRules> = {}) {
  const plan = planToolSetPlacement(p, s, { ...rules, ...over });
  if (!plan) throw new Error('expected a placement');
  return plan;
}

describe('planToolSetPlacement', () => {
  it('sizes an empty bin to the set and centres it', () => {
    const plan = placed(params, set(200, 150));
    expect(plan.size).not.toBeNull();
    const board = cutoutInterior({ ...params, ...plan.size });
    expect(board.innerW).toBeGreaterThanOrEqual(206);
    expect(board.innerD).toBeGreaterThanOrEqual(156);
    expect(plan.dx).toBeCloseTo((board.innerW - 200) / 2, 6);
    expect(plan.dy).toBeCloseTo((board.innerD - 150) / 2, 6);
  });

  it('gives each offset on the 0.01 mm grain that the generator writes', () => {
    const onGrain = (mm: number): boolean => Math.abs(mm * 100 - Math.round(mm * 100)) < 1e-6;
    const empty = placed(params, set(200.37, 150.11));
    const beside = placed(
      { ...params, width: 2, depth: 2, cutouts: [box('a', 3.333, 4.777, 20.123, 20.456)] },
      set(30.37, 20.11)
    );
    for (const plan of [empty, beside]) {
      expect(onGrain(plan.dx)).toBe(true);
      expect(onGrain(plan.dy)).toBe(true);
    }
  });

  it('raises the bin when the deepest pocket does not fit the fill', () => {
    const plan = placed(params, set(60, 60, 30));
    expect(plan.height).not.toBeNull();
    const raised = { ...params, height: plan.height ?? params.height };
    const dims = binDimensions(raised);
    expect(dims.wallHeight - raised.cutoutConfig.topOffset).toBeGreaterThanOrEqual(31);
  });

  it('leaves the height alone when the fill is deep enough', () => {
    expect(placed({ ...params, height: 10 }, set(60, 60, 8)).height).toBeNull();
  });

  it('puts a second set beside the pockets already there', () => {
    const withPocket = { ...params, width: 4, depth: 3, cutouts: [box('a', 3, 3, 50, 40)] };
    const plan = placed(withPocket, set(60, 40));
    expect(plan.dx).toBeGreaterThanOrEqual(53);
    expect(plan.dy).toBeCloseTo(3, 6);
  });

  it('counts every copy of a repeated pocket as taken', () => {
    const repeated: Cutout = {
      ...box('a', 3, 3, 50, 40),
      array: {
        mode: 'grid',
        cols: 2,
        rows: 1,
        pitchX: 60,
        pitchY: 0,
        count: 1,
        radius: 0,
        startAngle: 0,
        rotateToCenter: false,
      },
    };
    const plan = placed({ ...params, width: 6, depth: 3, cutouts: [repeated] }, set(60, 40));
    expect(plan.dx).toBeGreaterThanOrEqual(113);
  });

  describe('with pockets in the bin', () => {
    const open = (width: number, depth: number, cutouts: Cutout[]): BinParams => ({
      ...params,
      width,
      depth,
      cutouts,
    });
    const single = Array.from({ length: 230 }, (_, i) =>
      box(`p${i}`, 3 + (i % 23) * 7, 3 + Math.floor(i / 23) * 7, 4, 4)
    );

    // [the bin, the set, the size that it grows to]
    const cases: [string, BinParams, GeneratedToolSet, { width: number; depth: number } | null][] =
      [
        ['behind', open(4, 4, [box('a', 7, 32, 21.5, 21.5)]), set(156, 30), null],
        [
          'between two',
          open(4, 2, [box('a', 3, 3, 40, 75), box('b', 120, 3, 40, 75)]),
          set(60, 60),
          null,
        ],
        ['in front', open(3, 3, [box('a', 3, 70, 117, 50)]), set(110, 60), null],
        ['beside a repeat of 100', open(4, 4, [repeat('a', 3, 3, 10, 10)]), set(85, 150), null],
        [
          'behind many repeats',
          open(
            6,
            4,
            [0, 1, 2].map((i) => repeat(`r${i}`, 3 + i * 80, 3, 11, 11))
          ),
          set(200, 70),
          null,
        ],
        ['behind many pockets', open(4, 4, single), set(150, 70), null],
        [
          'one row more, not two columns',
          open(3, 5, [box('a', 3, 3, 117, 200)]),
          set(75, 30),
          { width: 3, depth: 6 },
        ],
        [
          'one column more, not two rows',
          open(5, 3, [box('a', 3, 3, 200, 117)]),
          set(30, 75),
          { width: 6, depth: 3 },
        ],
        [
          'a row more, not off the bed',
          open(6, 2, [box('a', 3, 3, 243, 75)]),
          set(30, 30),
          { width: 6, depth: 3 },
        ],
      ];

    it.each(cases)('places a set %s', (_where, bin, tools, size) => {
      const plan = placed(bin, tools);
      expect(plan.size).toEqual(size);
      const { innerW, innerD } = cutoutInterior({ ...bin, ...plan.size });
      const at = { minX: plan.dx, minY: plan.dy };
      const spot = { ...at, maxX: at.minX + tools.width, maxY: at.minY + tools.depth };
      expect(Math.min(spot.minX, spot.minY)).toBeGreaterThanOrEqual(3);
      expect(Math.min(innerW - spot.maxX, innerD - spot.maxY)).toBeGreaterThanOrEqual(2.98);
      expect(cutBoxes(bin.cutouts).filter((b) => boxesOverlap(spot, b, 2.98))).toEqual([]);
    });

    it('grows by half a unit with half bins on', () => {
      const full = open(3, 5, [box('a', 3, 3, 117, 200)]);
      expect(placed(full, set(75, 15), { halfGridMode: true }).size).toEqual({
        width: 3,
        depth: 5.5,
      });
    });

    it('prefers a place at the front', () => {
      const plan = placed(open(4, 4, [box('a', 3, 3, 30, 30)]), set(40, 40));
      expect(plan).toMatchObject({ dx: 36, dy: 3, size: null });
    });
  });

  it('goes below the pockets when the bin cannot grow that wide', () => {
    const wide = { ...params, width: 50, depth: 3, cutouts: [box('a', 3, 3, 2000, 40)] };
    const plan = placed(wide, set(200, 60));
    expect(plan.dy).toBeGreaterThanOrEqual(43);
    expect(plan.dx).toBeCloseTo(3, 6);
  });

  it('refuses a set larger than any bin the designer can make', () => {
    expect(planToolSetPlacement(params, set(2200, 60), rules)).toBeNull();
  });

  it('refuses a set that would land on a missing cell of a custom footprint', () => {
    const lShape: BinParams = {
      ...params,
      width: 2,
      depth: 2,
      cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
    };
    expect(planToolSetPlacement(lShape, set(70, 70), rules)).toBeNull();
  });
});
