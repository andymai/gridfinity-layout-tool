import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { DEFAULT_CUT } from '@/shared/components/preview/cutView/cutPlacement';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import type { PlateCut } from '../../utils/plateCut';
import { useBaseplateViewState } from './useBaseplateViewState';

vi.mock('@/shared/analytics/posthog/editorEvents', () => ({ trackViewToolUsed: vi.fn() }));

const PLATE: PlateCut = {
  body: { min: [-84, -63, 0], max: [84, 63, 5] },
  start: { x: 105, y: 63 },
};

function renderView(camera: PerspectiveCamera | OrthographicCamera, moving = false) {
  const controls = { object: camera, target: new Vector3(), update: vi.fn() };
  const controlsRef = { current: controls as unknown as OrbitControlsType };
  const moveCamera = vi.fn();
  const stopMove = vi.fn(() => moving);
  const { result, rerender } = renderHook(
    ({ plateCut }: { plateCut: PlateCut }) =>
      useBaseplateViewState({
        controlsRef,
        moveCamera,
        stopMove,
        plateCut,
        cellMm: 42,
        centerZ: 2.5,
        shownRef: { current: null },
      }),
    { initialProps: { plateCut: PLATE } }
  );
  return { result, rerender, moveCamera, stopMove, controls, view: controlsRef.current };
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

  it('calls off the turn to the other half when that is undone on the way', () => {
    const { result, moveCamera, stopMove } = renderView(cameraAt(0, -90, 60), true);
    act(() => result.current.toggleCut());
    act(() => result.current.placeCut({ ...DEFAULT_CUT, flipped: true }));
    expect(moveCamera).toHaveBeenCalledOnce();
    stopMove.mockClear();
    act(() => result.current.placeCut(DEFAULT_CUT));
    expect(moveCamera).toHaveBeenCalledOnce();
    expect(stopMove).toHaveBeenCalledOnce();
    expect(result.current.activePreset).toBeNull();
  });

  it('knows a close-up of the cut, and where it is on a changed plate', () => {
    const { result, rerender, controls, view } = renderView(cameraAt(0, -90, 60));
    expect(result.current.closeUp.isOn(view)).toBe(false);
    act(() => result.current.toggleCut());
    const { closeUp } = result.current;
    expect(closeUp.isOn(view)).toBe(true);
    expect(closeUp.focus()).toEqual([21, 0, 2.5]);
    rerender({ plateCut: { ...PLATE, start: { x: 105, y: 76, z: 4 } } });
    expect(result.current.closeUp).not.toBe(closeUp);
    expect(result.current.closeUp.focus()).toEqual([21, 13, 4]);
    expect(closeUp.focus()).toEqual([21, 0, 2.5]);
    controls.object.position.set(0, -900, 600);
    expect(closeUp.isOn(view)).toBe(false);
  });

  it('goes to the cut when a close camera looks elsewhere on the plate', () => {
    const { result, moveCamera, controls } = renderView(cameraAt(-70, -140, 60));
    controls.target.set(-70, -50, 0);
    act(() => result.current.toggleCut());
    expect(moveCamera.mock.calls[0][1]().center).toEqual([21, 0, 2.5]);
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
