import { describe, it, expect, vi, afterEach } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { act, renderHook } from '@testing-library/react';
import { Box3, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import {
  canvasView,
  copyPreviewViewToLive,
  isCanvasOnTop,
  visibleCanvasView,
  type CanvasRole,
} from './canvasViews';
import { DEFAULT_CUT } from '@/shared/components/preview/cutView/cutPlacement';
import { NO_CUT } from '@/shared/components/preview/cutView/cutViewState';
import { viewDirection, type CameraDirection } from '@/shared/utils/cameraPresets';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { useLabsStore } from '@/core/store/labs';
import type { CanvasViewState } from './useCanvasViewState';
import { useCanvasViewState } from './useCanvasViewState';

vi.mock('@/shared/analytics/posthog/editorEvents', () => ({ trackViewToolUsed: vi.fn() }));

function controlsFor(camera: PerspectiveCamera | OrthographicCamera, height = 600) {
  const domElement = document.createElement('canvas');
  Object.defineProperty(domElement, 'clientHeight', { value: height });
  return {
    object: camera,
    target: new Vector3(0, 0, 20),
    domElement,
    update: vi.fn(),
  } as unknown as OrbitControlsType;
}

const SHOWN = new Box3(new Vector3(-21, -21, 0), new Vector3(21, 21, 90));
const MIDDLE: CameraDirection = [0, 0, 20];
const FAR_IN_FRONT = new Vector3(0, -200, 120);

function renderView(
  role: CanvasRole,
  framedDistance: number,
  controls: OrbitControlsType | null,
  /** Where a move ends. Without it, each one is over at once. */
  endsAt: Vector3 | null = null,
  { middle = MIDDLE, compares = true } = {}
) {
  const moveToView = vi.fn();
  const heading = (): CameraDirection | null => {
    const move = moveToView.mock.lastCall;
    return endsAt && move ? viewDirection(move[0]) : null;
  };
  const landing = (): Vector3 | null => (moveToView.mock.lastCall ? endsAt : null);
  const zoomToFit = vi.fn();
  const stopFraming = vi.fn();
  const view = renderHook(
    ({ framingTarget }) =>
      useCanvasViewState({
        role,
        controlsRef: { current: controls },
        invalidateRef: { current: vi.fn() },
        stopFramingRef: { current: stopFraming },
        framedDistance,
        framingTarget,
        cutFrame: { body: { min: [-21, -21, 0], max: [21, 21, 40] }, start: {} },
        shownBox: () => SHOWN,
        moveToView,
        zoomToFit,
        heading,
        landing,
        compares: role === 'preview' && compares,
      }),
    { initialProps: { framingTarget: middle } }
  );
  return { ...view, moveToView, zoomToFit, stopFraming };
}

describe('canvas view handoff', () => {
  const unmounts: (() => void)[] = [];
  afterEach(() => {
    unmounts.splice(0).forEach((u) => u());
  });

  it('opens a preview with the live view', () => {
    const liveCamera = new PerspectiveCamera(45, 1, 0.1, 2000);
    liveCamera.position.set(120, -80, 90);
    const live = renderView('live', 200, controlsFor(liveCamera));
    unmounts.push(live.unmount);
    act(() => {
      live.result.current.toggleXray();
      live.result.current.toggleSupports();
      live.result.current.toggleProjection();
      live.result.current.setLidOffsetMm(12);
      live.result.current.toggleCut();
      live.result.current.moveCut(12.5);
    });

    const preview = renderView('preview', 200, controlsFor(new PerspectiveCamera()));
    unmounts.push(preview.unmount);

    const { openingView } = preview.result.current;
    expect(preview.result.current.xray).toBe(true);
    expect(preview.result.current.supportsShown).toBe(true);
    expect(preview.result.current.projection).toBe('orthographic');
    expect(preview.result.current.lidOffsetMm).toBe(12);
    expect(preview.result.current.cutView).toMatchObject({
      on: true,
      placement: { offsetMm: 12.5 },
    });
    expect(openingView?.framedDistance).toBe(200);
    expect(openingView?.center).toBe(MIDDLE);
    expect(openingView?.pose?.position).toEqual([120, -80, 90]);
    expect(openingView?.pose?.target).toEqual([0, 0, 20]);
  });

  it('opens with its own defaults when no live canvas is up', () => {
    const preview = renderView('preview', 200, controlsFor(new PerspectiveCamera()));
    unmounts.push(preview.unmount);
    expect(preview.result.current.openingView).toBeNull();
    expect(preview.result.current.projection).toBe('perspective');
    expect(preview.result.current.activePreset).toBe('isometric');
  });

  it('hands back what a view of the other projection looks at', () => {
    const live = renderView('live', 200, controlsFor(new PerspectiveCamera()));
    unmounts.push(live.unmount);
    const controls = controlsFor(new PerspectiveCamera());
    controls.target.set(15, 5, 40);
    const preview = renderView('preview', 200, controls);
    unmounts.push(preview.unmount);
    act(() => preview.result.current.toggleProjection());

    act(() => copyPreviewViewToLive());

    expect(live.result.current.projection).toBe('orthographic');
    expect(live.result.current.orbitTarget).toEqual([15, 5, 40]);
  });

  it('hands the view back to the live canvas, framed for the live design', () => {
    const liveCamera = new PerspectiveCamera();
    const live = renderView('live', 100, controlsFor(liveCamera));
    unmounts.push(live.unmount);
    const previewCamera = new PerspectiveCamera();
    previewCamera.position.set(0, -200, 20);
    const preview = renderView('preview', 200, controlsFor(previewCamera));
    unmounts.push(preview.unmount);
    act(() => {
      preview.result.current.toggleWireframe();
      preview.result.current.setFeetOffsetMm(7);
    });

    act(() => copyPreviewViewToLive());

    expect(
      live.stopFraming,
      'a reframe in flight would drag the handed-back pose'
    ).toHaveBeenCalled();
    expect(live.result.current.wireframe).toBe(true);
    expect(live.result.current.feetOffsetMm).toBe(7);
    // Twice the framing distance in the preview: half of it here keeps the
    // live design the same size on screen.
    expect(liveCamera.position.x).toBeCloseTo(0);
    expect(liveCamera.position.y).toBeCloseTo(-100);
    expect(liveCamera.position.z).toBeCloseTo(20);
  });

  it('keeps the pose as it is when both designs frame alike', () => {
    const liveCamera = new PerspectiveCamera();
    const live = renderView('live', 100, controlsFor(liveCamera));
    unmounts.push(live.unmount);
    const previewCamera = new PerspectiveCamera();
    previewCamera.position.set(30, -40, 60);
    const preview = renderView('preview', 105, controlsFor(previewCamera));
    unmounts.push(preview.unmount);

    act(() => copyPreviewViewToLive());
    expect(liveCamera.position.toArray()).toEqual([30, -40, 60]);
  });

  it('keeps a view that comes while the scene is gone, for the next scene and for the next reader', () => {
    const live = renderView('live', 100, null);
    unmounts.push(live.unmount);
    expect(canvasView('live')?.read().pose).toBeNull();
    const camera = new PerspectiveCamera();
    camera.position.set(30, -40, 60);
    const first = renderView('preview', 250, controlsFor(camera));
    act(() => first.result.current.toggleXray());
    act(() => copyPreviewViewToLive());
    first.unmount();

    expect(live.result.current.xray).toBe(true);
    expect(live.result.current.openingView?.pose?.position).toEqual([30, -40, 60]);
    const next = renderView('preview', 100, null);
    unmounts.push(next.unmount);
    const opened = { framedDistance: 250, pose: { position: [30, -40, 60] } };
    expect(next.result.current.openingView).toMatchObject(opened);
    expect(canvasView('preview')?.read(), 'before its own scene is up').toMatchObject(opened);
  });

  it('has the next scene open on a view that is picked while there is none', () => {
    const live = renderView('live', 100, null);
    unmounts.push(live.unmount);
    const early = live.result.current.earlyViewRef;
    expect(early.current).toBeNull();
    act(() => live.result.current.setCameraPreset('front'));
    expect(early.current).toBe('front');
    act(() => live.result.current.turnToSide([-1, 0, 0]));
    expect(early.current).toEqual([-1, 0, 0]);
  });

  it('forgets an early view for any newer one', () => {
    const live = renderView('live', 100, null);
    const { current: view } = live.result;
    const camera = new PerspectiveCamera();
    camera.position.set(30, -40, 60);
    const preview = renderView('preview', 100, controlsFor(camera));
    unmounts.push(live.unmount, preview.unmount);
    act(() => view.setCameraPreset('front'));
    act(() => copyPreviewViewToLive());
    expect(view.earlyViewRef.current, 'one that is handed back').toBeNull();
    act(() => view.setCameraPreset('front'));
    act(() => view.leaveView());
    expect(view.earlyViewRef.current, 'a turn by hand').toBeNull();

    const shown = renderView('live', 100, controlsFor(new PerspectiveCamera()));
    unmounts.push(shown.unmount);
    act(() => shown.result.current.setCameraPreset('front'));
    expect(shown.result.current.earlyViewRef.current, 'one that the camera went to').toBeNull();
  });

  it('hands back a view that is about the design it was taken from', () => {
    const live = renderView('live', 100, null);
    const controls = controlsFor(new PerspectiveCamera());
    const lastGood = renderView('preview', 100, controls, null, { compares: false });
    const higher: CameraDirection = [0, 0, 35];
    const proposal = renderView('preview', 100, controls, null, { middle: higher });
    unmounts.push(live.unmount, lastGood.unmount, proposal.unmount);
    expect(canvasView('preview')?.read().center).toEqual(MIDDLE);

    const edited = renderView('preview', 100, controls, null, { middle: higher, compares: false });
    unmounts.push(edited.unmount);
    expect(canvasView('preview')?.read().center).toEqual(higher);
  });

  it('opens with the view of the preview that it takes over from', () => {
    const live = renderView('live', 100, null);
    unmounts.push(live.unmount);
    const camera = new PerspectiveCamera();
    camera.position.set(5, -90, 70);
    const before = renderView('preview', 100, controlsFor(camera));
    act(() => before.result.current.toggleWireframe());
    const after = renderView('preview', 100, null);
    unmounts.push(after.unmount, before.unmount);
    expect(after.result.current.wireframe).toBe(true);
    expect(after.result.current.openingView?.pose?.position).toEqual([5, -90, 70]);
  });

  it('carries an orthographic zoom as an eye distance', () => {
    const ortho = new OrthographicCamera(-400, 400, 300, -300);
    ortho.position.set(0, -50, 20);
    ortho.zoom = 2;
    const live = renderView('live', 100, controlsFor(ortho));
    unmounts.push(live.unmount);

    const pose = canvasView('live')?.read().pose;
    // Zooming in brings the equivalent eye closer than the camera's own 50mm.
    expect(pose?.position[1]).toBeLessThan(0);
    expect(Math.abs(pose?.position[1] ?? 0)).not.toBeCloseTo(50);
  });

  it('routes view keys to the preview while it is up', () => {
    const live = renderView('live', 100, controlsFor(new PerspectiveCamera()));
    unmounts.push(live.unmount);
    expect(visibleCanvasView()).toBe(canvasView('live'));

    expect(isCanvasOnTop('live')).toBe(true);

    const preview = renderView('preview', 100, controlsFor(new PerspectiveCamera()));
    expect([isCanvasOnTop('live'), isCanvasOnTop('preview')]).toEqual([false, true]);
    act(() => visibleCanvasView()?.commands.toggleXray());
    expect(preview.result.current.xray).toBe(true);
    expect(live.result.current.xray).toBe(false);

    preview.unmount();
    expect(visibleCanvasView()).toBe(canvasView('live'));
  });

  it('moves the camera and marks the preset it moved to', () => {
    const live = renderView('live', 100, controlsFor(new PerspectiveCamera()));
    unmounts.push(live.unmount);
    act(() => live.result.current.setCameraPreset('top'));
    expect(live.moveToView).toHaveBeenCalledWith('top');
    expect(live.result.current.activePreset).toBe('top');
    act(() => {
      live.result.current.turnEvents.onStart();
      live.result.current.turnEvents.onChange();
    });
    expect(live.result.current.activePreset).toBeNull();
  });

  it('turns to a side that has no key, around the model as it is shown', () => {
    const live = renderView('live', 100, controlsFor(new PerspectiveCamera()));
    unmounts.push(live.unmount);
    act(() => live.result.current.turnToSide([0, 1, 0]));
    expect(live.moveToView).toHaveBeenCalledWith([0, 1, 0], SHOWN);
    expect(live.result.current.activePreset).toBeNull();
  });

  it('shows one look at a time with editing on the model, and both without', () => {
    const live = renderView('live', 100, controlsFor(new PerspectiveCamera()));
    unmounts.push(live.unmount);
    const looks = () => [live.result.current.xray, live.result.current.wireframe];
    act(() => live.result.current.toggleXray());
    act(() => live.result.current.toggleWireframe());
    expect(looks()).toEqual([true, true]);

    act(() => {
      useLabsStore.getState().enableFeature('model_editing');
    });
    act(() => live.result.current.toggleXray());
    expect(looks()).toEqual([false, false]);
    act(() => live.result.current.toggleWireframe());
    expect(looks()).toEqual([false, true]);
    act(() => live.result.current.toggleXray());
    expect(looks()).toEqual([true, false]);
    act(() => live.result.current.setLook('lines'));
    expect(looks()).toEqual([false, true]);
    act(() => live.result.current.setLook('solid'));
    expect(looks()).toEqual([false, false]);
    act(() => {
      useLabsStore.getState().disableFeature('model_editing');
    });
  });
});

describe('view tool events', () => {
  it('names the tool that was used, and tells a reset from a view', () => {
    const { result, unmount } = renderView('live', 200, controlsFor(new PerspectiveCamera()));
    vi.mocked(trackViewToolUsed).mockClear();
    act(() => {
      result.current.resetView();
      result.current.setCameraPreset('isometric');
      result.current.toggleWireframe();
      result.current.separateFeet(4);
    });
    expect(vi.mocked(trackViewToolUsed).mock.calls).toEqual([
      ['designer', 'reset'],
      ['designer', 'camera_preset'],
      ['designer', 'wireframe'],
      ['designer', 'parts_apart'],
    ]);
    unmount();
  });

  it('counts nothing when a canvas takes over the view of another', () => {
    const live = renderView('live', 200, controlsFor(new PerspectiveCamera()));
    const preview = renderView('preview', 200, controlsFor(new PerspectiveCamera()));
    vi.mocked(trackViewToolUsed).mockClear();
    act(() => copyPreviewViewToLive());
    expect(trackViewToolUsed).not.toHaveBeenCalled();
    preview.unmount();
    live.unmount();
  });

  it('does not count the reset that turning on a lid or a rest makes', () => {
    const { result, unmount } = renderView('live', 200, controlsFor(new PerspectiveCamera()));
    vi.mocked(trackViewToolUsed).mockClear();
    act(() => {
      result.current.setLidOffsetMm(12);
      result.current.setRestOffsetMm(3);
    });
    expect(result.current.lidOffsetMm).toBe(12);
    expect(trackViewToolUsed).not.toHaveBeenCalled();
    unmount();
  });
});

describe('starting view', () => {
  it('counts the Reset button, and not a double-tap', () => {
    vi.mocked(trackViewToolUsed).mockClear();
    const { result, moveToView } = renderView('live', 200, controlsFor(new PerspectiveCamera()));

    act(() => result.current.showStartingView());
    expect(moveToView).toHaveBeenLastCalledWith('isometric');
    expect(trackViewToolUsed).not.toHaveBeenCalled();

    act(() => result.current.resetView());
    expect(vi.mocked(trackViewToolUsed).mock.calls).toEqual([['designer', 'reset']]);
  });
});

describe('is at the starting view', () => {
  const starts = () => {
    const { result } = renderView('live', 200, controlsFor(new PerspectiveCamera()));
    expect(result.current.isStartingView).toBe(true);
    return result;
  };

  it.each<[string, (view: CanvasViewState) => void]>([
    ['a turn by hand', ({ turnEvents }) => (turnEvents.onStart(), turnEvents.onChange())],
    ['a SpaceMouse', ({ leaveView }) => leaveView()],
    ['Fit to view, which can zoom', ({ fitView }) => fitView()],
    ['the same corner around a raised lid', ({ turnToCubeView }) => turnToCubeView('isometric')],
    ['another side', ({ setCameraPreset }) => setCameraPreset('top')],
    ['a cut', ({ toggleCut }) => toggleCut()],
    ['a hidden lid', () => useDesignerStore.getState().setHiddenParts(['lid'])],
  ])('until %s, and again after a reset', (_, move) => {
    const view = starts();
    act(() => move(view.current));
    expect(view.current.isStartingView).toBe(false);
    act(() => view.current.resetView());
    expect(view.current.isStartingView).toBe(true);
  });

  it('or a preview that opens with the view of a turned one is not', () => {
    const live = renderView('live', 200, controlsFor(new PerspectiveCamera()));
    act(() => live.result.current.fitView());
    const preview = renderView('preview', 200, controlsFor(new PerspectiveCamera()));
    expect(preview.result.current.isStartingView).toBe(false);
  });
});

describe('view cube and fit', () => {
  it('turns to what is clicked, names only a preset, and keeps the cut', () => {
    const { result, moveToView, unmount } = renderView(
      'live',
      200,
      controlsFor(new PerspectiveCamera())
    );
    act(() => result.current.toggleCut());
    act(() => result.current.turnToCubeView([1, 0, 0]));
    expect(moveToView).toHaveBeenLastCalledWith([1, 0, 0], SHOWN);
    expect(result.current.activePreset).toBeNull();
    act(() => result.current.turnToCubeView('top'));
    expect(result.current.activePreset).toBe('top');
    expect(result.current.cutView.on).toBe(true);
    unmount();
  });

  it('gives the camera of the other projection what this one looks at', () => {
    const controls = controlsFor(new PerspectiveCamera());
    const { result, rerender, unmount } = renderView('live', 200, controls);
    expect(result.current.orbitTarget).toEqual(MIDDLE);
    controls.target.set(0, 0, 55);
    act(() => result.current.toggleProjection());
    expect(result.current.orbitTarget).toEqual([0, 0, 55]);
    rerender({ framingTarget: [...MIDDLE] });
    expect(result.current.orbitTarget, 'an edit that moves nothing').toEqual([0, 0, 55]);
    rerender({ framingTarget: [21, 0, 20] });
    expect(result.current.orbitTarget).toEqual([21, 0, 20]);
    unmount();
  });

  it('fits without a turn, so the view keeps its name', () => {
    const view = renderView('live', 200, controlsFor(new PerspectiveCamera()));
    vi.mocked(trackViewToolUsed).mockClear();
    act(() => view.result.current.fitView());
    expect(view.zoomToFit.mock.calls).toEqual([[SHOWN]]);
    expect(view.moveToView).not.toHaveBeenCalled();
    expect(view.result.current.activePreset).toBe('isometric');
    expect(vi.mocked(trackViewToolUsed).mock.calls).toEqual([['designer', 'fit_view']]);
    view.unmount();
  });
});

describe('cut view', () => {
  it('turns back to the face when the other half is undone on the way', () => {
    const camera = new PerspectiveCamera();
    camera.position.set(0, -120, 80);
    const { result, moveToView, unmount } = renderView(
      'live',
      200,
      controlsFor(camera),
      FAR_IN_FRONT
    );
    act(() => result.current.toggleCut());
    act(() => result.current.placeCut({ ...DEFAULT_CUT, flipped: true }));
    act(() => result.current.placeCut(DEFAULT_CUT));
    expect(moveToView.mock.calls.map(([view]) => view)).toEqual([[0.6, 0.6, 0.5], 'isometric']);
    expect(result.current.activePreset).toBe('isometric');
    unmount();
  });

  it('steps back from a camera that is past the cut, and keeps its angle', () => {
    const camera = new PerspectiveCamera();
    const controls = controlsFor(camera);
    controls.target.set(0, 15, 20);
    camera.position.set(0, 5, 25);
    const { result, moveToView, unmount } = renderView('live', 200, controls);
    act(() => result.current.toggleCut());
    expect(moveToView).toHaveBeenCalledExactlyOnceWith([0, -10, 5], SHOWN);
    expect(result.current.activePreset).toBeNull();
    unmount();
  });

  it.each([
    ['a close camera that is still before the cut', new PerspectiveCamera(), 5],
    ['a parallel view, which has no place of its own', new OrthographicCamera(), 15],
  ])('leaves alone %s', (_, camera, y) => {
    const controls = controlsFor(camera);
    controls.target.set(0, y, 20);
    camera.position.set(0, y - 10, 25);
    const { result, moveToView, unmount } = renderView('live', 200, controls);
    act(() => result.current.toggleCut());
    expect(moveToView).not.toHaveBeenCalled();
    unmount();
  });

  it('knows a cut through a raised lid, above the bin', () => {
    const camera = new PerspectiveCamera();
    const controls = controlsFor(camera);
    controls.target.set(0, 0, 40);
    camera.position.set(0, 0, 70);
    const { result, moveToView, unmount } = renderView('live', 200, controls);
    act(() => result.current.placeCut({ axis: 'z', offsetMm: 80, flipped: false }));
    act(() => result.current.toggleCut());
    expect(moveToView).toHaveBeenCalledExactlyOnceWith([0, 0, 30], SHOWN);
    unmount();
  });

  it('frames the cut as well when the view on its way ends past it', () => {
    const { result, moveToView, unmount } = renderView(
      'live',
      200,
      controlsFor(new PerspectiveCamera()),
      new Vector3(0, -120, 65)
    );
    act(() => result.current.placeCut({ axis: 'z', offsetMm: 80, flipped: false }));
    act(() => result.current.setCameraPreset('isometric'));
    act(() => result.current.toggleCut());
    expect(moveToView).toHaveBeenCalledTimes(2);
    expect(moveToView).toHaveBeenLastCalledWith(viewDirection('isometric'), SHOWN);
    unmount();
  });

  it('leaves a view alone that is on its way and shows the face', () => {
    const { result, moveToView, unmount } = renderView(
      'live',
      200,
      controlsFor(new PerspectiveCamera()),
      FAR_IN_FRONT
    );
    act(() => result.current.setCameraPreset('front'));
    act(() => result.current.toggleCut());
    expect(moveToView).toHaveBeenCalledOnce();
    expect(result.current.activePreset).toBe('front');
    unmount();
  });

  it('ends with Reset, and forgets where it was', () => {
    const view = renderView('live', 200, controlsFor(new PerspectiveCamera()));
    act(() => {
      view.result.current.pressCut();
      view.result.current.placeCut({ axis: 'z', offsetMm: 4, flipped: true });
    });
    expect(view.result.current.cutView).toMatchObject({ on: true, panelOpen: true });
    act(() => view.result.current.resetView());
    expect(view.result.current.cutView).toEqual(NO_CUT);
    view.unmount();
  });

  it('stays while its settings close, and turns off on its own', () => {
    const view = renderView('live', 200, controlsFor(new PerspectiveCamera()));
    act(() => view.result.current.toggleCut());
    act(() => view.result.current.closeCutPanel());
    expect(view.result.current.cutView).toMatchObject({ on: true, panelOpen: false });
    act(() => view.result.current.turnCutOff());
    expect(view.result.current.cutView.on).toBe(false);
    view.unmount();
  });
});
