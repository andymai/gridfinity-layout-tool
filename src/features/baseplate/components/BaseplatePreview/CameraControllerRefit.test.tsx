import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { Camera } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { CameraController } from './CameraController';

const scene = vi.hoisted(() => ({ camera: null as unknown as Camera, frame: () => {} }));

vi.mock('@react-three/fiber', () => ({
  useThree: () => ({
    camera: scene.camera,
    invalidate: () => {},
    size: { width: 800, height: 600 },
    get: () => ({ camera: scene.camera }),
  }),
  useFrame: (frame: () => void) => {
    scene.frame = frame;
  },
}));

const target = new Vector3();
const controlsRef = { current: { target, update: () => {} } as unknown as OrbitControlsType };
const plate = (width: number) => (
  <CameraController
    controlsRef={controlsRef}
    invalidateRef={{ current: null }}
    width={width}
    depth={4}
    gridUnitMm={42}
    gridUnitMmY={42}
    paddingLeft={0}
    paddingRight={0}
    paddingFront={0}
    paddingBack={0}
  />
);
const settle = () => {
  for (let i = 0; i < 25; i++) {
    vi.advanceTimersByTime(16);
    act(() => scene.frame());
  }
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
  target.set(0, 0, 0);
});
afterEach(() => vi.useRealTimers());

it.each([
  ['perspective', () => new PerspectiveCamera(45)],
  ['parallel', () => new OrthographicCamera(-400, 400, 300, -300)],
])('frames a much larger plate from the same angle in a %s view', (_name, create) => {
  const camera = create();
  scene.camera = camera;
  const { rerender } = render(plate(4));
  target.set(80, 0, 2.325);
  camera.position.set(80, -30, 102.325);
  const zoom = camera.zoom;

  rerender(plate(16));
  settle();

  expect(target.toArray()).toEqual([0, 0, 2.325]);
  const eye = camera.position.clone().sub(target);
  expect(eye.normalize().toArray()).toEqual(
    new Vector3(0, -30, 100)
      .normalize()
      .toArray()
      .map((v) => expect.closeTo(v, 5))
  );
  if (camera instanceof OrthographicCamera) expect(camera.zoom).toBeLessThan(zoom);
  else expect(camera.position.distanceTo(target)).toBeGreaterThan(400);
});
