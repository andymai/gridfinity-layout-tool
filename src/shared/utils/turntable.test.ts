import { expect, it } from 'vitest';
import { turntableAngles, turntableOffset } from './turntable';
import { CAMERA_PRESETS } from './cameraPresets';

it('gives back the offset that it took apart', () => {
  for (const [x, y, z] of [
    [30, -40, 50],
    [-30, 40, -5],
    [0, 80, 0],
    [0, -1, 100],
  ] as const) {
    const back = turntableOffset(turntableAngles(x, y, z));
    expect(back.x).toBeCloseTo(x);
    expect(back.y).toBeCloseTo(y);
    expect(back.z).toBeCloseTo(z);
  }
});

it('turns around the vertical axis, from the front', () => {
  expect(turntableAngles(0, -1, 0).theta).toBeCloseTo(0);
  expect(turntableAngles(1, 0, 0).theta).toBeCloseTo(Math.PI / 2);
  expect(Math.abs(turntableAngles(0, 1, 0).theta)).toBeCloseTo(Math.PI);
  expect(turntableAngles(0, 0, 1).phi).toBeCloseTo(0);
});

it('lets the view from above face the same way as the front', () => {
  expect(turntableAngles(...CAMERA_PRESETS.top).theta).toBeCloseTo(0);
});
