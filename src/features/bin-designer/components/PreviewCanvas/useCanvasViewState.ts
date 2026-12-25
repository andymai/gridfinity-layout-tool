/**
 * A designer canvas's view state (projection, wireframe, x-ray, cut, camera
 * preset and explode offsets), registered under its role so the two canvases can
 * hand the view to each other. A preview canvas opens with the live canvas's
 * view.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Box3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import {
  useDisplayedDesigner,
  useGetDisplayed,
} from '@/features/bin-designer/store/displayedDesign';
import { trackBinTool } from '@/features/bin-designer/utils/binEvents';
import type { ModelLook } from '@/shared/components/preview/bars/modelLook';
import type {
  CutBox,
  CutFrame,
  CutPlacement,
} from '@/shared/components/preview/cutView/cutPlacement';
import { viewOfCut } from '@/shared/components/preview/cutView/cutPlacement';
import { isPastCut } from '@/shared/components/preview/cutView/isPastCut';
import { NO_CUT } from '@/shared/components/preview/cutView/cutViewState';
import { useCutViewState } from '@/shared/components/preview/cutView/useCutViewState';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
import { useTurnEvents } from '@/shared/components/preview/useTurnEvents';
import { useLatestRef } from '@/shared/hooks/useLatestRef';
import type { CameraDirection, CameraPreset, CameraView } from '@/shared/utils/cameraPresets';
import type { Projection } from '../preview';
import { LID_OFFSET_DEFAULT } from '../preview';
import {
  visibleCanvasView,
  registerCanvasView,
  type CanvasRole,
  type CanvasView,
  type CanvasViewCommands,
} from './canvasViews';
import type { CanvasMoves } from './previewCanvasCamera';
import {
  REFRAME_THRESHOLD,
  applyCameraPose,
  readCameraPose,
  scaleCameraPose,
} from './previewCanvasCamera';

interface CanvasViewStateArgs extends Omit<CanvasMoves, 'turnToView'> {
  readonly role: CanvasRole;
  readonly controlsRef: React.RefObject<OrbitControlsType | null>;
  readonly invalidateRef: React.RefObject<(() => void) | null>;
  /** Drops the canvas's auto-frame animation in flight; see `CameraController`. */
  readonly stopFramingRef: React.RefObject<(() => void) | null>;
  /** The eye distance that frames this canvas's design. */
  readonly framedDistance: number;
  /** The middle of the design. A new one is where the camera looks next. */
  readonly framingTarget: CameraDirection;
  readonly cutFrame: CutFrame;
  /** A box around all that is on screen, also a raised lid and loose parts. */
  readonly shownBox: () => Box3 | undefined;
  /** Its design is shown in the view of another one, to compare the two. */
  readonly compares: boolean;
}

const countCut = (): void => trackBinTool('cut');

function viewportHeight(controls: OrbitControlsType): number {
  return controls.domElement?.clientHeight ?? 0;
}

export function useCanvasViewState({
  role,
  controlsRef,
  invalidateRef,
  stopFramingRef,
  framedDistance,
  framingTarget,
  cutFrame,
  shownBox,
  moveToView,
  zoomToFit,
  heading,
  landing,
  compares,
}: CanvasViewStateArgs) {
  const [initialView] = useState<CanvasView | null>(() =>
    role === 'preview' ? (visibleCanvasView()?.read() ?? null) : null
  );
  /** Where a scene opens that mounts now. */
  const [openingView, setOpeningView] = useState(initialView);
  const [wireframe, setWireframe] = useState(initialView?.wireframe ?? false);
  const [xray, setXray] = useState(initialView?.xray ?? false);
  const [supportsShown, setSupportsShown] = useState(initialView?.supportsShown ?? false);
  const [projection, setProjection] = useState<Projection>(
    initialView?.projection ?? 'perspective'
  );
  // Each camera gets orbit controls of its own, which start at this target.
  const [looked, setLooked] = useState<{
    readonly of: CameraDirection;
    readonly at: CameraDirection;
  } | null>(null);
  const orbitTarget =
    looked && looked.of.every((mm, axis) => mm === framingTarget[axis]) ? looked.at : framingTarget;
  const framingTargetRef = useLatestRef(framingTarget);
  const comparesRef = useLatestRef(compares);
  const [activePreset, setActivePreset] = useState<CameraPreset | null>(
    initialView ? initialView.activePreset : 'isometric'
  );
  // Lid explode slider (mm above the snapped position). Default = mid-explode
  // so both the lid and the bin's interior are visible when a lid is enabled.
  const [lidOffsetMm, setLidOffsetMm] = useState<number>(
    initialView?.lidOffsetMm ?? LID_OFFSET_DEFAULT
  );
  // Feet get their own offset, starting attached: a lid opens so you can see
  // inside, but feet are what the bin stands on. Sharing the lid's value also
  // stranded them 30mm down on a bin with no lid, where the slider that set it
  // is never rendered.
  const [feetOffsetMm, setFeetOffsetMm] = useState<number>(initialView?.feetOffsetMm ?? 0);
  // The knife rest starts mated at its planned gap: that gap IS the design
  // decision the preview is showing, so opening it by default would show a
  // spacing nobody chose.
  const [restOffsetMm, setRestOffsetMm] = useState<number>(initialView?.restOffsetMm ?? 0);
  const [atStart, setAtStart] = useState(initialView?.atStart ?? true);
  // The controls are up before the scene is, so it can have to open on a view.
  const earlyViewRef = useRef<CameraView | null>(null);
  const nameView = useCallback(
    (view: CameraView) => {
      earlyViewRef.current = controlsRef.current ? null : view;
      setActivePreset(typeof view === 'string' ? view : null);
      setAtStart(false);
    },
    [controlsRef]
  );
  const showView = useCallback(
    (view: CameraView) => {
      moveToView(view);
      nameView(view);
      setAtStart(view === 'isometric');
    },
    [moveToView, nameView]
  );
  const faceCut = useCallback(
    (placement: CutPlacement) => {
      const controls = controlsRef.current;
      if (!controls) return;
      const camera = controls.object;
      const eye = heading() ?? camera.position.clone().sub(controls.target).toArray();
      const shown = shownBox();
      const reach: CutBox = shown
        ? { min: shown.min.toArray(), max: shown.max.toArray() }
        : cutFrame.body;
      const isPast = isPastCut(camera, placement, cutFrame, reach, landing() ?? undefined);
      const view = viewOfCut(placement, eye) ?? (isPast ? eye : null);
      if (!view) return;
      moveToView(view, shown);
      nameView(view);
    },
    [controlsRef, cutFrame, heading, landing, moveToView, nameView, shownBox]
  );
  const { cutView, setCutView, toggleCut, pressCut, placeCut, moveCut, turnCutOff, closeCutPanel } =
    useCutViewState({
      initial: initialView?.cutView,
      onUse: countCut,
      onNewFace: faceCut,
    });
  const setCameraPreset = useCallback(
    (preset: CameraPreset) => {
      trackBinTool('camera_preset');
      showView(preset);
    },
    [showView]
  );
  const turnToCubeView = useCallback(
    (view: CameraView) => {
      trackBinTool('view_cube');
      moveToView(view, shownBox());
      nameView(view);
    },
    [moveToView, nameView, shownBox]
  );
  const turnToSide = useCallback(
    (view: CameraView) => {
      trackBinTool('camera_preset');
      moveToView(view, shownBox());
      nameView(view);
    },
    [moveToView, nameView, shownBox]
  );
  const fitView = useCallback(() => {
    trackBinTool('fit_view');
    zoomToFit(shownBox());
    setAtStart(false);
  }, [shownBox, zoomToFit]);
  const getDisplayed = useGetDisplayed();
  const showsAllParts = useDisplayedDesigner((s) => s.ui.hiddenParts.length === 0);
  const showStartingView = useCallback(() => {
    showView('isometric');
    setCutView(NO_CUT);
    if (role === 'live') getDisplayed().setHiddenParts([]);
  }, [getDisplayed, role, setCutView, showView]);
  const resetView = useCallback(() => {
    trackBinTool('reset');
    showStartingView();
  }, [showStartingView]);
  // The bars offer one look at a time, so there the keys do too.
  const oneLook = useFeatureFlag('model_editing');
  const toggleWireframe = useCallback(() => {
    trackBinTool('wireframe');
    setWireframe((w) => !w);
    if (oneLook) setXray(false);
  }, [oneLook]);
  const toggleXray = useCallback(() => {
    trackBinTool('xray');
    setXray((x) => !x);
    if (oneLook) setWireframe(false);
  }, [oneLook]);
  const setLook = useCallback((look: ModelLook) => {
    if (look !== 'solid') trackBinTool(look === 'lines' ? 'wireframe' : 'xray');
    setWireframe(look === 'lines');
    setXray(look === 'xray');
  }, []);
  const toggleSupports = useCallback(() => {
    trackBinTool('supports');
    setSupportsShown((shown) => !shown);
  }, []);
  const toggleProjection = useCallback(() => {
    trackBinTool('projection');
    const target = controlsRef.current?.target;
    if (target) setLooked({ of: framingTarget, at: target.toArray() });
    setProjection((p) => (p === 'perspective' ? 'orthographic' : 'perspective'));
  }, [controlsRef, framingTarget]);
  const separateLid = useCallback((mm: number) => {
    trackBinTool('parts_apart');
    setLidOffsetMm(mm);
  }, []);
  const separateFeet = useCallback((mm: number) => {
    trackBinTool('parts_apart');
    setFeetOffsetMm(mm);
  }, []);
  const separateRest = useCallback((mm: number) => {
    trackBinTool('parts_apart');
    setRestOffsetMm(mm);
  }, []);
  const leaveView = useCallback(() => {
    earlyViewRef.current = null;
    setActivePreset(null);
    setAtStart(false);
  }, []);
  const turnEvents = useTurnEvents(leaveView);

  // The handle outlives renders, so it reads the latest values through a ref.
  const latestRef = useRef({
    projection,
    wireframe,
    xray,
    supportsShown,
    activePreset,
    atStart,
    lidOffsetMm,
    feetOffsetMm,
    restOffsetMm,
    cutView,
    framedDistance,
    openingView,
  });
  useEffect(() => {
    latestRef.current = {
      projection,
      wireframe,
      xray,
      supportsShown,
      activePreset,
      atStart,
      lidOffsetMm,
      feetOffsetMm,
      restOffsetMm,
      cutView,
      framedDistance,
      openingView,
    };
  });

  const commandsRef = useRef<CanvasViewCommands>({
    setCameraPreset,
    resetView,
    fitView,
    toggleWireframe,
    toggleXray,
    toggleCut,
    toggleProjection,
  });
  useEffect(() => {
    commandsRef.current = {
      setCameraPreset,
      resetView,
      fitView,
      toggleWireframe,
      toggleXray,
      toggleCut,
      toggleProjection,
    };
  }, [
    setCameraPreset,
    resetView,
    fitView,
    toggleWireframe,
    toggleXray,
    toggleCut,
    toggleProjection,
  ]);

  useEffect(() => {
    return registerCanvasView(role, {
      read: () => {
        const { openingView: opening, ...latest } = latestRef.current;
        const controls = controlsRef.current;
        const center = (comparesRef.current ? opening?.center : null) ?? framingTargetRef.current;
        const shown = { ...latest, center };
        if (controls) return { ...shown, pose: readCameraPose(controls, viewportHeight(controls)) };
        if (!opening) return { ...shown, pose: null };
        const { pose, framedDistance: framed } = opening;
        return { ...shown, pose, center: opening.center, framedDistance: framed };
      },
      write: (view) => {
        setProjection(view.projection);
        setWireframe(view.wireframe);
        setXray(view.xray);
        setSupportsShown(view.supportsShown);
        setActivePreset(view.activePreset);
        setAtStart(view.atStart);
        setLidOffsetMm(view.lidOffsetMm);
        setFeetOffsetMm(view.feetOffsetMm);
        setRestOffsetMm(view.restOffsetMm);
        setCutView(view.cutView);
        const controls = controlsRef.current;
        if (!view.pose) return;
        earlyViewRef.current = null;
        if (!controls) {
          setOpeningView(view);
          return;
        }
        // A view framed for a design of another size keeps its direction and
        // its zoom relative to that design, so this design is framed the same way.
        const own = latestRef.current.framedDistance;
        const change = Math.abs(own - view.framedDistance) / view.framedDistance;
        const pose =
          view.framedDistance > 0 && change > REFRAME_THRESHOLD
            ? scaleCameraPose(view.pose, own / view.framedDistance)
            : view.pose;
        stopFramingRef.current?.();
        setLooked({ of: framingTargetRef.current, at: pose.target });
        applyCameraPose(controls.object, controls, pose, viewportHeight(controls));
        invalidateRef.current?.();
      },
      commands: {
        setCameraPreset: (preset) => commandsRef.current.setCameraPreset(preset),
        resetView: () => commandsRef.current.resetView(),
        fitView: () => commandsRef.current.fitView(),
        toggleWireframe: () => commandsRef.current.toggleWireframe(),
        toggleXray: () => commandsRef.current.toggleXray(),
        toggleCut: () => commandsRef.current.toggleCut(),
        toggleProjection: () => commandsRef.current.toggleProjection(),
      },
    });
  }, [role, controlsRef, comparesRef, framingTargetRef, invalidateRef, setCutView, stopFramingRef]);

  return {
    earlyViewRef,
    openingView,
    setOpeningView,
    wireframe,
    xray,
    supportsShown,
    toggleSupports,
    projection,
    orbitTarget,
    activePreset,
    lidOffsetMm,
    setLidOffsetMm,
    separateLid,
    feetOffsetMm,
    setFeetOffsetMm,
    separateFeet,
    restOffsetMm,
    setRestOffsetMm,
    separateRest,
    cutView,
    pressCut,
    placeCut,
    moveCut,
    turnCutOff,
    closeCutPanel,
    setCameraPreset,
    turnToCubeView,
    turnToSide,
    fitView,
    resetView,
    /** The same move without counting it: a double-tap can be two quick taps on a button. */
    showStartingView,
    toggleWireframe,
    toggleXray,
    setLook,
    toggleCut,
    toggleProjection,
    turnEvents,
    /** Something other than these controls moved the camera. */
    leaveView,
    isStartingView: atStart && !cutView.on && showsAllParts,
  };
}

export type CanvasViewState = ReturnType<typeof useCanvasViewState>;
