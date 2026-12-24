import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { useBaseplateViewState } from './useBaseplateViewState';

vi.mock('@/shared/analytics/posthog/editorEvents', () => ({ trackViewToolUsed: vi.fn() }));

const PLATE = {
  body: { min: [-84, -63, 0], max: [84, 63, 5] },
  start: { x: 105, y: 63 },
} as const;

function renderView(camera: PerspectiveCamera | OrthographicCamera) {
  const domElement = document.createElement('canvas');
  Object.defineProperty(domElement, 'clientHeight', { value: 800 });
  const controls = { object: camera, target: new Vector3(), domElement };
  const controlsRef = { current: controls as unknown as OrbitControlsType };
  const moveCamera = vi.fn();
  const { result } = renderHook(() =>
    useBaseplateViewState({
      controlsRef,
      moveCamera,
      plateCut: PLATE,
      cellMm: 42,
      centerZ: 2.5,
      shownRef: { current: null },
    })
  );
  return { result, moveCamera, controls };
}

const cameraAt = (x: number, y: number, z: number): PerspectiveCamera => {
  const camera = new PerspectiveCamera(45);
  camera.position.set(x, y, z);
  return camera;
};

describe('useBaseplateViewState', () => {
  beforeEach(() => vi.mocked(trackViewToolUsed).mockClear());

  it('turns to the face of a new cut and comes close to it', () => {
    const { result, moveCamera } = renderView(cameraAt(0, -20, 600));
    act(() => result.current.toggleCut());
    const [view, frame] = moveCamera.mock.calls[0];
    expect(view).toBe('isometric');
    expect(frame.center).toEqual([21, 0, 2.5]);
    expect(frame.distance).toBeLessThan(200);
    expect(result.current.activePreset).toBe('isometric');
  });

  it('comes close from the same side when the face shows already', () => {
    const { result, moveCamera } = renderView(cameraAt(0, -500, 300));
    act(() => result.current.toggleCut());
    expect(moveCamera.mock.calls[0][0]).toEqual([0, -500, 300]);
    expect(result.current.activePreset).toBeNull();
  });

  it('leaves a camera alone that is close and sees the face', () => {
    const { result, moveCamera } = renderView(cameraAt(0, -90, 60));
    act(() => result.current.toggleCut());
    expect(moveCamera).not.toHaveBeenCalled();
  });

  it('goes to the cut when a close camera looks elsewhere on the plate', () => {
    const { result, moveCamera, controls } = renderView(cameraAt(-70, -140, 60));
    controls.target.set(-70, -50, 0);
    act(() => result.current.toggleCut());
    expect(moveCamera.mock.calls[0][1].center).toEqual([21, 0, 2.5]);
  });

  it('leaves a close camera alone that looks at another place on the cut', () => {
    const { result, moveCamera, controls } = renderView(cameraAt(-70, -90, 60));
    controls.target.set(-70, 0, 0);
    act(() => result.current.toggleCut());
    expect(moveCamera).not.toHaveBeenCalled();
  });

  it('keeps looking at the same place when the projection changes', () => {
    const { result, controls } = renderView(cameraAt(0, -20, 600));
    expect(result.current.orbitTarget).toEqual([0, 0, 2.5]);
    controls.target.set(21, 40, 2.5);
    act(() => result.current.toggleProjection());
    expect(result.current.orbitTarget).toEqual([21, 40, 2.5]);
  });

  it('reads the distance of an orthographic camera from its zoom', () => {
    const camera = new OrthographicCamera();
    camera.position.set(0, -90, 60);
    camera.zoom = 0.5;
    const { result, moveCamera } = renderView(camera);
    act(() => result.current.toggleCut());
    expect(moveCamera).toHaveBeenCalledOnce();
  });

  it('shows the whole plate again and ends the cut on Reset', () => {
    const { result, moveCamera } = renderView(cameraAt(0, -20, 600));
    act(() => result.current.toggleCut());
    act(() => result.current.resetView());
    expect(moveCamera).toHaveBeenLastCalledWith('top');
    expect(result.current.cutView.on).toBe(false);
    expect(result.current.activePreset).toBe('top');
  });

  it('counts each tool as a baseplate tool', () => {
    const { result } = renderView(cameraAt(0, -20, 600));
    act(() => result.current.toggleCut());
    act(() => result.current.toggleWireframe());
    act(() => result.current.setCameraPreset('front'));
    expect(vi.mocked(trackViewToolUsed).mock.calls).toEqual([
      ['baseplate', 'cut'],
      ['baseplate', 'wireframe'],
      ['baseplate', 'camera_preset'],
    ]);
  });
});
