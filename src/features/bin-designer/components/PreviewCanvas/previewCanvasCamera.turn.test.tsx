import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { usePresetTransition } from './previewCanvasCamera';

const controlsOf = (camera: PerspectiveCamera | OrthographicCamera): OrbitControlsType => {
  camera.position.set(0, -200, 120);
  return { object: camera, target: new Vector3(), update: vi.fn() } as unknown as OrbitControlsType;
};

function renderTurn() {
  const controlsRef: { current: OrbitControlsType | null } = {
    current: controlsOf(new PerspectiveCamera(45)),
  };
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

it('stays where it is when a turn is called off', () => {
  const { moveToView, stopMove, way } = renderTurn();
  expect(stopMove()).toBe(false);
  moveToView([1, 0, 0]);
  vi.advanceTimersByTime(100);
  expect(stopMove()).toBe(true);
  const stopped = way();
  vi.advanceTimersByTime(600);
  expect(way()).toEqual(stopped);
  expect(stopped.x).toBeLessThan(0.99);
});
