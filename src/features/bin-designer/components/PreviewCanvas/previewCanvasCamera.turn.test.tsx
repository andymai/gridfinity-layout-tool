import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { distanceToOrthoZoom } from '@/shared/utils/cameraProjection';
import { CAMERA_FOV, usePresetTransition } from './previewCanvasCamera';

const controlsOf = (camera: PerspectiveCamera | OrthographicCamera): OrbitControlsType => {
  camera.position.set(0, -200, 120);
  return { object: camera, target: new Vector3(), update: vi.fn() } as unknown as OrbitControlsType;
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
  return { ...result.current, controlsRef, way };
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

it('knows where it is heading', () => {
  const { moveToView, heading } = renderTurn();
  expect(heading()).toBeNull();
  moveToView([1, 0, 0]);
  vi.advanceTimersByTime(100);
  expect(heading()).toEqual([1, 0, 0]);
  vi.advanceTimersByTime(600);
  expect(heading()).toBeNull();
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

  it('lets a turn end, because that shows the whole bin too', () => {
    const { moveToView, zoomToFit, way } = renderTurn();
    moveToView([1, 0, 0]);
    vi.advanceTimersByTime(100);
    zoomToFit();
    vi.advanceTimersByTime(600);
    expect(way().x).toBeCloseTo(1);
  });
});
