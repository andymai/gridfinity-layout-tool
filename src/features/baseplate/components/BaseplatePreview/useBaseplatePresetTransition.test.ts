import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import type { CameraDirection } from '@/shared/utils/cameraPresets';
import { viewDistance } from './cameraUtils';
import type { WholeFrame } from './useBaseplatePresetTransition';
import { useBaseplatePresetTransition } from './useBaseplatePresetTransition';

const MIDDLE: CameraDirection = [0, 0, 2.5];
const CORNER: CameraDirection = [80, 60, 2.5];

const perspective = () => new PerspectiveCamera(45);
const parallel = () => new OrthographicCamera(-400, 400, 300, -300);

/** A view of the corner from close by, of a plate that asks for `whole` in a square window. */
function closeUp(camera: PerspectiveCamera | OrthographicCamera, whole = 600) {
  const viewport = { clientWidth: 600, clientHeight: 600 };
  const controls = { object: camera, target: new Vector3(...CORNER), domElement: viewport };
  Object.assign(controls, { update: () => {} });
  camera.position.set(80, -20, 122.5);
  if (camera instanceof OrthographicCamera) camera.zoom = 5;
  const controlsRef = { current: controls as unknown as OrbitControlsType };
  const { result, rerender } = renderHook(
    ({ distance }) =>
      useBaseplatePresetTransition(controlsRef, { current: null }, ((aspect) => ({
        center: MIDDLE,
        distance: distance / Math.min(1, aspect),
      })) satisfies WholeFrame),
    { initialProps: { distance: whole } }
  );
  const view = () => {
    const { object, target } = controlsRef.current;
    const angle = object.position.clone().sub(target).normalize();
    return { target: target.toArray(), angle, distance: viewDistance(controlsRef.current) };
  };
  return { ...result.current, controls, controlsRef, viewport, rerender, view };
}

const wait = (ms: number) => vi.advanceTimersByTime(ms);
const FROM_ABOVE = new Vector3(0, -80, 120).normalize();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});
afterEach(() => vi.useRealTimers());

describe.each([
  ['perspective', perspective, parallel],
  ['parallel', parallel, perspective],
])('the camera of a %s view', (_name, create, other) => {
  it('turns to a view of the whole plate', () => {
    const { moveCamera, view } = closeUp(create());
    moveCamera([1, 0, 0]);
    wait(600);
    expect(view().target).toEqual(MIDDLE);
    expect(view().angle.x).toBeCloseTo(1);
    expect(view().distance).toBeCloseTo(600);
  });

  it('shows the whole plate from the same angle', () => {
    const { reframe, view } = closeUp(create());
    reframe();
    wait(400);
    expect(view().target).toEqual(MIDDLE);
    expect(view().angle.distanceTo(FROM_ABOVE)).toBeLessThan(1e-4);
    expect(view().distance).toBeCloseTo(600);
  });

  it('ends on the whole plate in the other projection', () => {
    const { reframe, controls, view } = closeUp(create());
    reframe();
    wait(100);
    const camera = other();
    camera.position.copy(controls.object.position);
    controls.object = camera;
    wait(300);
    expect(view().target).toEqual(MIDDLE);
    expect(view().distance).toBeCloseTo(600);
  });

  it('fits the window and the plate as they are at the end', () => {
    const { moveCamera, viewport, rerender, view } = closeUp(create());
    moveCamera('top');
    wait(100);
    viewport.clientWidth = 300;
    rerender({ distance: 900 });
    wait(500);
    expect(view().distance).toBeCloseTo(1800);
  });

  it('keeps an orbit that happens on the way', () => {
    const { reframe, controls, view } = closeUp(create());
    reframe();
    wait(100);
    const { object, target } = controls;
    object.position.set(target.x, target.y - object.position.distanceTo(target), target.z);
    wait(300);
    expect(view().angle.y).toBeCloseTo(-1);
  });

  it('goes to a close-up without a look at the whole plate', () => {
    const { reframe, moveCamera, view } = closeUp(create());
    const start = view().distance;
    reframe();
    wait(100);
    const before = view().distance;
    expect(before).toBeGreaterThan(start);
    moveCamera('isometric', { center: CORNER, distance: 100 });
    reframe();
    for (let i = 0; i < 35; i++) {
      wait(16);
      expect(view().distance).toBeLessThanOrEqual(before);
    }
    expect(view().target).toEqual(CORNER);
    expect(view().distance).toBeCloseTo(100);
  });
});
