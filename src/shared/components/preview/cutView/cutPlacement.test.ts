import { describe, expect, it } from 'vitest';
import type { CutBox, CutPlacement } from './cutPlacement';
import { cutOffset, cutPlane, cutRange, sideOfCut } from './cutPlacement';

const BODY: CutBox = { min: [-63, -42, 0], max: [63, 42, 35] };
const cut = (over: Partial<CutPlacement>): CutPlacement => ({
  axis: 'y',
  offsetMm: null,
  flipped: false,
  ...over,
});

describe('cutPlane', () => {
  it.each([
    ['front', cut({ axis: 'y' }), { x: 0, y: 40, z: 5 }, { x: 0, y: -40, z: 5 }],
    ['side', cut({ axis: 'x' }), { x: -60, y: 0, z: 5 }, { x: 60, y: 0, z: 5 }],
    ['top', cut({ axis: 'z' }), { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 34 }],
  ])('takes away the half on the %s, where the camera starts', (_, placement, stays, goes) => {
    const plane = cutPlane(placement, BODY, cutOffset(placement, BODY, cutRange('x', BODY, BODY)));
    expect(sideOfCut(plane, stays)).toBeGreaterThan(0);
    expect(sideOfCut(plane, goes)).toBeLessThan(0);
  });

  it('swaps the halves when flipped, at the same place', () => {
    const plain = cutPlane(cut({ axis: 'x' }), BODY, 30);
    const flipped = cutPlane(cut({ axis: 'x', flipped: true }), BODY, 30);
    for (const x of [-60, -33.5, 0, 60]) {
      expect(sideOfCut(flipped, { x, y: 0, z: 0 })).toBeCloseTo(
        -sideOfCut(plain, { x, y: 0, z: 0 })
      );
    }
  });

  it('never lies in a face on a round number', () => {
    const plane = cutPlane(cut({ axis: 'x' }), BODY, 21);
    expect(sideOfCut(plane, { x: -42, y: 0, z: 0 })).not.toBe(0);
  });
});

describe('cutOffset', () => {
  const range = cutRange('y', BODY, BODY);

  it('uses the design’s own start until the cut is moved, then the middle', () => {
    expect(cutOffset(cut({}), BODY, range, { y: 21 })).toBe(21);
    expect(cutOffset(cut({}), BODY, range)).toBe(42);
    expect(cutOffset(cut({ offsetMm: 10 }), BODY, range, { y: 21 })).toBe(10);
  });

  it('stays inside a body that shrank under it', () => {
    const small: CutBox = { min: [-21, -21, 0], max: [21, 21, 35] };
    expect(cutOffset(cut({ offsetMm: 80 }), small, cutRange('y', small, small))).toBe(41.8);
  });
});

it('reaches as far as the model does, measured from the body', () => {
  const model: CutBox = { min: [-63, -42, -5], max: [90, 42, 70] };
  expect(cutRange('x', BODY, model)).toEqual({ min: 0.2, max: 152.8 });
  expect(cutRange('z', BODY, model)).toEqual({ min: -4.8, max: 69.8 });
});
