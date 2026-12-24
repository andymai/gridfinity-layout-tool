import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import type { Projection } from '@/shared/components/preview/CameraRig';
import type { CutBox, CutPlacement } from '@/shared/components/preview/cutView/cutPlacement';
import { DEFAULT_CUT, viewOfCut } from '@/shared/components/preview/cutView/cutPlacement';
import { NO_CUT } from '@/shared/components/preview/cutView/cutViewState';
import { useCutViewState } from '@/shared/components/preview/cutView/useCutViewState';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { useLatestRef } from '@/shared/hooks/useLatestRef';
import type { CameraDirection, CameraPreset } from '@/shared/utils/cameraPresets';
import { sphereFramingDistance } from '@/shared/utils/cameraPresets';
import type { PlateCut } from '../../utils/plateCut';
import { cutFocus, distanceToCut } from '../../utils/plateCut';
import { CAMERA_FOV, viewDistance } from './cameraUtils';
import { shiftView } from './recenterView';
import type { MoveCamera } from './useBaseplatePresetTransition';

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

/** What the camera came close to, which moves when the plate changes. */
export interface CutCloseUp {
  readonly isOn: (controls: OrbitControlsType) => boolean;
  readonly focus: () => CameraDirection;
}

/** The preview's view: projection, wireframe, X-ray, cut and camera view. */
export function useBaseplateViewState({
  controlsRef,
  moveCamera,
  stopMove,
  plateCut,
  cellMm,
  centerZ,
  shownRef,
}: {
  readonly controlsRef: RefObject<OrbitControlsType | null>;
  readonly moveCamera: MoveCamera;
  readonly stopMove: () => boolean;
  readonly plateCut: PlateCut;
  readonly cellMm: number;
  readonly centerZ: number;
  /** From the last time that this plate was cut. */
  readonly shownRef: RefObject<ShownPlate | null>;
}) {
  const [activePreset, setActivePreset] = useState<CameraPreset | null>(null);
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
  /** Whether the camera is on a cut, and at most this many close-ups away from it. */
  const looksAt = useCallback(
    (controls: OrbitControlsType, placement: CutPlacement, closeUps: number) => {
      const shown = shownRef.current;
      const reach = shown?.plate === plateCut ? shown.box : plateCut.body;
      return (
        viewDistance(controls) <= sphereFramingDistance(cellMm, CAMERA_FOV) * closeUps &&
        distanceToCut(controls.target.toArray(), placement, plateCut, reach) <= cellMm / 2
      );
    },
    [cellMm, plateCut, shownRef]
  );
  const showCut = useCallback(
    (placement: CutPlacement) => {
      placedRef.current = placement;
      closeUpRef.current = true;
      const controls = controlsRef.current;
      if (!controls) return;
      const { x, y, z } = controls.object.position.clone().sub(controls.target);
      const view = viewOfCut(placement, [x, y, z]);
      if (!view && looksAt(controls, placement, NEAR_ENOUGH)) {
        // It can be on its way to the other half, which was asked for just before.
        if (stopMove()) setActivePreset(null);
        return;
      }
      const distance = sphereFramingDistance(cellMm, CAMERA_FOV);
      moveCamera(view ?? [x, y, z], () => ({
        center: focusRef.current(placedRef.current),
        distance,
      }));
      if (view) setActivePreset(typeof view === 'string' ? view : null);
    },
    [cellMm, controlsRef, focusRef, looksAt, moveCamera, stopMove]
  );
  const { setCutView, placeCut, ...cut } = useCutViewState({
    onUse: countCut,
    onNewFace: showCut,
  });
  const { on: cutOn, placement: lastPlaced } = cut.cutView;
  useEffect(() => {
    placedRef.current = lastPlaced;
  }, [lastPlaced]);
  const closeUp = useMemo<CutCloseUp>(
    () => ({
      isOn: (controls) =>
        cutOn && closeUpRef.current && looksAt(controls, placedRef.current, FOLLOWS_WITHIN),
      focus: () => focusOf(placedRef.current),
    }),
    [cutOn, focusOf, looksAt]
  );
  const placeCutInView = useCallback(
    (placement: CutPlacement) => {
      const { axis, flipped } = placedRef.current;
      const controls = controlsRef.current;
      const sameFace = placement.axis === axis && placement.flipped === flipped;
      const from = sameFace && controls && closeUp.isOn(controls) ? closeUp.focus() : null;
      placeCut(placement);
      placedRef.current = placement;
      if (controls && from) shiftView(controls, from, closeUp.focus());
    },
    [closeUp, controlsRef, placeCut]
  );

  const setCameraPreset = useCallback(
    (preset: CameraPreset) => {
      trackViewToolUsed('baseplate', 'camera_preset');
      setActivePreset(preset);
      closeUpRef.current = false;
      moveCamera(preset);
    },
    [moveCamera]
  );
  const resetView = useCallback(() => {
    trackViewToolUsed('baseplate', 'reset');
    setActivePreset('top');
    closeUpRef.current = false;
    moveCamera('top');
    setCutView(NO_CUT);
  }, [moveCamera, setCutView]);
  const toggleProjection = useCallback(() => {
    trackViewToolUsed('baseplate', 'projection');
    if (controlsRef.current) setOrbitTarget(controlsRef.current.target.toArray());
    setProjection((p) => (p === 'perspective' ? 'orthographic' : 'perspective'));
  }, [controlsRef]);
  const toggleXray = useCallback(() => {
    trackViewToolUsed('baseplate', 'xray');
    setXray((on) => !on);
  }, []);
  const toggleWireframe = useCallback(() => {
    trackViewToolUsed('baseplate', 'wireframe');
    setWireframe((on) => !on);
  }, []);
  const handleOrbitStart = useCallback(() => setActivePreset(null), []);

  return {
    activePreset,
    projection,
    orbitTarget,
    xray,
    wireframe,
    ...cut,
    closeUp,
    placeCut: placeCutInView,
    setCameraPreset,
    resetView,
    toggleProjection,
    toggleXray,
    toggleWireframe,
    handleOrbitStart,
  };
}
