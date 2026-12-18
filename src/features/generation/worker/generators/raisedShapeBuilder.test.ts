import { describe, expect, it } from 'vitest';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { raisedShapeMaxHeightMm } from '@/shared/utils/raisedShapes';
import { deriveDimensions } from './pipeline/context';
import {
  RAISED_ROOT_OVERLAP_MM,
  floorRaiseGrid,
  raiseUnder,
  raisedBuildList,
} from './raisedShapeBuilder';

const FRAME = { floorZ: 1.2, ceilingZ: 38 };

function shape(over: Partial<Cutout> = {}): Cutout {
  return {
    id: 'peg',
    shape: 'circle',
    x: 10,
    y: 10,
    width: 8,
    depth: 8,
    cutDepth: 20,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...over,
  };
}

describe('raisedBuildList', () => {
  it('lengthens each post by the root overlap', () => {
    const [built] = raisedBuildList([shape()], FRAME);
    expect(built.cutDepth).toBeCloseTo(20 + RAISED_ROOT_OVERLAP_MM);
  });

  it('holds the top under the ceiling', () => {
    const [built] = raisedBuildList([shape({ cutDepth: 500 })], FRAME);
    expect(built.cutDepth).toBeCloseTo(FRAME.ceilingZ - FRAME.floorZ + RAISED_ROOT_OVERLAP_MM);
  });

  it('widens a root flare by the overlap so it meets the floor at the width set', () => {
    expect(raisedBuildList([shape({ chamferWidth: 2 })], FRAME)[0].chamferWidth).toBeCloseTo(
      2 + RAISED_ROOT_OVERLAP_MM
    );
    expect(raisedBuildList([shape()], FRAME)[0].chamferWidth).toBe(0);
  });

  it('strips what only a pocket means', () => {
    const [built] = raisedBuildList(
      [
        shape({
          clearance: 0.4,
          leanDeg: 20,
          depthMode: 'through',
          floorMm: 2,
          cradle: true,
          finger: { bottom: 'flat' },
          openSides: [{ side: 'front', widthMm: 5 }],
        }),
      ],
      FRAME
    );
    expect(built.clearance).toBe(0);
    expect(built.leanDeg).toBe(0);
    for (const key of ['depthMode', 'floorMm', 'cradle', 'finger', 'openSides', 'split']) {
      expect(built).not.toHaveProperty(key);
    }
  });

  it('skips hidden shapes, kinds that cannot stand and flat ones', () => {
    const list = raisedBuildList(
      [
        shape({ id: 'hidden', hidden: true }),
        shape({ id: 'mesh', shape: 'mesh' }),
        shape({ id: 'text', shape: 'text' }),
        shape({ id: 'flat', cutDepth: 0 }),
        shape({ id: 'kept' }),
      ],
      FRAME
    );
    expect(list.map((c) => c.id)).toEqual(['kept']);
  });

  it('builds nothing when the floor is at the ceiling', () => {
    expect(raisedBuildList([shape()], { floorZ: 5, ceilingZ: 5 })).toEqual([]);
  });
});

describe('raisedShapeMaxHeightMm', () => {
  const cases: [string, Partial<BinParams>, Partial<BinParams['base']>][] = [
    ['a lipped 6u bin', { height: 6 }, { stackingLip: true }],
    ['a lipless 3u bin', { height: 3 }, { stackingLip: false }],
    ['a low-profile base', { height: 4 }, { lowProfile: true }],
    ['a flat base', { height: 5 }, { style: 'flat' }],
    ['a thick wall', { height: 6, wallThickness: 2.4 }, {}],
    ['a 2u bin', { height: 2 }, {}],
  ];
  it.each(cases)('agrees with the worker on %s', (_name, over, base) => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      ...over,
      base: { ...DEFAULT_BIN_PARAMS.base, ...base },
    };
    const dim = deriveDimensions(params, false);
    expect(raisedShapeMaxHeightMm(params)).toBeCloseTo(dim.interiorHeight - dim.floorThickness, 6);
  });
});

describe('floor raises', () => {
  // Two compartments across an 80 x 40 mm cavity, the left one raised 10 mm.
  const params: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    compartments: {
      ...DEFAULT_BIN_PARAMS.compartments,
      cols: 2,
      rows: 1,
      cells: [0, 1],
      thickness: 1.2,
      floorRaises: [10, null],
    },
  };
  const grid = floorRaiseGrid(params, 80, 40, FRAME.floorZ, FRAME.ceilingZ);
  // A box in the cavity-centred frame, from the interior's front-left corner.
  const box = (x0: number, x1: number) => ({ xMin: x0 - 40, xMax: x1 - 40, yMin: -5, yMax: 5 });

  it('reads no grid when no compartment is raised', () => {
    expect(
      floorRaiseGrid(DEFAULT_BIN_PARAMS, 80, 40, FRAME.floorZ, FRAME.ceilingZ)
    ).toBeUndefined();
    expect(raiseUnder(undefined, box(0, 10), Math.min)).toBe(0);
  });

  it('gives each box the floor of the cells under it', () => {
    expect(raiseUnder(grid, box(5, 15), Math.min)).toBe(10);
    expect(raiseUnder(grid, box(50, 60), Math.min)).toBe(0);
    expect(raiseUnder(grid, box(30, 50), Math.min)).toBe(0);
    expect(raiseUnder(grid, box(30, 50), Math.max)).toBe(10);
  });

  it('keeps a box that reaches only into the divider on its own floor', () => {
    expect(raiseUnder(grid, box(30, 40.5), Math.min)).toBe(10);
  });

  it('caps the height under the ceiling above the highest floor a copy stands on', () => {
    const frame = { ...FRAME, floorRaises: grid };
    const room = FRAME.ceilingZ - FRAME.floorZ;
    const [high] = raisedBuildList([shape({ x: 5, y: 15, cutDepth: 500 })], frame);
    expect(high.cutDepth).toBeCloseTo(room - 10 + RAISED_ROOT_OVERLAP_MM);
    const [low] = raisedBuildList([shape({ x: 50, y: 15, cutDepth: 500 })], frame);
    expect(low.cutDepth).toBeCloseTo(room + RAISED_ROOT_OVERLAP_MM);
  });

  it('caps a shape across a divider by the lower floor it stands on', () => {
    const frame = { ...FRAME, floorRaises: grid };
    const room = FRAME.ceilingZ - FRAME.floorZ;
    const [spine] = raisedBuildList(
      [shape({ shape: 'rectangle', x: 30, y: 15, width: 20, depth: 2, cutDepth: 500 })],
      frame
    );
    expect(spine.cutDepth).toBeCloseTo(room + RAISED_ROOT_OVERLAP_MM);
  });

  it('gives every member of a group one cap, across the copies of its repeat', () => {
    const frame = { ...FRAME, floorRaises: grid };
    const room = FRAME.ceilingZ - FRAME.floorZ;
    // The repeat sits on the bore only; its second copy lands on the raised floor.
    const repeat = {
      mode: 'grid' as const,
      cols: 2,
      rows: 1,
      pitchX: -40,
      pitchY: 0,
      count: 1,
      radius: 0,
      startAngle: 0,
      rotateToCenter: false,
    };
    const list = raisedBuildList(
      [
        shape({
          id: 'outer',
          x: 50,
          y: 15,
          width: 20,
          depth: 20,
          groupId: 'tube',
          groupOp: 'subtract',
          cutDepth: 500,
        }),
        shape({
          id: 'bore',
          x: 55,
          y: 20,
          width: 10,
          depth: 10,
          groupId: 'tube',
          groupOp: 'subtract',
          cutDepth: 500,
          array: repeat,
        }),
      ],
      frame
    );
    expect(list.map((c) => c.cutDepth)).toEqual([
      room - 10 + RAISED_ROOT_OVERLAP_MM,
      room - 10 + RAISED_ROOT_OVERLAP_MM,
    ]);
  });
});
