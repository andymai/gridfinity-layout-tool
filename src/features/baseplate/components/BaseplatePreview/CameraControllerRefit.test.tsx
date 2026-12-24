import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { Camera } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { orthoZoomToDistance } from '@/shared/utils/cameraProjection';
import { CameraController } from './CameraController';
import { calculateIdealDistance } from './cameraUtils';

const scene = vi.hoisted(() => ({
  camera: null as unknown as Camera,
  frame: () => {},
  width: 800,
}));

vi.mock('@react-three/fiber', () => ({
  useThree: () => ({
    camera: scene.camera,
    invalidate: () => {},
    size: { width: scene.width, height: 600 },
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
const settle = (frames = 25) => {
  for (let i = 0; i < frames; i++) {
    vi.advanceTimersByTime(16);
    act(() => scene.frame());
  }
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
  target.set(0, 0, 0);
  scene.width = 800;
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

const parallel = () => new OrthographicCamera(-400, 400, 300, -300);
/** The distance at which a perspective view shows as much. */
const shown = (camera: Camera) =>
  camera instanceof OrthographicCamera
    ? orthoZoomToDistance(camera.zoom, 45, 600)
    : camera.position.distanceTo(target);

it.each([
  ['parallel to perspective', parallel, () => new PerspectiveCamera(45)],
  ['perspective to parallel', () => new PerspectiveCamera(45), parallel],
])('ends on the whole plate after a switch from %s on the way', (_name, before, after) => {
  scene.camera = before();
  const { rerender } = render(plate(4));
  rerender(plate(16));
  settle(5);

  const next = after();
  next.position.set(0, -30, 100);
  scene.camera = next;
  rerender(plate(16));
  settle();
  expect(shown(next)).toBeCloseTo(
    calculateIdealDistance(16, 4, 42, 0, 0, 0, 0, 45, 800 / 600, 42),
    1
  );
});

it('leaves a turn of the camera during the move to whoever makes it', () => {
  const camera = parallel();
  scene.camera = camera;
  const { rerender } = render(plate(4));
  rerender(plate(16));
  settle(5);
  camera.position.set(0, -100, 0).add(target);
  settle();
  expect(camera.position.clone().sub(target).normalize().y).toBeCloseTo(-1);
});

it('keeps a close-up when only the window changes, but frames a whole plate again', () => {
  const camera = new PerspectiveCamera(45);
  scene.camera = camera;
  const { rerender } = render(plate(16));
  const whole = shown(camera);

  scene.width = 400;
  rerender(plate(16));
  settle();
  expect(shown(camera)).toBeGreaterThan(whole * 1.1);

  target.set(80, 0, 2);
  camera.position.set(80, -30, 60);
  scene.width = 200;
  rerender(plate(16));
  settle();
  expect(target.toArray()).toEqual([80, 0, 2]);
  expect(camera.position.toArray()).toEqual([80, -30, 60]);
});
