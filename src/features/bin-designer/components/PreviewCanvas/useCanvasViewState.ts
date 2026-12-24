/**
 * A designer canvas's view state (projection, wireframe, x-ray, cut, camera
 * preset and explode offsets), registered under its role so the two canvases can
 * hand the view to each other. A preview canvas opens with the live canvas's
 * view.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { trackBinTool } from '@/features/bin-designer/utils/binEvents';
import type { CutPlacement } from '@/shared/components/preview/cutView/cutPlacement';
import { viewOfCut } from '@/shared/components/preview/cutView/cutPlacement';
import { NO_CUT } from '@/shared/components/preview/cutView/cutViewState';
import { useCutViewState } from '@/shared/components/preview/cutView/useCutViewState';
import type { CameraPreset, CameraView } from '@/shared/utils/cameraPresets';
import type { Projection } from '../preview';
import { LID_OFFSET_DEFAULT } from '../preview';
import {
  canvasView,
  registerCanvasView,
  type CanvasRole,
  type CanvasView,
  type CanvasViewCommands,
} from './canvasViews';
import {
  REFRAME_THRESHOLD,
  applyCameraPose,
  readCameraPose,
  scaleCameraPose,
} from './previewCanvasCamera';

interface CanvasViewStateArgs {
  readonly role: CanvasRole;
  readonly controlsRef: React.RefObject<OrbitControlsType | null>;
  readonly invalidateRef: React.RefObject<(() => void) | null>;
  /** Drops the canvas's auto-frame animation in flight; see `CameraController`. */
  readonly stopFramingRef: React.RefObject<(() => void) | null>;
  /** The eye distance that frames this canvas's design. */
  readonly framedDistance: number;
  /** Animates the camera to a preset or a direction. */
  readonly moveToView: (view: CameraView) => void;
  /** Leaves the camera where a move has brought it. False when none was going on. */
  readonly stopMove: () => boolean;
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
  moveToView,
  stopMove,
}: CanvasViewStateArgs) {
  const [initialView] = useState<CanvasView | null>(() =>
    role === 'preview' ? (canvasView('live')?.read() ?? null) : null
  );
  const [wireframe, setWireframe] = useState(initialView?.wireframe ?? false);
  const [xray, setXray] = useState(initialView?.xray ?? false);
  const [projection, setProjection] = useState<Projection>(
    initialView?.projection ?? 'perspective'
  );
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
  const showPreset = useCallback(
    (preset: CameraPreset) => {
      moveToView(preset);
      setActivePreset(preset);
    },
    [moveToView]
  );
  const faceCut = useCallback(
    (placement: CutPlacement) => {
      const controls = controlsRef.current;
      if (!controls) return;
      const { x, y, z } = controls.object.position.clone().sub(controls.target);
      const view = viewOfCut(placement, [x, y, z]);
      if (!view) {
        // It can be on its way to the other half, which was asked for just before.
        if (stopMove()) setActivePreset(null);
        return;
      }
      moveToView(view);
      setActivePreset(typeof view === 'string' ? view : null);
    },
    [controlsRef, moveToView, stopMove]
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
      showPreset(preset);
    },
    [showPreset]
  );
  const showStartingView = useCallback(() => {
    showPreset('isometric');
    setCutView(NO_CUT);
  }, [setCutView, showPreset]);
  const resetView = useCallback(() => {
    trackBinTool('reset');
    showStartingView();
  }, [showStartingView]);
  const toggleWireframe = useCallback(() => {
    trackBinTool('wireframe');
    setWireframe((w) => !w);
  }, []);
  const toggleXray = useCallback(() => {
    trackBinTool('xray');
    setXray((x) => !x);
  }, []);
  const toggleProjection = useCallback(() => {
    trackBinTool('projection');
    setProjection((p) => (p === 'perspective' ? 'orthographic' : 'perspective'));
  }, []);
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
  // Clear active preset when user manually orbits
  const handleOrbitStart = useCallback(() => setActivePreset(null), []);

  // The handle outlives renders, so it reads the latest values through a ref.
  const latestRef = useRef({
    projection,
    wireframe,
    xray,
    activePreset,
    lidOffsetMm,
    feetOffsetMm,
    restOffsetMm,
    cutView,
    framedDistance,
  });
  useEffect(() => {
    latestRef.current = {
      projection,
      wireframe,
      xray,
      activePreset,
      lidOffsetMm,
      feetOffsetMm,
      restOffsetMm,
      cutView,
      framedDistance,
    };
  });

  const commandsRef = useRef<CanvasViewCommands>({
    setCameraPreset,
    resetView,
    toggleWireframe,
    toggleXray,
    toggleCut,
    toggleProjection,
  });
  useEffect(() => {
    commandsRef.current = {
      setCameraPreset,
      resetView,
      toggleWireframe,
      toggleXray,
      toggleCut,
      toggleProjection,
    };
  }, [setCameraPreset, resetView, toggleWireframe, toggleXray, toggleCut, toggleProjection]);

  useEffect(() => {
    return registerCanvasView(role, {
      read: () => {
        const controls = controlsRef.current;
        return {
          ...latestRef.current,
          pose: controls ? readCameraPose(controls, viewportHeight(controls)) : null,
        };
      },
      write: (view) => {
        setProjection(view.projection);
        setWireframe(view.wireframe);
        setXray(view.xray);
        setActivePreset(view.activePreset);
        setLidOffsetMm(view.lidOffsetMm);
        setFeetOffsetMm(view.feetOffsetMm);
        setRestOffsetMm(view.restOffsetMm);
        setCutView(view.cutView);
        const controls = controlsRef.current;
        if (!view.pose || !controls) return;
        // A view framed for a design of another size keeps its direction and
        // its zoom relative to that design, so this design is framed the same way.
        const own = latestRef.current.framedDistance;
        const change = Math.abs(own - view.framedDistance) / view.framedDistance;
        const pose =
          view.framedDistance > 0 && change > REFRAME_THRESHOLD
            ? scaleCameraPose(view.pose, own / view.framedDistance)
            : view.pose;
        stopFramingRef.current?.();
        applyCameraPose(controls.object, controls, pose, viewportHeight(controls));
        invalidateRef.current?.();
      },
      commands: {
        setCameraPreset: (preset) => commandsRef.current.setCameraPreset(preset),
        resetView: () => commandsRef.current.resetView(),
        toggleWireframe: () => commandsRef.current.toggleWireframe(),
        toggleXray: () => commandsRef.current.toggleXray(),
        toggleCut: () => commandsRef.current.toggleCut(),
        toggleProjection: () => commandsRef.current.toggleProjection(),
      },
    });
  }, [role, controlsRef, invalidateRef, setCutView, stopFramingRef]);

  return {
    initialView,
    wireframe,
    xray,
    projection,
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
    resetView,
    /** The same move without counting it: a double-tap can be two quick taps on a button. */
    showStartingView,
    toggleWireframe,
    toggleXray,
    toggleCut,
    toggleProjection,
    handleOrbitStart,
  };
}
