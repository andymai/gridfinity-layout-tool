import { beforeEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { CameraController } from './CameraController';

const scene = vi.hoisted(() => ({ camera: {}, width: 600 }));

vi.mock('@react-three/fiber', () => ({
  useThree: () => ({
    camera: scene.camera,
    invalidate: () => {},
    size: { width: scene.width, height: 600 },
    get: () => ({ camera: scene.camera }),
  }),
}));

const reframe = vi.fn();
let camera = new PerspectiveCamera(45);
const target = new Vector3();

/** A plate that asks for `distance` in a square window. */
function plate(distance: number, size = String(distance)) {
  const controls = { object: camera, target, update: () => {} } as unknown as OrbitControlsType;
  return (
    <CameraController
      controlsRef={{ current: controls }}
      invalidateRef={{ current: null }}
      whole={(aspect) => ({ center: [0, 0, 2], distance: distance / Math.min(1, aspect) })}
      plateSize={size}
      reframe={reframe}
    />
  );
}

const look = (at: readonly [number, number, number], distance: number) => {
  target.set(...at);
  camera.position.set(at[0], at[1], at[2] + distance);
};

beforeEach(() => {
  camera = new PerspectiveCamera(45);
  scene.camera = camera;
  scene.width = 600;
  reframe.mockClear();
});

it('starts on the whole plate', () => {
  render(plate(500));
  expect(target.toArray()).toEqual([0, 0, 2]);
  expect(camera.position.distanceTo(target)).toBeCloseTo(500);
  expect(reframe).not.toHaveBeenCalled();
});

it('frames the plate again after a change of size that shows', () => {
  const { rerender } = render(plate(500));
  rerender(plate(530));
  expect(reframe).not.toHaveBeenCalled();
  look([80, 0, 2], 100);
  rerender(plate(1000));
  expect(reframe).toHaveBeenCalledExactlyOnceWith(true);
});

it('frames a whole plate again in a narrower window, also when it is panned', () => {
  const { rerender } = render(plate(500));
  look([5, 0, 2], 500);
  scene.width = 300;
  rerender(plate(500));
  expect(reframe).toHaveBeenCalledExactlyOnceWith(false);
});

it('leaves a close-up alone while the plates of a stack move apart', () => {
  const { rerender } = render(plate(500, 'stack'));
  look([80, 0, 2], 100);
  rerender(plate(800, 'stack'));
  expect(reframe).not.toHaveBeenCalled();
  look([0, 0, 2], 500);
  rerender(plate(1200, 'stack'));
  expect(reframe).toHaveBeenCalledOnce();
});

it('leaves a close-up alone in a narrower window', () => {
  const { rerender } = render(plate(500));
  look([80, 0, 2], 100);
  scene.width = 300;
  rerender(plate(500));
  expect(reframe).not.toHaveBeenCalled();
});
