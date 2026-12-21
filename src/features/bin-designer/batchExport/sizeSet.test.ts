import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams, Cutout, Insert } from '../types';
import { DEFAULT_TRAY_BOTTOM } from '../types/base';
import type { CellMask } from '@/shared/utils/cellMask';
import { maxPocketDepthMm } from '@/shared/utils/cutoutDepth';
import { atSize, looksSameTurned, planSizeSet, sizeCount } from './sizeSet';
import type { SizeRange, SizeRanges, SizeSet } from './sizeSet';

const range = (from: number, to = from, step = 1): SizeRange => ({ from, to, step });
const ranges = (width: SizeRange, depth: SizeRange, height = range(3)): SizeRanges => ({
  width,
  depth,
  height,
});
const bin = (over: Partial<BinParams> = {}): BinParams => ({ ...DEFAULT_BIN_PARAMS, ...over });
const base = (over: Partial<BinParams['base']>): Partial<BinParams> => ({
  base: { ...DEFAULT_BIN_PARAMS.base, ...over },
});
const plan = (params: BinParams, sizes: SizeRanges, flipped: string[] = []): SizeSet =>
  planSizeSet(params, sizes, new Set(flipped));
const named = ({ sizes }: SizeSet): string[] =>
  sizes.map(({ width, depth, height }) => `${width}x${depth}x${height}`);
const states = ({ footprints }: SizeSet): string[] => footprints.map(({ state }) => state);
const pocket = (cutDepth: number): Cutout => ({
  id: 'pocket',
  shape: 'rectangle',
  x: 10,
  y: 10,
  width: 20,
  depth: 20,
  cutDepth,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
});

describe('planSizeSet', () => {
  it('builds every width, depth and height, without the turned copies', () => {
    const set = plan(bin(), ranges(range(1, 2), range(1, 2), range(2, 4, 2)));
    expect(named(set)).toEqual(['1x1x2', '1x1x4', '1x2x2', '1x2x4', '2x2x2', '2x2x4']);
    expect(set.footprints.find(({ key }) => key === '2x1')).toMatchObject({
      turned: true,
      state: 'off',
    });
  });

  it('plans the set of a whole kitchen in half steps', () => {
    const half = range(0.5, 6, 0.5);
    const design = bin(base({ halfSockets: true, lightweight: true }));
    const all = ranges(half, half, range(2, 6));
    expect(sizeCount(all)).toBe(720);
    expect(plan(design, all).sizes).toHaveLength(78 * 5);
  });

  it('turns a footprint on or off at a click', () => {
    const square = ranges(range(1, 2), range(1, 2));
    expect(named(plan(bin(), square, ['2x1', '2x2']))).toEqual(['1x1x3', '2x1x3', '1x2x3']);
  });

  it('keeps both turns where the footprint of only one is in the ranges', () => {
    expect(named(plan(bin(), ranges(range(3), range(2))))).toEqual(['3x2x3']);
  });

  it('keeps both turns of a bin with something on one side', () => {
    const square = ranges(range(1, 2), range(1, 2));
    const scoop = bin({ scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true } });
    expect(plan(scoop, square).sizes).toHaveLength(4);
  });

  it('keeps both turns on a grid with other units across and deep', () => {
    const square = ranges(range(1, 2), range(1, 2));
    expect(plan(bin({ gridUnitMmY: 22 }), square).sizes).toHaveLength(4);
    expect(plan(bin({ gridUnitMmY: DEFAULT_BIN_PARAMS.gridUnitMm }), square).sizes).toHaveLength(3);
  });

  it('keeps both turns where whole feet put the half foot in another corner', () => {
    const halves = ranges(range(1.5, 2.5, 1), range(1.5, 2.5, 1));
    expect(plan(bin(), halves).sizes).toHaveLength(4);
    expect(plan(bin(base({ halfSockets: true })), halves).sizes).toHaveLength(3);
  });

  it('keeps both turns where half sockets leave the holes on the whole grid', () => {
    const halves = ranges(range(1.5, 2.5, 1), range(1.5, 2.5, 1));
    const holes = bin(base({ halfSockets: true, style: 'magnet' }));
    expect(looksSameTurned(holes)).toBe(true);
    expect(plan(holes, halves).sizes).toHaveLength(4);
  });

  it('keeps the turn whose twin the design cannot be built at', () => {
    const merged = bin({
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 12, cells: Array(12).fill(0) },
    });
    expect(looksSameTurned(merged)).toBe(true);
    const set = plan(merged, ranges(range(1, 4, 3), range(1, 4, 3)));
    expect(set.footprints.map(({ key }) => key)).toEqual(['1x1', '4x1', '1x4', '4x4']);
    expect(states(set)).toEqual(['blocked', 'on', 'blocked', 'on']);
  });

  it('blocks a height that would cut a pocket short', () => {
    const room = maxPocketDepthMm(bin({ style: 'solid', height: 4 }));
    const design = bin({ style: 'solid', height: 6, cutouts: [pocket(room - 1)] });
    const set = plan(design, ranges(range(2), range(2), range(3, 5)));
    expect(set.heights).toEqual([3, 4, 5]);
    expect(named(set)).toEqual(['2x2x4', '2x2x5']);
    expect(set.unbuildable).toBe(1);
  });

  it('blocks a height that would cut side B of a split pocket short', () => {
    const room = maxPocketDepthMm(bin({ style: 'solid', height: 4 }));
    const split = { a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth: room - 1 };
    const design = bin({ style: 'solid', height: 6, cutouts: [{ ...pocket(3), split }] });
    expect(named(plan(design, ranges(range(2), range(2), range(3, 5))))).toEqual([
      '2x2x4',
      '2x2x5',
    ]);
  });

  it('keeps a height where side A of a split reaches the depth of side B', () => {
    const floored: Cutout = { ...pocket(20), depthMode: 'floor', floorMm: 8 };
    const two = { width: 2, depth: 2 };
    const atThree = atSize(bin({ style: 'solid', cutouts: [floored] }), { ...two, height: 3 });
    const split = {
      a: { x: 0, y: -10 },
      b: { x: 0, y: 10 },
      cutDepth: atThree.cutouts[0].cutDepth,
    };
    const design = atSize(bin({ style: 'solid', cutouts: [{ ...floored, split }] }), {
      ...two,
      height: 5,
    });
    expect(named(plan(design, ranges(range(2), range(2), range(3, 5))))).toEqual([
      '2x2x3',
      '2x2x4',
      '2x2x5',
    ]);
  });

  it('keeps a height where a lean pauses the split of a pocket that follows the floor', () => {
    const floored: Cutout = { ...pocket(20), depthMode: 'floor', floorMm: 8, leanDeg: 10 };
    const two = { width: 2, depth: 2 };
    const atFive = atSize(bin({ style: 'solid', cutouts: [floored] }), { ...two, height: 5 });
    const split = { a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth: atFive.cutouts[0].cutDepth };
    const design = atSize(bin({ style: 'solid', cutouts: [{ ...floored, split }] }), {
      ...two,
      height: 5,
    });
    expect(named(plan(design, ranges(range(2), range(2), range(3, 5))))).toEqual([
      '2x2x3',
      '2x2x4',
      '2x2x5',
    ]);
  });

  it('blocks a footprint that an insert does not fit in', () => {
    const insert: Insert = {
      id: 'coin',
      templateId: null,
      shape: 'circle',
      x: 25,
      y: 0,
      width: 10,
      depth: 10,
      cutDepth: 3,
      rotation: 0,
      cornerRadius: 0,
      label: '',
    };
    const design = bin({ width: 2, depth: 2, inserts: [insert] });
    expect(states(plan(design, ranges(range(1, 2), range(2))))).toEqual(['blocked', 'on']);
  });

  it('blocks a footprint that the design cannot be built at, and counts its sizes', () => {
    const divided = bin({
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 12,
        cells: Array.from({ length: 12 }, (_, i) => i),
      },
    });
    const set = plan(divided, ranges(range(1, 4, 3), range(1), range(3, 4)));
    expect(set.footprints.map(({ state }) => state)).toEqual(['blocked', 'on']);
    expect(set.unbuildable).toBe(2);
  });

  describe('of a custom shape', () => {
    const corner: CellMask = {
      cols: 4,
      rows: 4,
      cells: Array.from({ length: 16 }, (_, i) => (i < 8 || i % 4 < 2 ? 1 : 0)),
    };

    it('keeps the shape on the grid of each size', () => {
      const { sizes } = plan(bin({ cellMask: corner }), ranges(range(2, 3), range(2)));
      expect(sizes.map(({ cellMask }) => [cellMask?.cols, cellMask?.rows])).toEqual([
        [4, 4],
        [6, 4],
      ]);
    });

    it('blocks a size that would build a plain bin in its place', () => {
      const set = plan(bin({ cellMask: corner }), ranges(range(1, 2), range(2)));
      expect(set.footprints.map(({ state }) => state)).toEqual(['blocked', 'on']);
    });
  });

  it('builds a base-only bin once, whatever its height', () => {
    const tile = bin(base({ tile: true, stackingLip: false }));
    expect(plan(tile, ranges(range(2), range(2), range(2, 6))).sizes).toHaveLength(1);
  });

  it('lands on 0.01 of a height unit', () => {
    const set = plan(bin(), ranges(range(1), range(1), range(2.1, 2.7, 0.3)));
    expect(set.heights).toEqual([2.1, 2.4, 2.7]);
  });

  it('takes a step under 0.01 as 0.01, and counts a huge range without listing it', () => {
    const fine = ranges(range(1), range(1), range(2, 2.02, 0.005));
    expect(sizeCount(fine)).toBe(3);
    expect(plan(bin(), fine).heights).toEqual([2, 2.01, 2.02]);
    expect(sizeCount(ranges(range(0.5, 1e9, 1e-12), range(1)))).toBeGreaterThan(1e10);
  });

  it('counts a size past the limits as one the design cannot be built at', () => {
    const corner: CellMask = { cols: 2, rows: 2, cells: [1, 1, 1, 0] };
    const set = plan(bin({ cellMask: corner }), ranges(range(-0.5, 1, 1.5), range(1)));
    expect(states(set)).toEqual(['blocked', 'on']);
    expect(set.unbuildable).toBe(1);
  });
});

describe('looksSameTurned', () => {
  it('holds for a plain bin and its base, and not for a part on one side', () => {
    expect(looksSameTurned(bin())).toBe(true);
    expect(looksSameTurned(bin(base({ style: 'magnet', lightweight: true })))).toBe(true);
    const walls = { ...DEFAULT_BIN_PARAMS.walls, enabled: true };
    expect(looksSameTurned(bin({ walls }))).toBe(false);
  });

  it('holds for a tray bottom with rails on every side or none, and not on some', () => {
    const tray = (clickRails: typeof DEFAULT_TRAY_BOTTOM.clickRails): BinParams =>
      bin(base({ style: 'lid', trayBottom: { ...DEFAULT_TRAY_BOTTOM, clickRails } }));
    const every = { front: true, back: true, left: true, right: true };
    expect(looksSameTurned(tray(every))).toBe(true);
    expect(looksSameTurned(tray({ ...every, left: false, right: false }))).toBe(false);
  });
});
