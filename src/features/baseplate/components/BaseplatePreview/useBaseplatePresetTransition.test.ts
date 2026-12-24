import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import type { CameraDirection } from '@/shared/utils/cameraPresets';
import { distanceToOrthoZoom, viewDistance } from '@/shared/utils/cameraProjection';
import type { WholeFrame } from './useBaseplatePresetTransition';
import { useBaseplatePresetTransition } from './useBaseplatePresetTransition';

const MIDDLE: CameraDirection = [0, 0, 2.5];
const CORNER: CameraDirection = [80, 60, 2.5];

const perspective = () => new PerspectiveCamera(45);
const parallel = () => new OrthographicCamera(-300, 300, 300, -300);

/** A view of the corner from close by, of a plate that asks for `whole` in a square window. */
function closeUp(camera: PerspectiveCamera | OrthographicCamera, whole = 600) {
  const viewport = { clientWidth: 600, clientHeight: 600 };
  const controls = { object: camera, target: new Vector3(...CORNER), domElement: viewport };
  // As the real ones, at least 9 degrees from straight above the target.
  const update = (): void => {
    const { x, y, z } = controls.object.position.clone().sub(controls.target);
    const distance = Math.hypot(x, y, z);
    const aside = Math.hypot(x, y);
    const least = distance * Math.sin(Math.PI * 0.05);
    if (aside >= least || z < 0) return;
    const out = aside > 0 ? least / aside : 0;
    const height = Math.sqrt(distance ** 2 - least ** 2);
    controls.object.position
      .set(aside > 0 ? x * out : 0, aside > 0 ? y * out : -least, height)
      .add(controls.target);
  };
  Object.assign(controls, { update });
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
    return { target: target.toArray(), angle, distance: viewDistance(controlsRef.current, 45) };
  };
  return { ...result.current, controls, controlsRef, viewport, rerender, view };
}

const FRAME_MS = 8;
const wait = (ms: number) => vi.advanceTimersByTime(ms);
const FROM_ABOVE = new Vector3(0, -80, 120).normalize();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  // A fast screen: small steps are the ones that stop at the pole.
  vi.stubGlobal('requestAnimationFrame', (step: () => void) => setTimeout(step, FRAME_MS));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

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

  it('knows where it is heading, also when it keeps its angle', () => {
    const { moveCamera, reframe, heading, view } = closeUp(create());
    expect(heading()).toBeNull();
    reframe(false);
    wait(50);
    const { angle } = view();
    expect(new Vector3(...(heading() ?? [0, 0, 0])).normalize().angleTo(angle)).toBeCloseTo(0);
    moveCamera([1, 0, 0]);
    wait(100);
    expect(heading()).toEqual([1, 0, 0]);
    wait(600);
    expect(heading()).toBeNull();
  });

  it('shows the whole plate from the same angle', () => {
    const { reframe, view } = closeUp(create());
    reframe(true);
    wait(400);
    expect(view().target).toEqual(MIDDLE);
    expect(view().angle.distanceTo(FROM_ABOVE)).toBeLessThan(1e-4);
    expect(view().distance).toBeCloseTo(600);
  });

  it('ends on the whole plate in the other projection', () => {
    const { reframe, controls, view } = closeUp(create());
    reframe(true);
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
    reframe(true);
    wait(100);
    const { object, target } = controls;
    object.position.set(target.x, target.y - object.position.distanceTo(target), target.z);
    wait(300);
    expect(view().angle.y).toBeCloseTo(-1);
  });

  it('goes to a close-up without a look at the whole plate', () => {
    const { reframe, moveCamera, view } = closeUp(create());
    const start = view().distance;
    reframe(true);
    wait(100);
    const before = view().distance;
    expect(before).toBeGreaterThan(start);
    moveCamera('isometric', () => ({ center: CORNER, distance: 100 }));
    reframe(false);
    for (let i = 0; i < 35; i++) {
      wait(16);
      expect(view().distance).toBeLessThanOrEqual(before);
    }
    expect(view().target).toEqual(CORNER);
    expect(view().distance).toBeCloseTo(100);
  });

  it('never moves further away for a part than for the whole plate', () => {
    const { moveCamera, view } = closeUp(create(), 80);
    moveCamera([1, 0, 0], () => ({ center: CORNER, distance: 170 }));
    wait(600);
    expect(view().target).toEqual(CORNER);
    expect(view().distance).toBeCloseTo(80);
  });

  it('shows a plate whole that changes size on the way to a close-up', () => {
    const { reframe, moveCamera, rerender, view } = closeUp(create());
    moveCamera('isometric', () => ({ center: CORNER, distance: 100 }));
    wait(100);
    rerender({ distance: 1500 });
    reframe(true);
    wait(800);
    expect(view().target).toEqual(MIDDLE);
    expect(view().distance).toBeCloseTo(1500);
  });

  it('gets through a canvas without a width', () => {
    const { reframe, viewport, view } = closeUp(create());
    reframe(true);
    wait(100);
    viewport.clientWidth = 0;
    wait(100);
    viewport.clientWidth = 600;
    wait(200);
    expect(view().distance).toBeCloseTo(600);
  });

  it('goes around the plate to its back, not over the top', () => {
    const { moveCamera, controls, view } = closeUp(create());
    controls.object.position.set(80, -140, 62.5);
    const height = view().angle.z;
    moveCamera([0, 1, 0.3]);
    for (let ms = 0; ms < 700; ms += FRAME_MS) {
      wait(FRAME_MS);
      expect(view().angle.z).toBeLessThan(height + 0.05);
    }
    expect(view().angle.y).toBeGreaterThan(0.9);
  });

  it.each([-20, 20])('takes the short way to the back from %s mm beside it', (aside) => {
    const { moveCamera, controls, view } = closeUp(create());
    controls.object.position.set(80 + aside, 160, 42.5);
    moveCamera([0, 1, 0]);
    for (let i = 0; i < 80; i++) {
      wait(FRAME_MS);
      expect(view().angle.y).toBeGreaterThan(0.8);
    }
    expect(view().angle.y).toBeCloseTo(1);
  });

  it('turns over the top without a stop', () => {
    const { moveCamera, controls, view } = closeUp(create());
    controls.object.position.set(80, 60 + 95, 2.5 + 30);
    moveCamera([0, -1, 0.3]);
    let stillMs = 0;
    for (let ms = 0; ms < 350; ms += FRAME_MS) {
      const before = view().angle;
      wait(FRAME_MS);
      if (view().angle.distanceTo(before) < 1e-3) stillMs += FRAME_MS;
    }
    expect(stillMs).toBeLessThan(60);
    wait(200);
    expect(view().angle.y).toBeLessThan(-0.9);
  });
});

it('sizes a parallel view for the height that its camera has', () => {
  const camera = parallel();
  const { reframe, viewport } = closeUp(camera);
  reframe(true);
  wait(290);
  viewport.clientHeight = 300;
  wait(20);
  expect(camera.zoom).toBeCloseTo(distanceToOrthoZoom(600, 45, 600));
});

it('frames the plate for the way that it is turned at the end', () => {
  const eyes: unknown[] = [];
  const controls = {
    object: perspective(),
    target: new Vector3(),
    domElement: { clientWidth: 600, clientHeight: 600 },
    update: vi.fn(),
  };
  controls.object.position.set(300, 0, 100);
  const controlsRef = { current: controls as unknown as OrbitControlsType };
  const { result } = renderHook(() =>
    useBaseplatePresetTransition(controlsRef, { current: null }, (_aspect, eye) => {
      eyes.push(eye);
      return { center: [0, 0, 0], distance: 300 };
    })
  );
  result.current.reframe(true);
  expect(eyes.at(-1)).toEqual([300, 0, 100]);
  result.current.moveCamera('side');
  expect(eyes.at(-1)).toEqual([1, 0, 0.3]);
});
