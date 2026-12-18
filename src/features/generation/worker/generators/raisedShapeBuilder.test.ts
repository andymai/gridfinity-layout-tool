import { describe, expect, it } from 'vitest';
import type { Cutout } from '@/shared/types/bin';
import { RAISED_ROOT_OVERLAP_MM, raisedBuildList } from './raisedShapeBuilder';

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
