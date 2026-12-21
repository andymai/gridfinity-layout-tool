import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams, Cutout, Insert } from '../types';
import { DEFAULT_TRAY_BOTTOM } from '../types/base';
import type { CellMask } from '@/shared/utils/cellMask';
import { cutoutDepthFrame, maxPocketDepthMm } from '@/shared/utils/cutoutDepth';
import { raisedShapeMaxHeightMm } from '@/shared/utils/raisedShapes';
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
  planSizeSet(params, sizes, new Set(flipped), 0.4);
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
const insert = (over: Partial<Insert>): Insert => ({
  id: 'coin',
  templateId: null,
  shape: 'circle',
  x: 0,
  y: 0,
  width: 10,
  depth: 10,
  cutDepth: 3,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  ...over,
});
/** The design at 2x2 and `height`, as the planner makes it. */
const at = (design: BinParams, height: number): BinParams =>
  atSize(design, { width: 2, depth: 2, height });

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
    expect(sizeCount(bin(), all)).toBe(720);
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
    expect(set.unbuildable).toEqual([{ width: 2, depth: 2, height: 3, reason: 'room' }]);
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
    // A 1u interior is 39.1 mm wide, so a pocket from 32 to 42 mm crosses its right wall.
    const design = bin({ width: 2, depth: 2, inserts: [insert({ x: 32 })] });
    expect(states(plan(design, ranges(range(1, 2), range(2))))).toEqual(['blocked', 'on']);
  });

  it('measures a turned insert with its width and depth swapped', () => {
    const long = insert({ shape: 'rectangle', width: 60, rotation: 90 });
    const design = bin({ width: 2, depth: 2, inserts: [long] });
    expect(states(plan(design, ranges(range(1, 2), range(2))))).toEqual(['on', 'on']);
    expect(states(plan(design, ranges(range(2), range(1, 2))))).toEqual(['blocked', 'on']);
  });

  it('blocks a footprint where a tilted divider would cross an insert', () => {
    const compartments = { ...DEFAULT_BIN_PARAMS.compartments, cols: 3, cells: [0, 1, 2] };
    const tilt = { compartmentA: 1, compartmentB: 2, offsetStart: -5, offsetEnd: 5 };
    // At 3u the tilted divider runs from 77 to 87 mm in from the left wall.
    const tall = insert({ shape: 'rectangle', x: 76, width: 4, depth: 60 });
    const design = (overrides: (typeof tilt)[]): BinParams =>
      bin({
        width: 2,
        depth: 2,
        compartments: { ...compartments, dividerOverrides: overrides },
        inserts: [tall],
      });
    const sizes = ranges(range(2, 3), range(2));
    expect(states(plan(design([]), sizes))).toEqual(['on', 'on']);
    expect(states(plan(design([tilt]), sizes))).toEqual(['on', 'blocked']);
  });

  it('blocks a footprint where the clearance or the chamfer of a pocket would cross a wall', () => {
    const near = (over: Partial<Cutout>): BinParams =>
      bin({
        style: 'solid',
        width: 2,
        depth: 1,
        height: 6,
        cutouts: [{ ...pocket(5), x: 29, width: 10, depth: 10, ...over }],
      });
    const sizes = ranges(range(1, 2), range(1), range(6));
    expect(states(plan(near({ shape: 'circle' }), sizes))).toEqual(['on', 'on']);
    expect(states(plan(near({ shape: 'circle', clearance: 1 }), sizes))).toEqual(['blocked', 'on']);
    expect(states(plan(near({ chamferWidth: 1 }), sizes))).toEqual(['blocked', 'on']);
    // The worker grows only some shapes by their clearance, and a rectangle is not one of them.
    expect(states(plan(near({ clearance: 1 }), sizes))).toEqual(['on', 'on']);
  });

  it('grows a turned pocket by its chamfer before it turns', () => {
    const turned = (chamferWidth: number): BinParams =>
      bin({
        style: 'solid',
        width: 2,
        depth: 1,
        height: 6,
        cutouts: [{ ...pocket(5), x: 26, width: 10, depth: 10, rotation: 45, chamferWidth }],
      });
    const sizes = ranges(range(1, 2), range(1), range(6));
    expect(states(plan(turned(0), sizes))).toEqual(['on', 'on']);
    expect(states(plan(turned(1), sizes))).toEqual(['blocked', 'on']);
  });

  it('caps the chamfer of a lid hole by the plate that it cuts through', () => {
    const lidded = (x: number): BinParams =>
      bin({
        width: 2,
        depth: 1,
        height: 6,
        lid: {
          ...DEFAULT_BIN_PARAMS.lid,
          enabled: true,
          cutouts: [{ ...pocket(5), x, width: 10, depth: 10, chamferWidth: 2 }],
        },
      });
    // The 1u window is 32.4 mm wide, and a 0.8 mm plate caps the chamfer at 0.8 mm.
    const sizes = ranges(range(1, 2), range(1), range(6));
    expect(states(plan(lidded(21), sizes))).toEqual(['on', 'on']);
    expect(states(plan(lidded(22.2), sizes))).toEqual(['blocked', 'on']);
  });

  it('measures the sharp tip of a path by its miter, past the clearance', () => {
    const corner = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    });
    const arrow = (clearance: number): BinParams =>
      bin({
        style: 'solid',
        width: 2,
        depth: 1,
        height: 6,
        cutouts: [
          {
            ...pocket(5),
            shape: 'path',
            x: 20,
            y: 10,
            width: 17.6,
            depth: 20,
            clearance,
            path: [corner(20, 10), corner(37.6, 20), corner(20, 30)],
          },
        ],
      });
    const sizes = ranges(range(1, 2), range(1), range(6));
    expect(states(plan(arrow(0), sizes))).toEqual(['on', 'on']);
    expect(states(plan(arrow(1), sizes))).toEqual(['blocked', 'on']);
  });

  it('blocks a height that would cut a mesh imprint short', () => {
    const imprint = (cutDepth: number): BinParams =>
      bin({ style: 'solid', height: 6, cutouts: [{ ...pocket(cutDepth), shape: 'mesh' }] });
    const top = (height: number): number =>
      cutoutDepthFrame(at(bin({ style: 'solid' }), height)).solidTopMm;
    const sizes = ranges(range(2), range(2), range(2, 4));
    expect(named(plan(imprint(top(2) - 1), sizes))).toEqual(['2x2x2', '2x2x3', '2x2x4']);
    expect(named(plan(imprint(top(2) + 1), sizes))).toEqual(['2x2x3', '2x2x4']);
  });

  it('blocks a height where a leaning pocket would reach past the floor', () => {
    const room = maxPocketDepthMm(at(bin({ style: 'solid' }), 3));
    const leaning = (leanDeg: number): BinParams =>
      bin({ style: 'solid', height: 6, cutouts: [{ ...pocket(room - 1), leanDeg }] });
    const sizes = ranges(range(2), range(2), range(3, 5));
    expect(named(plan(leaning(0), sizes))).toEqual(['2x2x3', '2x2x4', '2x2x5']);
    expect(named(plan(leaning(45), sizes))).toEqual(['2x2x4', '2x2x5']);
  });

  it('blocks a height that would build a post short', () => {
    const tallest = (height: number): number => raisedShapeMaxHeightMm(at(bin(), height));
    const posted = (cutDepth: number): BinParams =>
      bin({ height: 6, raisedShapes: [{ ...pocket(cutDepth), id: 'post' }] });
    const sizes = ranges(range(2), range(2), range(3, 5));
    expect(named(plan(posted(tallest(3) - 1), sizes))).toEqual(['2x2x3', '2x2x4', '2x2x5']);
    expect(named(plan(posted(tallest(3) + 1), sizes))).toEqual(['2x2x4', '2x2x5']);
  });

  it('blocks a height where a setting that the design builds would drop out', () => {
    const sides = { front: true, back: false, left: false, right: false };
    const slots = bin({ height: 6, wallLabelSlots: { enabled: true, sides, everyCells: 1 } });
    const sizes = ranges(range(2), range(2), range(2, 3));
    expect(named(plan(bin({ height: 6 }), sizes))).toEqual(['2x2x2', '2x2x3']);
    expect(named(plan(slots, sizes))).toEqual(['2x2x3']);
    expect(plan(slots, sizes).unbuildable).toEqual([
      { width: 2, depth: 2, height: 2, reason: 'setting' },
    ]);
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
    expect(set.unbuildable.map(({ reason }) => reason)).toEqual(['size', 'size']);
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
    expect(sizeCount(bin(), fine)).toBe(3);
    expect(plan(bin(), fine).heights).toEqual([2, 2.01, 2.02]);
    expect(sizeCount(bin(), ranges(range(0.5, 1e9, 1e-12), range(1)))).toBeGreaterThan(1e10);
  });

  it('counts a size past the limits as one the design cannot be built at', () => {
    const corner: CellMask = { cols: 2, rows: 2, cells: [1, 1, 1, 0] };
    const set = plan(bin({ cellMask: corner }), ranges(range(-0.5, 1, 1.5), range(1)));
    expect(states(set)).toEqual(['blocked', 'on']);
    expect(set.unbuildable.map(({ width, reason }) => [width, reason])).toEqual([[-0.5, 'size']]);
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
