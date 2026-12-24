import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { Box3, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import {
  distanceToOrthoZoom,
  orthoZoomToDistance,
  viewDistance,
} from '@/shared/utils/cameraProjection';
import { ORBIT_LIMITS } from '@/shared/utils/cameraPresets';
import { CAMERA_FOV, framingCenter, usePresetTransition } from './previewCanvasCamera';
import { binFramingBox } from './previewFraming';

const UP = new Vector3(0, 0, 1);

const controlsOf = (camera: PerspectiveCamera | OrthographicCamera): OrbitControlsType => {
  camera.position.set(0, -200, 120);
  const domElement = { clientWidth: 600, clientHeight: 600 };
  const controls = { object: camera, target: new Vector3(), domElement, update: vi.fn() };
  return controls as unknown as OrbitControlsType;
};

function renderTurn(camera: PerspectiveCamera | OrthographicCamera = new PerspectiveCamera(45)) {
  const controlsRef: { current: OrbitControlsType | null } = { current: controlsOf(camera) };
  const { result } = renderHook(() =>
    usePresetTransition(controlsRef, { current: null }, 2, 2, 3, 42, 7)
  );
  const way = (): Vector3 => {
    const { object, target } = controlsRef.current ?? controlsOf(new PerspectiveCamera());
    return object.position.clone().sub(target).normalize();
  };
  const distance = (): number =>
    viewDistance(controlsRef.current ?? controlsOf(new PerspectiveCamera()), CAMERA_FOV);
  return { ...result.current, controlsRef, way, distance };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  vi.stubGlobal('requestAnimationFrame', (step: () => void) => setTimeout(step, 8));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('turns the camera of the other projection when that takes over on the way', () => {
  const { moveToView, controlsRef, way } = renderTurn();
  moveToView([1, 0, 0]);
  vi.advanceTimersByTime(100);
  controlsRef.current = null;
  vi.advanceTimersByTime(16);
  controlsRef.current = controlsOf(new OrthographicCamera());
  vi.advanceTimersByTime(600);
  expect(way().x).toBeCloseTo(1);
});

it('knows where it is heading, and where it will stand', () => {
  const { moveToView, heading, landing, controlsRef } = renderTurn();
  expect(heading()).toBeNull();
  expect(landing()).toBeNull();
  moveToView([2, 0, 0]);
  vi.advanceTimersByTime(100);
  expect(heading()).toEqual([2, 0, 0]);
  const spot = landing();
  vi.advanceTimersByTime(600);
  expect(heading()).toBeNull();
  expect(landing()).toBeNull();
  expect(spot?.distanceTo(controlsRef.current?.object.position ?? new Vector3())).toBeCloseTo(0);
});

it('knows that the controls stop short of straight down', () => {
  const { moveToView, landing } = renderTurn();
  moveToView('top');
  const spot = landing();
  const fromTop = spot?.sub(framingCenter(binFramingBox(2, 2, 3, 42, 7))).angleTo(UP) ?? 0;
  expect(fromTop).toBeCloseTo(ORBIT_LIMITS.minPolarAngle);
});

it('goes around the bin to its back, not over the top', () => {
  const { moveToView, controlsRef, way } = renderTurn();
  controlsRef.current?.object.position.set(0, -200, 60);
  const height = way().z;
  moveToView([0, 1, 0.3]);
  for (let frame = 0; frame < 80; frame++) {
    vi.advanceTimersByTime(8);
    expect(way().z).toBeLessThan(height + 0.05);
  }
  expect(way().y).toBeGreaterThan(0.9);
});

it('takes the short way around', () => {
  const { moveToView, controlsRef, way } = renderTurn();
  controlsRef.current?.object.position.set(-60, 190, 20);
  moveToView([0.3, 1, 0]);
  for (let frame = 0; frame < 80; frame++) {
    vi.advanceTimersByTime(8);
    expect(way().y).toBeGreaterThan(0.9);
  }
  expect(way().x).toBeGreaterThan(0.2);
});

it('starts from where the camera looks', () => {
  const { moveToView, controlsRef } = renderTurn();
  const controls = controlsRef.current;
  controls?.target.set(60, 0, 0);
  controls?.object.position.set(60, -200, 60);
  moveToView([0, -1, 0.3]);
  expect(controls?.target.x).toBeGreaterThan(55);
  vi.advanceTimersByTime(600);
  expect(controls?.target.x).toBeCloseTo(0);
});

it('frames the bin in a parallel view that was zoomed in', () => {
  const camera = new OrthographicCamera(-300, 300, 300, -300);
  camera.zoom = 40;
  const { moveToView, controlsRef } = renderTurn(camera);
  moveToView([1, 0, 0]);
  vi.advanceTimersByTime(600);
  const { object, target } = controlsRef.current ?? controlsOf(camera);
  expect(camera.zoom).toBeCloseTo(
    distanceToOrthoZoom(object.position.distanceTo(target), CAMERA_FOV, 600)
  );
});

it.each([
  ['perspective', () => new PerspectiveCamera(45)],
  ['parallel', () => new OrthographicCamera(-300, 300, 300, -300)],
])('turns around a part from as close by as it was, in a %s view', (_name, create) => {
  const camera = create();
  const { turnToView, controlsRef, way, distance } = renderTurn(camera);
  controlsRef.current?.target.set(30, 20, 40);
  camera.position.set(30, -40, 60);
  camera.zoom = camera instanceof OrthographicCamera ? 12 : 1;
  const close = distance();
  turnToView([1, 0, 0]);
  vi.advanceTimersByTime(600);
  expect(way().x).toBeCloseTo(1);
  expect(controlsRef.current?.target.toArray()).toEqual([30, 20, 40]);
  expect(distance()).toBeCloseTo(close);
});

it('still ends on the whole bin when the cube is pressed on the way to that', () => {
  const { moveToView, turnToView, controlsRef, way } = renderTurn();
  controlsRef.current?.target.set(60, 0, 0);
  moveToView([0, -1, 0.3]);
  vi.advanceTimersByTime(100);
  turnToView([1, 0, 0]);
  vi.advanceTimersByTime(600);
  expect(controlsRef.current?.target.x).toBeCloseTo(0);
  expect(way().x).toBeCloseTo(1);
});

it('starts from as far as a parallel view shows when the projection changes on the way', () => {
  const parallel = new OrthographicCamera(-300, 300, 300, -300);
  parallel.zoom = 40;
  const { moveToView, controlsRef } = renderTurn(parallel);
  const close = orthoZoomToDistance(40, CAMERA_FOV, 600);
  moveToView([1, 0, 0]);
  controlsRef.current = controlsOf(new PerspectiveCamera(45));
  vi.advanceTimersByTime(8);
  const { object, target } = controlsRef.current;
  expect(object.position.distanceTo(target)).toBeLessThan(close * 3);
});

it('does not jump when a parallel view takes over on the way', () => {
  const { moveToView, controlsRef, distance } = renderTurn();
  controlsRef.current?.object.position.set(0, -2000, 1200);
  moveToView([1, 0, 0]);
  vi.advanceTimersByTime(200);
  const before = distance();
  const parallel = new OrthographicCamera(-300, 300, 300, -300);
  controlsRef.current = controlsOf(parallel);
  parallel.zoom = distanceToOrthoZoom(before, CAMERA_FOV, 600);
  vi.advanceTimersByTime(8);
  expect(Math.abs(distance() / before - 1)).toBeLessThan(0.1);
});

describe('zoom to fit', () => {
  it('shows the whole bin from the same angle', () => {
    const { moveToView, zoomToFit, controlsRef, way } = renderTurn();
    moveToView([1, -1, 1]);
    vi.advanceTimersByTime(600);
    const whole = controlsRef.current?.object.position.clone();
    controlsRef.current?.target.add(new Vector3(30, 20, 0));
    controlsRef.current?.object.position.multiplyScalar(0.4).add(new Vector3(30, 20, 0));
    const angle = way();
    zoomToFit();
    vi.advanceTimersByTime(600);
    expect(way().distanceTo(angle)).toBeLessThan(1e-4);
    expect(controlsRef.current?.target.x).toBeCloseTo(0);
    expect(controlsRef.current?.object.position.distanceTo(new Vector3())).toBeLessThan(
      (whole?.length() ?? 0) * 1.1
    );
  });

  it('lets a turn end where it was going', () => {
    const { moveToView, zoomToFit, way } = renderTurn();
    moveToView([1, 0, 0]);
    vi.advanceTimersByTime(100);
    zoomToFit();
    vi.advanceTimersByTime(600);
    expect(way().x).toBeCloseTo(1);
  });

  it('shows all of the model that is on screen, with its lid high above it', () => {
    const { moveToView, zoomToFit, distance, controlsRef } = renderTurn();
    moveToView([1, 0, 0]);
    vi.advanceTimersByTime(600);
    const closed = distance();
    zoomToFit(new Box3(new Vector3(-42, -42, 0), new Vector3(42, 42, 160)));
    vi.advanceTimersByTime(600);
    expect(controlsRef.current?.target.z).toBeCloseTo(80);
    expect(distance()).toBeGreaterThan(closed * 1.3);
  });

  it('stands back in a window that is narrower than the bin', () => {
    const { zoomToFit, distance, controlsRef } = renderTurn();
    zoomToFit();
    vi.advanceTimersByTime(600);
    const square = distance();
    Object.assign(controlsRef.current?.domElement ?? {}, { clientWidth: 450 });
    zoomToFit();
    vi.advanceTimersByTime(600);
    expect(distance()).toBeCloseTo(square);
    Object.assign(controlsRef.current?.domElement ?? {}, { clientWidth: 240 });
    zoomToFit();
    vi.advanceTimersByTime(600);
    const halfWidth = Math.atan(Math.tan(Math.PI / 8) * 0.4);
    expect(distance() * Math.sin(halfWidth)).toBeGreaterThan(Math.hypot(42, 42, 10.5));
  });
});
