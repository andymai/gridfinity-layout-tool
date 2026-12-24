import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { viewDirection, type CameraDirection } from '@/shared/utils/cameraPresets';
import { DEFAULT_CUT } from '@/shared/components/preview/cutView/cutPlacement';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { useLabsStore } from '@/core/store/labs';
import { resetAllStores } from '@/test/testUtils';
import type { PlateCut } from '../../utils/plateCut';
import { useBaseplateViewState } from './useBaseplateViewState';

vi.mock('@/shared/analytics/posthog/editorEvents', () => ({ trackViewToolUsed: vi.fn() }));

const PLATE: PlateCut = {
  body: { min: [-84, -63, 0], max: [84, 63, 5] },
  start: { x: 105, y: 63 },
};

function renderView(camera: PerspectiveCamera | OrthographicCamera, slowly = false) {
  const controls = { object: camera, target: new Vector3(), update: vi.fn() };
  const controlsRef = { current: controls as unknown as OrbitControlsType };
  const moveCamera = vi.fn();
  const heading = (): CameraDirection | null => {
    const move = moveCamera.mock.lastCall;
    return slowly && move ? viewDirection(move[0]) : null;
  };
  const reframe = vi.fn();
  const { result, rerender } = renderHook(
    ({ plateCut }: { plateCut: PlateCut }) =>
      useBaseplateViewState({
        controlsRef,
        moveCamera,
        reframe,
        heading,
        plateCut,
        cellMm: 42,
        centerZ: 2.5,
        shownRef: { current: null },
      }),
    { initialProps: { plateCut: PLATE } }
  );
  return { result, rerender, moveCamera, reframe, controls, view: controlsRef.current };
}

const cameraAt = (x: number, y: number, z: number): PerspectiveCamera => {
  const camera = new PerspectiveCamera(45);
  camera.position.set(x, y, z);
  return camera;
};

describe('useBaseplateViewState', () => {
  beforeEach(() => {
    resetAllStores();
    vi.mocked(trackViewToolUsed).mockClear();
  });

  it('turns to the face of a new cut and comes close to it', () => {
    const { result, moveCamera } = renderView(cameraAt(0, -20, 600));
    act(() => result.current.toggleCut());
    const [view, frame] = moveCamera.mock.calls[0];
    expect(view).toBe('isometric');
    expect(frame().center).toEqual([21, 0, 2.5]);
    expect(frame().distance).toBeLessThan(200);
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

  it('turns back to the face when the other half is undone on the way', () => {
    const { result, moveCamera } = renderView(cameraAt(0, -90, 60), true);
    act(() => result.current.toggleCut());
    act(() => result.current.placeCut({ ...DEFAULT_CUT, flipped: true }));
    act(() => result.current.placeCut(DEFAULT_CUT));
    expect(moveCamera.mock.calls.map(([view]) => view)).toEqual([[0.6, 0.6, 0.5], 'isometric']);
  });

  it('comes close from a view that is on its way and shows the face', () => {
    const { result, moveCamera } = renderView(cameraAt(0, -20, 600), true);
    act(() => result.current.setCameraPreset('front'));
    act(() => result.current.toggleCut());
    const [view, frame] = moveCamera.mock.lastCall ?? [];
    expect(view).toEqual(viewDirection('front'));
    expect(frame().center).toEqual([21, 0, 2.5]);
    expect(result.current.activePreset).toBe('front');
  });

  it('takes no view of the whole plate along with the slider after a new size', () => {
    const { result, reframe, controls } = renderView(cameraAt(0, -90, 60));
    act(() => result.current.toggleCut());
    act(() => result.current.reframe(true));
    expect(reframe).toHaveBeenCalledWith(true);
    act(() => result.current.placeCut({ ...DEFAULT_CUT, offsetMm: 80 }));
    expect(controls.target.toArray()).toEqual([0, 0, 0]);
  });

  it('goes to the cut when a close camera looks elsewhere on the plate', () => {
    const { result, moveCamera, controls } = renderView(cameraAt(-70, -140, 60));
    controls.target.set(-70, -50, 0);
    act(() => result.current.toggleCut());
    expect(moveCamera.mock.calls[0][1]().center).toEqual([21, 0, 2.5]);
  });

  it('comes back out of a camera that is past the cut', () => {
    const { result, moveCamera, controls } = renderView(cameraAt(0, 8, 12));
    controls.target.set(0, 18, 2.5);
    act(() => result.current.toggleCut());
    const [view, frame] = moveCamera.mock.calls[0];
    expect(view).toEqual([0, -10, 9.5]);
    expect(frame().center).toEqual([21, 0, 2.5]);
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
    const camera = new OrthographicCamera(-400, 400, 400, -400);
    camera.position.set(0, -90, 60);
    camera.zoom = 0.5;
    const { result, moveCamera } = renderView(camera);
    act(() => result.current.toggleCut());
    expect(moveCamera).toHaveBeenCalledOnce();
  });

  it('takes a close-up along with the slider, and not a view from afar', () => {
    const { result, controls } = renderView(cameraAt(0, -90, 60));
    act(() => result.current.toggleCut());
    act(() => result.current.placeCut({ ...DEFAULT_CUT, offsetMm: 103 }));
    expect(controls.target.toArray()).toEqual([0, 40, 0]);
    expect(controls.object.position.toArray()).toEqual([0, -50, 60]);

    controls.object.position.set(0, -900, 600);
    act(() => result.current.placeCut({ ...DEFAULT_CUT, offsetMm: 23 }));
    expect(controls.target.toArray()).toEqual([0, 40, 0]);
  });

  it('stays with the cut when the slider moves twice before a redraw', () => {
    const { result, controls } = renderView(cameraAt(0, -90, 60));
    act(() => result.current.toggleCut());
    act(() => {
      result.current.placeCut({ ...DEFAULT_CUT, offsetMm: 73 });
      result.current.placeCut({ ...DEFAULT_CUT, offsetMm: 83 });
    });
    expect(controls.target.toArray()).toEqual([0, 20, 0]);
  });

  it('leaves the camera alone when the handle has taken the cut away from it', () => {
    const { result, controls } = renderView(cameraAt(0, -90, 60));
    act(() => result.current.toggleCut());
    act(() => result.current.moveCut(113));
    act(() => result.current.placeCut({ ...DEFAULT_CUT, offsetMm: 63 }));
    expect(controls.target.toArray()).toEqual([0, 0, 0]);
  });

  it('leaves a view of the whole plate alone, however small the plate is', () => {
    const { result, controls } = renderView(cameraAt(0, -90, 60));
    act(() => result.current.toggleCut());
    act(() => result.current.setCameraPreset('top'));
    act(() => result.current.placeCut({ ...DEFAULT_CUT, offsetMm: 103 }));
    expect(controls.target.toArray()).toEqual([0, 0, 0]);
  });

  it('ends a move to the cut where the slider has put it by then', () => {
    const { result, moveCamera } = renderView(cameraAt(0, -20, 600));
    act(() => result.current.toggleCut());
    act(() => result.current.placeCut({ ...DEFAULT_CUT, offsetMm: 103 }));
    expect(moveCamera).toHaveBeenCalledOnce();
    expect(moveCamera.mock.calls[0][1]().center).toEqual([21, 40, 2.5]);
  });

  it('shows the whole plate again and ends the cut on Reset', () => {
    const { result, moveCamera } = renderView(cameraAt(0, -20, 600));
    act(() => result.current.toggleCut());
    act(() => result.current.resetView());
    expect(moveCamera).toHaveBeenLastCalledWith('top');
    expect(result.current.cutView.on).toBe(false);
    expect(result.current.activePreset).toBe('top');
  });

  it('turns to what is clicked on the cube, and names only a preset', () => {
    const { result, moveCamera } = renderView(cameraAt(0, -20, 600));
    act(() => result.current.turnToCubeView([0, 1, 1]));
    expect(moveCamera).toHaveBeenLastCalledWith([0, 1, 1]);
    expect(result.current.activePreset).toBeNull();
    act(() => result.current.turnToCubeView('top'));
    expect(result.current.activePreset).toBe('top');
  });

  it('fits the whole plate from the same angle, cut or not', () => {
    const { result, reframe, moveCamera } = renderView(cameraAt(0, -90, 60));
    act(() => result.current.toggleCut());
    act(() => result.current.fitView());
    expect(reframe).toHaveBeenCalledExactlyOnceWith(true);
    expect(moveCamera).not.toHaveBeenCalled();
    expect(result.current.cutView.on).toBe(true);
  });

  it('knows the view that the page opens with', () => {
    const { result } = renderView(cameraAt(0, -1, 600));
    const { current: view } = result;
    expect(view.isStartingView).toBe(true);
    act(() => {
      view.turnEvents.onStart();
      view.turnEvents.onEnd();
    });
    expect(result.current.isStartingView).toBe(true);
    act(() => {
      view.turnEvents.onStart();
      view.turnEvents.onChange();
    });
    expect(result.current.isStartingView).toBe(false);
    act(() => view.resetView());
    expect(result.current.isStartingView).toBe(true);
    act(() => view.setCameraPreset('front'));
    expect(result.current.isStartingView).toBe(false);
    act(() => view.resetView());
    act(() => view.leaveView());
    expect(result.current).toMatchObject({ isStartingView: false, activePreset: null });
  });

  it('is not back at the start after a cut that it came close to', () => {
    const { result } = renderView(cameraAt(0, -1, 600));
    act(() => result.current.toggleCut());
    act(() => result.current.turnCutOff());
    expect(result.current.cutView.on).toBe(false);
    expect(result.current.isStartingView).toBe(false);
  });

  it('draws the plate one way at a time, for the bars', () => {
    act(() => useLabsStore.getState().enableFeature('model_editing'));
    const { result } = renderView(cameraAt(0, -20, 600));
    act(() => result.current.toggleXray());
    act(() => result.current.toggleWireframe());
    expect(result.current).toMatchObject({ xray: false, wireframe: true });
    act(() => result.current.setLook('xray'));
    expect(result.current).toMatchObject({ xray: true, wireframe: false });
    act(() => result.current.setLook('solid'));
    expect(result.current).toMatchObject({ xray: false, wireframe: false });
  });

  it('still combines the two in the old toolbar', () => {
    const { result } = renderView(cameraAt(0, -20, 600));
    act(() => result.current.toggleXray());
    act(() => result.current.toggleWireframe());
    expect(result.current).toMatchObject({ xray: true, wireframe: true });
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
