import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import type { ModelLook } from '@/shared/components/preview/bars/modelLook';
import type { Projection } from '@/shared/components/preview/CameraRig';
import type { CutBox, CutPlacement } from '@/shared/components/preview/cutView/cutPlacement';
import { DEFAULT_CUT, viewOfCut } from '@/shared/components/preview/cutView/cutPlacement';
import { isPastCut } from '@/shared/components/preview/cutView/isPastCut';
import { NO_CUT } from '@/shared/components/preview/cutView/cutViewState';
import { useCutViewState } from '@/shared/components/preview/cutView/useCutViewState';
import { useTurnEvents } from '@/shared/components/preview/useTurnEvents';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
import { useLatestRef } from '@/shared/hooks/useLatestRef';
import type { CameraDirection, CameraPreset, CameraView } from '@/shared/utils/cameraPresets';
import { sphereFramingDistance } from '@/shared/utils/cameraPresets';
import { viewDistance } from '@/shared/utils/cameraProjection';
import type { PlateCut } from '../../utils/plateCut';
import { cutFocus, distanceToCut } from '../../utils/plateCut';
import { CAMERA_FOV } from './cameraUtils';
import { shiftView } from './recenterView';
import type { CameraMoves } from './useBaseplatePresetTransition';

/** A camera this much further away than the close-up still shows the cut well. */
const NEAR_ENOUGH = 1.25;

/** Up to here the slider takes a close-up along; from further away the cut stays in view. */
const FOLLOWS_WITHIN = 1.75;

const countCut = (): void => trackViewToolUsed('baseplate', 'cut');

/** The box of everything on screen, which a rail beside a stack reaches past the plate. */
export interface ShownPlate {
  readonly plate: PlateCut;
  readonly box: CutBox;
}

/** The preview's view: projection, wireframe, X-ray, cut and camera view. */
export function useBaseplateViewState({
  controlsRef,
  moveCamera,
  heading,
  reframe,
  plateCut,
  cellMm,
  centerZ,
  shownRef,
}: CameraMoves & {
  readonly controlsRef: RefObject<OrbitControlsType | null>;
  readonly plateCut: PlateCut;
  readonly cellMm: number;
  readonly centerZ: number;
  /** From the last time that this plate was cut. */
  readonly shownRef: RefObject<ShownPlate | null>;
}) {
  const [activePreset, setActivePreset] = useState<CameraPreset | null>(null);
  /** The whole plate from above, as the page opens. */
  const [atStart, setAtStart] = useState(true);
  const [projection, setProjection] = useState<Projection>('perspective');
  const [xray, setXray] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  // Each camera gets orbit controls of its own, which start at this target.
  const [orbitTarget, setOrbitTarget] = useState<CameraDirection>([0, 0, centerZ]);

  // A plate is thin and wide: framed whole, the face of a cut is a line. So the
  // camera also comes close, unless it is there already.
  const placedRef = useRef(DEFAULT_CUT);
  /** The last view asked for was the cut, and not the plate. */
  const closeUpRef = useRef(false);
  const focusOf = useCallback(
    (placement: CutPlacement) => {
      const shown = shownRef.current;
      return cutFocus(placement, plateCut, shown?.plate === plateCut ? shown.box : plateCut.body);
    },
    [plateCut, shownRef]
  );
  const focusRef = useLatestRef(focusOf);
  const reachOf = useCallback((): CutBox => {
    const shown = shownRef.current;
    return shown?.plate === plateCut ? shown.box : plateCut.body;
  }, [plateCut, shownRef]);
  /** Whether the camera is on a cut, and at most this many close-ups away from it. */
  const looksAt = useCallback(
    (controls: OrbitControlsType, placement: CutPlacement, closeUps: number) => {
      const reach = reachOf();
      return (
        viewDistance(controls, CAMERA_FOV) <=
          sphereFramingDistance(cellMm, CAMERA_FOV) * closeUps &&
        distanceToCut(controls.target.toArray(), placement, plateCut, reach) <= cellMm / 2
      );
    },
    [cellMm, plateCut, reachOf]
  );
  const showCut = useCallback(
    (placement: CutPlacement) => {
      placedRef.current = placement;
      closeUpRef.current = true;
      const controls = controlsRef.current;
      if (!controls) return;
      const going = heading();
      const eye = going ?? controls.object.position.clone().sub(controls.target).toArray();
      const view = viewOfCut(placement, eye);
      const stays = !view && !going && !isPastCut(controls.object, placement, plateCut, reachOf());
      if (stays && looksAt(controls, placement, NEAR_ENOUGH)) return;
      const distance = sphereFramingDistance(cellMm, CAMERA_FOV);
      setAtStart(false);
      moveCamera(view ?? eye, () => ({
        center: focusRef.current(placedRef.current),
        distance,
      }));
      if (view) setActivePreset(typeof view === 'string' ? view : null);
    },
    [cellMm, controlsRef, focusRef, heading, looksAt, moveCamera, plateCut, reachOf]
  );
  const { setCutView, placeCut, ...cut } = useCutViewState({
    onUse: countCut,
    onNewFace: showCut,
  });
  const { placement: lastPlaced } = cut.cutView;
  useEffect(() => {
    placedRef.current = lastPlaced;
  }, [lastPlaced]);
  const placeCutInView = useCallback(
    (placement: CutPlacement) => {
      const { axis, flipped } = placedRef.current;
      const controls = controlsRef.current;
      const sameFace = placement.axis === axis && placement.flipped === flipped;
      const closeTo = placedRef.current;
      const follows =
        sameFace && closeUpRef.current && controls && looksAt(controls, closeTo, FOLLOWS_WITHIN);
      placeCut(placement);
      placedRef.current = placement;
      if (follows) shiftView(controls, focusOf(closeTo), focusOf(placement));
    },
    [controlsRef, focusOf, looksAt, placeCut]
  );
  const reframeOnce = useCallback(
    (sizeChanged: boolean) => {
      if (sizeChanged || !heading()) closeUpRef.current = false;
      reframe(sizeChanged);
    },
    [heading, reframe]
  );

  const showWhole = useCallback(
    (view: CameraView) => {
      setActivePreset(typeof view === 'string' ? view : null);
      setAtStart(view === 'top');
      closeUpRef.current = false;
      moveCamera(view);
    },
    [moveCamera]
  );
  const setCameraPreset = useCallback(
    (preset: CameraPreset) => {
      trackViewToolUsed('baseplate', 'camera_preset');
      showWhole(preset);
    },
    [showWhole]
  );
  const turnToSide = useCallback(
    (view: CameraView) => {
      trackViewToolUsed('baseplate', 'camera_preset');
      showWhole(view);
    },
    [showWhole]
  );
  const turnToCubeView = useCallback(
    (view: CameraView) => {
      trackViewToolUsed('baseplate', 'view_cube');
      showWhole(view);
    },
    [showWhole]
  );
  const fitView = useCallback(() => {
    trackViewToolUsed('baseplate', 'fit_view');
    reframeOnce(true);
  }, [reframeOnce]);
  const resetView = useCallback(() => {
    trackViewToolUsed('baseplate', 'reset');
    showWhole('top');
    setCutView(NO_CUT);
  }, [setCutView, showWhole]);
  const toggleProjection = useCallback(() => {
    trackViewToolUsed('baseplate', 'projection');
    if (controlsRef.current) setOrbitTarget(controlsRef.current.target.toArray());
    setProjection((p) => (p === 'perspective' ? 'orthographic' : 'perspective'));
  }, [controlsRef]);
  // The bars offer one look at a time, so there the keys do too.
  const oneLook = useFeatureFlag('model_editing');
  const toggleXray = useCallback(() => {
    trackViewToolUsed('baseplate', 'xray');
    setXray((on) => !on);
    if (oneLook) setWireframe(false);
  }, [oneLook]);
  const toggleWireframe = useCallback(() => {
    trackViewToolUsed('baseplate', 'wireframe');
    setWireframe((on) => !on);
    if (oneLook) setXray(false);
  }, [oneLook]);
  const setLook = useCallback((look: ModelLook) => {
    if (look !== 'solid') trackViewToolUsed('baseplate', look === 'lines' ? 'wireframe' : 'xray');
    setWireframe(look === 'lines');
    setXray(look === 'xray');
  }, []);
  const leaveView = useCallback(() => {
    setActivePreset(null);
    setAtStart(false);
  }, []);
  const turnEvents = useTurnEvents(leaveView);

  return {
    activePreset,
    projection,
    orbitTarget,
    xray,
    wireframe,
    ...cut,
    isStartingView: atStart && !cut.cutView.on,
    reframe: reframeOnce,
    placeCut: placeCutInView,
    setCameraPreset,
    turnToCubeView,
    turnToSide,
    fitView,
    resetView,
    toggleProjection,
    toggleXray,
    toggleWireframe,
    setLook,
    turnEvents,
    /** Something other than these controls moved the camera. */
    leaveView,
  };
}

export type BaseplateViewState = ReturnType<typeof useBaseplateViewState>;
