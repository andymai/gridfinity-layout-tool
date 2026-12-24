import { describe, expect, it } from 'vitest';
import type { CutBox, CutPlacement } from './cutPlacement';
import { sphereFramingDistance } from '@/shared/utils/cameraPresets';
import { CUT_AXES, cutOffset, cutPlane, cutRange, sideOfCut, viewOfCut } from './cutPlacement';
import { CAMERA_PRESETS, viewDirection } from '@/shared/utils/cameraPresets';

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

describe('viewOfCut', () => {
  const inside = { x: 0, y: 0, z: 17 };
  const sees = (placement: CutPlacement, eye: readonly [number, number, number]): boolean => {
    const plane = cutPlane(placement, BODY, cutOffset(placement, BODY, cutRange('x', BODY, BODY)));
    const [x, y, z] = eye.map((v) => v * 1000);
    return sideOfCut(plane, { x: inside.x + x, y: inside.y + y, z: inside.z + z }) < 0;
  };

  it.each(CUT_AXES.flatMap((axis) => [false, true].map((flipped) => ({ axis, flipped }))))(
    'turns to the open side of a $axis cut, flipped: $flipped',
    (over) => {
      const placement = cut(over);
      const [x, y, z] = CAMERA_PRESETS.isometric;
      const behind = (
        [
          [x, y, z],
          [-x, -y, -z],
        ] as const
      ).find((eye) => !sees(placement, eye));
      const view = viewOfCut(placement, behind ?? [0, 0, 0]);
      expect(view).not.toBeNull();
      if (view) expect(sees(placement, viewDirection(view))).toBe(true);
    }
  );

  it('leaves a camera alone that sees the face already', () => {
    expect(viewOfCut(cut({ axis: 'y' }), [0, -1, 0.5])).toBeNull();
    expect(viewOfCut(cut({ axis: 'z' }), [0, 0, 300])).toBeNull();
  });

  it('leaves alone only views that stand before a cut at the far end, once they frame all of it', () => {
    const halfLength = 168;
    const distance = sphereFramingDistance(halfLength, 45);
    for (let degrees = 0; degrees <= 90; degrees++) {
      const turn = (degrees * Math.PI) / 180;
      const eye = [Math.sin(turn), -Math.cos(turn), 0] as const;
      if (viewOfCut(cut({ axis: 'x' }), eye)) continue;
      expect(eye[0] * distance).toBeGreaterThan(halfLength);
    }
  });

  it('turns a camera that sees the face almost from its edge', () => {
    expect(viewOfCut(cut({ axis: 'y' }), CAMERA_PRESETS.top)).toBe('isometric');
  });
});
