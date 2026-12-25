import { describe, it, expect, vi } from 'vitest';
import { render, renderHook } from '@testing-library/react';
import type { Camera } from 'three';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';

const camera = new PerspectiveCamera(45, 800 / 600, 0.1, 2000);
const active: { camera: Camera } = { camera };
const frames: { run: () => void } = { run: () => {} };
vi.mock('@react-three/fiber', () => ({
  useThree: () => ({
    camera: active.camera,
    invalidate: vi.fn(),
    size: { width: 800, height: 600 },
  }),
  useFrame: (callback: () => void) => {
    frames.run = callback;
  },
}));

import {
  CameraController,
  CAMERA_FOV,
  framingDistance,
  usePresetTransition,
} from './previewCanvasCamera';
import { binFramingBox } from './previewFraming';

function controls(): OrbitControlsType {
  return { target: new Vector3(), update: vi.fn(), object: camera } as unknown as OrbitControlsType;
}

function renderController(
  orbit: OrbitControlsType,
  height: number,
  initialView?: {
    pose: {
      position: [number, number, number];
      target: [number, number, number];
      up: [number, number, number];
    };
    framedDistance: number;
  }
) {
  return render(
    <CameraController
      controlsRef={{ current: orbit }}
      invalidateRef={{ current: null }}
      projection="perspective"
      width={2}
      depth={2}
      height={height}
      gridUnitMm={42}
      heightUnitMm={7}
      {...(initialView ? { initialView } : {})}
    />
  );
}

describe('CameraController', () => {
  const framed = framingDistance(binFramingBox(2, 2, 3, 42, 7), CAMERA_FOV);

  it('centres a fresh canvas on the bin', () => {
    const orbit = controls();
    renderController(orbit, 3);
    expect(orbit.target.toArray()).toEqual([0, 0, 10.5]);
  });

  it.each([
    ['front', [0, -1]],
    ['top', [0, 0]],
    [
      [-1, 0, 0],
      [-1, 0],
    ],
  ] as const)('opens on %s when that was picked before there was a camera', (view, [x, y]) => {
    const controlsRef: { current: OrbitControlsType | null } = { current: null };
    const invalidateRef = { current: null };
    const { result } = renderHook(() =>
      usePresetTransition(controlsRef, invalidateRef, 2, 2, 3, 42, 7)
    );
    result.current.moveToView(view);
    const orbit = controls();
    controlsRef.current = orbit;
    render(
      <CameraController
        {...{ controlsRef, invalidateRef }}
        earlyViewRef={result.current.earlyViewRef}
        projection="perspective"
        width={2}
        depth={2}
        height={3}
        gridUnitMm={42}
        heightUnitMm={7}
      />
    );
    const eye = camera.position.clone().sub(orbit.target);
    expect(eye.length()).toBeCloseTo(framed);
    const level = Math.hypot(eye.x, eye.y);
    expect(eye.x / framed).toBeCloseTo((x * level) / framed, 2);
    expect(eye.y / framed).toBeCloseTo((y * level) / framed, view === 'top' ? 0 : 2);
  });

  it('keeps an inherited off-centre target, and recentres once the bin moves', () => {
    const orbit = controls();
    const view = {
      pose: {
        position: [120, -90, 70] as [number, number, number],
        target: [30, 10, 10.5] as [number, number, number],
        up: [0, 0, 1] as [number, number, number],
      },
      framedDistance: framed,
    };
    const { rerender } = renderController(orbit, 3, view);
    expect(orbit.target.toArray(), 'the pan from the live canvas stays').toEqual([30, 10, 10.5]);
    expect(camera.position.toArray()).toEqual([120, -90, 70]);

    rerender(
      <CameraController
        controlsRef={{ current: orbit }}
        invalidateRef={{ current: null }}
        projection="perspective"
        width={2}
        depth={2}
        height={6}
        gridUnitMm={42}
        heightUnitMm={7}
        initialView={view}
      />
    );
    expect(orbit.target.toArray()).toEqual([0, 0, 21]);
  });

  it('keeps the view when the projection changes, a render before its camera', () => {
    const orbit = controls();
    const props = {
      controlsRef: { current: orbit },
      invalidateRef: { current: null },
      width: 2,
      depth: 2,
      height: 3,
      gridUnitMm: 42,
      heightUnitMm: 7,
    };
    const { rerender } = render(<CameraController {...props} projection="perspective" />);
    const parallel = new OrthographicCamera(-400, 400, 300, -300);
    parallel.position.set(5, -200, 40);
    parallel.zoom = 3;

    rerender(<CameraController {...props} projection="orthographic" />);
    active.camera = parallel;
    rerender(<CameraController {...props} projection="orthographic" />);
    expect(parallel.position.toArray()).toEqual([5, -200, 40]);
    expect(parallel.zoom).toBe(3);

    camera.position.set(-70, -80, 90);
    rerender(<CameraController {...props} projection="perspective" />);
    active.camera = camera;
    rerender(<CameraController {...props} projection="perspective" />);
    expect(camera.position.toArray()).toEqual([-70, -80, 90]);
  });

  it('drops a reframe in flight when asked, so a written pose stays put', () => {
    const orbit = controls();
    const stopFramingRef: { current: (() => void) | null } = { current: null };
    const props = {
      controlsRef: { current: orbit },
      invalidateRef: { current: null },
      projection: 'perspective' as const,
      width: 2,
      depth: 2,
      gridUnitMm: 42,
      heightUnitMm: 7,
      stopFramingRef,
    };
    const { rerender } = render(<CameraController {...props} height={3} />);
    // A taller design starts a reframe animation.
    rerender(<CameraController {...props} height={12} />);
    camera.position.set(5, -200, 40);

    stopFramingRef.current?.();
    frames.run();
    expect(camera.position.toArray()).toEqual([5, -200, 40]);
  });
});
