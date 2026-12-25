/**
 * Three.js 3D preview canvas for the bin designer.
 * Renders the generated mesh with enhanced lighting, gradient background,
 * smooth camera transitions, auto-framing, dimension lines, and a footprint grid.
 *
 * Camera math, the auto-framing controller and the preset-transition hook
 * live in `previewCanvasCamera.tsx`. The overlay components (TouchHint,
 * GeneratingIndicator) live in `previewCanvasOverlays.tsx`.
 */

import { useRef, useCallback, useEffect, useMemo, useState } from 'react';
import type { PointerEvent } from 'react';
import type { Group } from 'three';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
// Side-effect: must run before any <Text> mounts under this Canvas.
import '@/shared/webgl/configureTroikaText';
import { useShallow } from 'zustand/react/shallow';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import {
  useDisplayedDesigner,
  useGetDisplayed,
} from '@/features/bin-designer/store/displayedDesign';
import { useDesignPreview } from '@/features/bin-designer/store/designPreview';
import { useSettingsStore } from '@/core/store/settings';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { binSplitChunkUnits } from '@/shared/utils/binSplitFit';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import {
  BinMesh,
  LidMesh,
  StackPlateMesh,
  SlideTrayMesh,
  DetachableFeetMesh,
  KnifeRestMesh,
  SlantSupportMesh,
  LabelPlateMeshes,
  LidGuideLine,
  LidExplodeSlider,
  FeetDetachSlider,
  LID_OFFSET_DEFAULT,
  EXPLODE_SLIDER_SLOTS,
  BinAxisLabels,
  AssembledBinDimensions,
  CompartmentDimensions,
  CompartmentPicker,
  PartPicker,
  SupportAreas,
  MeasureTool,
  BinNameLabel,
  PreviewControls,
  PreviewSkeleton,
  GhostDividers,
  GhostWireframe,
  GhostCompartmentPreview,
  GhostLabelTabs,
  GhostScoops,
  GhostSlotLines,
  GhostAuthoredDividers,
  GhostDividerPieces,
  GhostCutouts,
  GhostLidCutouts,
  GhostWallCutouts,
  GhostHandles,
  GhostSurfaceText,
  GhostKnives,
  OverhangHighlight,
  BinSplitLines,
  SplitBinMeshes,
} from '../preview';
import type { SplitViewMode } from '../preview/PreviewControls';
import { GradientBackground } from '../preview/GradientBackground';
import { FindCause } from '../FindCause';
import { FootprintGrid } from '@/shared/components/preview/FootprintGrid';
import { SceneLighting } from '@/shared/components/preview/SceneLighting';
import { useDesignerKeyboard } from '../../hooks/useDesignerKeyboard';
import { useDoubleTapReset } from '../../hooks/useDoubleTapReset';
import { useSplitPreview } from '../../hooks/useSplitPreview';
import { useLayoutPrintBed } from '../../hooks/useLayoutPrintBed';
import { setPreviewCanvas, clearPreviewCanvas } from '../../utils/thumbnail';
import { cutStart } from '../../utils/cutStart';
import { cutoutEditorShows } from '../../utils/cutoutEditorShows';
import { describeBin, getStatusAnnouncement } from '../../utils/a11y';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { stackJunctionMm, stackPitchMm } from '@/shared/utils/heightUnits';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { hasDetachableFeet } from '@/features/bin-designer/types/base';
import { planKnifeRest } from '@/shared/utils/knifeRestPlan';
import { planHingeLid } from '@/shared/utils/hingeLidPlan';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import { SHORTCUTS } from '@/core/constants';
import { useToastStore } from '@/core/store/toast';
import {
  CameraController,
  usePresetTransition,
  framingDistance,
  framingCenter,
  poseAbout,
  CAMERA_FOV,
} from './previewCanvasCamera';
import {
  binFramingBox,
  itemFramingBox,
  previewFramingBox,
  shownFramingBox,
  shownSize,
} from '@/features/bin-designer/components/PreviewCanvas/previewFraming';
import { useSceneHighlight, useSceneWarning } from '../../hooks/useSceneHighlight';
import { useSupportAreas } from '../../hooks/useSupportAreas';
import { PreviewContextSync } from './PreviewContextSync';
import { useCanvasViewState } from './useCanvasViewState';
import { isCanvasOnTop, visibleCanvasView } from './canvasViews';
import type { CanvasRole, CanvasViewCommands } from './canvasViews';
import { PreviewBottom } from '@/shared/components/preview/bars/PreviewBottom';
import { CameraRig } from '@/shared/components/preview/CameraRig';
import { ORBIT_LIMITS } from '@/shared/utils/cameraPresets';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { PREVIEW_Z_OFFSET } from '../preview/LidMesh/lidAnchorZ';
import type { CutFrame } from '@/shared/components/preview/cutView/cutPlacement';
import { CutPanel } from '@/shared/components/preview/cutView/CutPanel';
import { cutPanelPlace, fitsOnePanel } from '@/shared/components/preview/cutView/cutPanelPlace';
import { CutView } from '@/shared/components/preview/cutView/CutView';
import { useCut } from '@/shared/components/preview/cutView/useCut';
import {
  FitViewButton,
  isOnViewCube,
  useRoomForViewCube,
  ViewCube,
} from '@/shared/components/preview/ViewCube';
import { IN_PICTURES } from '@/shared/components/preview/cutView/viewAids';
import { isKeyClaimed } from '@/features/bin-designer/utils/keyClaims';
import { printsLooseParts } from '@/features/bin-designer/utils/binParts';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import { SpaceMouseController } from '@/shared/spacemouse/components/SpaceMouseController';
import { TouchHint, GeneratingIndicator } from './previewCanvasOverlays';
import { PrintEstimateLine } from './PrintEstimateLine';
import {
  detectWebGL,
  WebGLFallback,
  WebGLErrorBoundary,
  WebGLContextLossGuard,
} from '@/shared/webgl';
import { WorkshopCanvas } from '../Workshop/WorkshopCanvas';
import { ColorToolOverlay } from './ColorToolOverlay';
import { LastGoodBin } from '@/features/bin-designer/components/PreviewCanvas/LastGoodBin';
import { DesignerToolBar } from './DesignerToolBar';
import { DesignerViewBar } from './DesignerViewBar';
import { MeasureOverlay } from './MeasureOverlay';
import { PartNameTag } from './PartNameTag';
import { PartToolbar } from './PartToolbar';
import { useHiddenParts } from './useHiddenParts';
import { useLetGoOfPart } from './useLetGoOfPart';
import type { NameTagHandle } from '@/shared/components/preview/parts/NameTag';
import type { PartBarHandle } from '@/shared/components/preview/parts/PartBar';
import type { PickHintHandle } from '@/shared/components/preview/parts/PickHint';
import { PartHint } from '@/shared/components/preview/parts/PartHint';
import { useEndPartHintOnSelect } from '@/shared/components/preview/parts/partHintState';
import { PickHint } from '@/shared/components/preview/parts/PickHint';
import type { FeatureListHandle } from '@/shared/components/preview/bars/ViewBar';
import type { ScreenRect } from '@/shared/components/preview/parts/placeBeside';
import type { ColorZone } from '@/features/bin-designer/types/featureColors';
import { PipetteIcon } from '@/design-system/Icon';
import { IconButton } from '@/design-system';
import { useSwapZoneWithToast } from '../../hooks/useSwapZoneWithToast';
import { savePreviewColor, usePreviewColor } from '../../hooks/usePreviewColor';
import { trackBinSplitView, trackBinTool } from '@/features/bin-designer/utils/binEvents';
import { Snow, SnowCoverScope, useSnow } from '@/shared/components/preview/Snow';
import { PreviewBackgroundScope } from '@/shared/components/preview/usePreviewColors';

interface PreviewCanvasProps {
  /**
   * Hide non-mesh chrome (footprint grid, dimension lines/labels, name label)
   * so only the bin on its gradient background is captured. Used by the
   * dev-only thumbnail route; the normal designer leaves it false.
   */
  readonly hideChrome?: boolean;
  /**
   * `preview` draws a proposed design over the live canvas, under a displayed
   * design provider. It owns nothing the live canvas owns: no capture
   * registration, keyboard, split driver, measuring or colour picks, and no
   * preserved drawing buffer.
   */
  readonly canvasRole?: CanvasRole;
  /**
   * Turn the view that is taken over about the middle of this bin, as after an
   * edit. A proposed design leaves it where it was, to compare the two.
   */
  readonly centersView?: boolean;
}

/** The split pieces the live design needs; a preview builds its own. */
function SplitPreviewDriver() {
  useSplitPreview();
  return null;
}

/**
 * View keys act on the canvas the user sees: the preview while one is up. Undo
 * and redo always act on the store, once.
 */
function DesignerKeyboard({
  own,
  onUndo,
  onRedo,
  onToolSwitch,
}: {
  own: CanvasViewCommands;
  onUndo: () => void;
  onRedo: () => void;
  onToolSwitch: () => void;
}) {
  const visible = useCallback(
    (): CanvasViewCommands => visibleCanvasView()?.commands ?? own,
    [own]
  );
  const onCameraPreset = useCallback(
    (preset: Parameters<CanvasViewCommands['setCameraPreset']>[0]) =>
      visible().setCameraPreset(preset),
    [visible]
  );
  const onResetView = useCallback(() => visible().resetView(), [visible]);
  const onFitView = useCallback(() => visible().fitView(), [visible]);
  const onToggleWireframe = useCallback(() => visible().toggleWireframe(), [visible]);
  const onToggleXray = useCallback(() => visible().toggleXray(), [visible]);
  const onToggleCut = useCallback(() => visible().toggleCut(), [visible]);
  const onToggleProjection = useCallback(() => visible().toggleProjection(), [visible]);
  useDesignerKeyboard({
    onCameraPreset,
    onResetView,
    onFitView,
    onToggleWireframe,
    onToggleXray,
    onToggleCut,
    onToggleProjection,
    onUndo,
    onRedo,
    onToolSwitch,
  });
  return null;
}

export function PreviewCanvas(props: PreviewCanvasProps = {}) {
  const itemKind = useDisplayedDesigner((s) => s.itemKind);
  return (
    <PreviewBackgroundScope value>
      {itemKind === 'assembly' ? (
        <WorkshopCanvas />
      ) : (
        <SnowCoverScope>
          <BinPreviewCanvas {...props} />
        </SnowCoverScope>
      )}
    </PreviewBackgroundScope>
  );
}

function BinPreviewCanvas({
  hideChrome = false,
  canvasRole: role = 'live',
  centersView = false,
}: PreviewCanvasProps = {}) {
  const t = useTranslation();
  const { readoutValue, symbol } = useMeasureUnit();
  const isPreview = role === 'preview';
  const controlsRef = useRef<OrbitControlsType>(null);
  const invalidateRef = useRef<(() => void) | null>(null);
  const stopFramingRef = useRef<(() => void) | null>(null);
  const webgl = detectWebGL();

  const previewColor = usePreviewColor();

  // Clean up canvas ref on unmount. A preview never registered one.
  useEffect(() => {
    if (isPreview) return;
    return () => clearPreviewCanvas();
  }, [isPreview]);

  const {
    wasmStatus,
    generationStatus,
    isDraft,
    hasMesh,
    meshError,
    params,
    envelope,
    structure,
    designName,
    canRevert,
    splitViewMode,
    setSplitViewMode,
    splitPieceMeshes,
    colorTool,
    setColorTool,
    setPickerOverlay,
  } = useDisplayedDesigner(
    useShallow((s) => ({
      wasmStatus: s.wasmStatus,
      generationStatus: s.generation.status,
      isDraft: s.generation.isDraft,
      hasMesh: s.generation.mesh !== null && s.generation.mesh.vertices !== null,
      meshError: s.generation.mesh?.error ?? null,
      params: s.params,
      envelope: s.envelope,
      structure: s.structure,
      designName: s.designName,
      canRevert: s.history.past.length > 0,
      splitViewMode: s.ui.splitViewMode,
      setSplitViewMode: s.setSplitViewMode,
      splitPieceMeshes: s.ui.splitPieceMeshes,
      colorTool: s.ui.colorTool,
      setColorTool: s.setColorTool,
      setPickerOverlay: s.setPickerOverlay,
    }))
  );

  // Scene dimensions
  const width = envelope?.width ?? params.width;
  const depth = envelope?.depth ?? params.depth;
  const height = params.height;
  const framingBox = useMemo(
    () => itemFramingBox(params, envelope, structure),
    [params, envelope, structure]
  );
  const framingTarget = useMemo<readonly [number, number, number]>(() => {
    const c = framingCenter(framingBox);
    return [c.x, c.y, c.z];
  }, [framingBox]);
  const presetFramingBox = useMemo(
    () => (structure?.kind === 'importedMesh' ? framingBox : previewFramingBox(params)),
    [framingBox, params, structure]
  );
  const framedDistance = framingDistance(framingBox, CAMERA_FOV);

  // Smooth camera preset transitions
  const moves = usePresetTransition(
    controlsRef,
    invalidateRef,
    params.width,
    params.depth,
    params.height,
    params.gridUnitMm,
    params.heightUnitMm,
    params.gridUnitMmY,
    presetFramingBox
  );
  const modelRef = useRef<Group>(null);
  const { gridUnitMm, gridUnitMmY, heightUnitMm } = params;
  const shownBox = useCallback(() => {
    const body = envelope
      ? null
      : binFramingBox(width, depth, height, gridUnitMm, heightUnitMm, gridUnitMmY);
    return modelRef.current ? shownFramingBox(modelRef.current, body) : undefined;
  }, [envelope, width, depth, height, gridUnitMm, gridUnitMmY, heightUnitMm]);

  const cutFrame = useMemo((): CutFrame => {
    const size = shownSize(params, envelope, structure);
    const { min, max } = binFramingBox(
      width,
      depth,
      size.height,
      size.gridUnitMm,
      size.heightUnitMm,
      size.gridUnitMmY
    );
    return {
      body: {
        min: [min[0], min[1], min[2] + PREVIEW_Z_OFFSET],
        max: [max[0], max[1], max[2] + PREVIEW_Z_OFFSET],
      },
      start: envelope ? {} : cutStart(params),
    };
  }, [params, envelope, structure, width, depth]);

  const view = useCanvasViewState({
    role,
    controlsRef,
    invalidateRef,
    stopFramingRef,
    framedDistance,
    ...moves,
    framingTarget,
    cutFrame,
    shownBox,
    compares: isPreview && !centersView,
  });
  const {
    openingView,
    setOpeningView,
    wireframe,
    xray,
    projection,
    orbitTarget,
    activePreset,
    lidOffsetMm,
    setLidOffsetMm,
    separateLid,
    feetOffsetMm,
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
    fitView,
    resetView,
    showStartingView,
    toggleWireframe,
    toggleXray,
    toggleCut,
    toggleProjection,
    turnEvents,
    leaveView,
  } = view;
  const lastGood = useDisplayedDesigner((s) => {
    const { lastGood: build } = s.generation;
    const isHere = build?.session === s.designSession && s.itemKind === 'bin';
    return !isPreview && !hasMesh && isHere && s.wasmStatus === 'ready' ? build : null;
  });
  const session = useDisplayedDesigner((s) => s.designSession);
  const [openedIn, setOpenedIn] = useState(session);
  if (!isPreview && openedIn !== session) {
    setOpenedIn(session);
    setOpeningView(null);
  }
  const cameraInitialView = useMemo(
    () =>
      openingView?.pose
        ? {
            pose:
              centersView || !isPreview
                ? poseAbout(framingTarget, openingView.center, openingView.pose)
                : openingView.pose,
            framedDistance: openingView.framedDistance,
          }
        : undefined,
    [openingView, centersView, isPreview, framingTarget]
  );
  const ownViewCommands = useMemo<CanvasViewCommands>(
    () => ({
      setCameraPreset,
      resetView,
      fitView,
      toggleWireframe,
      toggleXray,
      toggleCut,
      toggleProjection,
    }),
    [setCameraPreset, resetView, fitView, toggleWireframe, toggleXray, toggleCut, toggleProjection]
  );

  const ownsKey = useCallback(
    (e: KeyboardEvent) => isCanvasOnTop(role) && !isKeyClaimed(e),
    [role]
  );
  const { cut, setModelBox } = useCut(
    cutView.on ? cutView.placement : null,
    cutFrame.body,
    cutFrame.start
  );
  const highlight = useSceneHighlight();
  const warning = useSceneWarning();

  const swapZoneWithToast = useSwapZoneWithToast();

  // Clicking a zone with eyedropper opens the picker at the click point.
  // Clicking during the swap flow advances the swap state machine (the
  // store also accepts panel-row picks, so this is one of two entry paths).
  // pickerOverlay lives in the store, so any path that clears `colorTool`
  // (toolbar buttons, multi-color toggle, ESC, banner X) clears the
  // picker atomically — no orphaned floating picker after the tool exits.
  const handleZoneClick = useCallback(
    (zone: ColorZone, screen: { x: number; y: number }) => {
      if (colorTool === 'eyedropper') {
        setPickerOverlay({ zone, x: screen.x, y: screen.y });
        return;
      }
      if (colorTool === 'swap-pick-first' || colorTool === 'swap-pick-second') {
        swapZoneWithToast(zone);
      }
    },
    [colorTool, swapZoneWithToast, setPickerOverlay]
  );

  // Picker closes on user dismissal; eyedropper mode persists so the user
  // can recolor multiple zones in one session.
  const handleClosePicker = useCallback(() => setPickerOverlay(null), [setPickerOverlay]);

  // A bin can carry several sliders, and they share one anchor on the right
  // edge — so each takes the next free slot down the list.
  const showLidSlider = useMemo(() => shouldGenerateLid(params), [params]);
  const showFeetSlider = hasDetachableFeet(params.base);
  // Companion only: an integrated rest is part of the block, so there is
  // nothing to separate from it.
  const showRestSlider = useMemo(() => planKnifeRest(params)?.style === 'companion', [params]);
  // The angle a hinged lid comes to rest at, or null when this lid is not
  // hinged. Read from the PLAN, so the slider cannot offer an angle the
  // geometry was not trimmed for.
  const hingeStopDeg = useMemo(() => planHingeLid(params).geometry?.stopAngleDeg ?? null, [params]);
  const restSliderSlot = EXPLODE_SLIDER_SLOTS[(showLidSlider ? 1 : 0) + (showFeetSlider ? 1 : 0)];

  // Reset the explode slider to its default whenever it reappears. Without
  // this, a stale value (e.g. 80mm from a previous session) persists across the
  // slider's unmount/remount cycle — hiding the slider doesn't clear the
  // parent-owned `lidOffsetMm`.
  const wasLidSliderShownRef = useRef(showLidSlider);
  useEffect(() => {
    if (showLidSlider && !wasLidSliderShownRef.current) {
      setLidOffsetMm(LID_OFFSET_DEFAULT);
    }
    wasLidSliderShownRef.current = showLidSlider;
  }, [showLidSlider, setLidOffsetMm]);

  // Same stale-value problem the lid has: the rest's slider unmounts with the
  // rest, but the offset it set is parent-owned and outlives it.
  const wasRestEnabledRef = useRef(showRestSlider);
  useEffect(() => {
    if (showRestSlider && !wasRestEnabledRef.current) setRestOffsetMm(0);
    wasRestEnabledRef.current = showRestSlider;
  }, [showRestSlider, setRestOffsetMm]);

  const { printBedSize: bedSize, printBedDepth: bedDepth } = useLayoutPrintBed();
  const maxGrid = useMemo(
    () => binSplitChunkUnits(params, bedSize, bedDepth),
    [bedSize, bedDepth, params]
  );
  const needsSplit = params.width > maxGrid.width || params.depth > maxGrid.depth;

  // Show split piece meshes when pieces are generated and bin needs splitting
  const showSplitPieces = splitPieceMeshes.length > 0 && needsSplit;
  // Apart, the pieces no longer meet the whole bin's size lines; each piece names its own size.
  const piecesApart = showSplitPieces && splitViewMode === 'exploded';

  // Screen reader description
  const binDescription = describeBin(params);
  const statusAnnouncement = getStatusAnnouncement(wasmStatus, generationStatus, hasMesh, t);

  const measureActive = useDisplayedDesigner((s) => s.ui.measure.active);
  // Shift and drag measures without the tool.
  const isMeasured = useDisplayedDesigner((s) => s.ui.measure.points.length > 0);
  const setMeasureActive = useDisplayedDesigner((s) => s.setMeasureActive);
  const toggleMeasure = useCallback(() => {
    trackBinTool('measure');
    setMeasureActive(!measureActive);
  }, [measureActive, setMeasureActive]);
  const changeSplitView = useCallback(
    (mode: SplitViewMode) => {
      trackBinSplitView(splitViewMode, mode);
      setSplitViewMode(mode);
    },
    [splitViewMode, setSplitViewMode]
  );

  const undo = useDisplayedDesigner((s) => s.undo);
  const redo = useDisplayedDesigner((s) => s.redo);
  // Ghost overlays read bin sub-configs (compartments, scoop, dividers, …);
  // gate them off for non-bin item kinds.
  const isBinKind = useDisplayedDesigner((s) => s.itemKind === 'bin');
  const addToast = useToastStore((s) => s.addToast);
  const { navigateToPlanner } = useDesignerRouting();

  // Revert to last working configuration on generation error
  const handleRevert = useCallback(() => {
    undo();
    addToast({ message: t('binDesigner.revertedToWorking'), type: 'info', duration: 3000 });
  }, [undo, addToast, t]);

  const getDisplayed = useGetDisplayed();
  const handleRetry = useCallback(() => {
    // A preview has no retry: its build is not the store's, and a retry
    // writes the params it reads back into the store.
    if (isPreview || wasmStatus === 'unsupported') return;
    if (wasmStatus === 'error') {
      window.location.reload();
    } else {
      const { params: currentParams, setParams } = getDisplayed();
      setParams({ ...currentParams });
    }
  }, [isPreview, wasmStatus, getDisplayed]);

  const showColors = params.featureColors.enabled;
  const modelEditing = useFeatureFlag('model_editing');
  /** The view bar and the tool bar, in place of the older controls. */
  const barsShown = modelEditing && !hideChrome;
  const isSlanted = resolveSlant(params) !== null;
  const canCheckSupports = barsShown && isBinKind && !needsSplit && !isSlanted;
  const checksSupports = canCheckSupports && view.supportsShown;
  const supports = useSupportAreas(checksSupports);
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const hasLooseParts = checksSupports && printsLooseParts(params, nozzleSizeMm);
  const parts = useMemo(() => (modelEditing ? binParts(params) : []), [modelEditing, params]);
  const hasTray = parts.some(({ kind }) => kind === 'tray');
  const hiddenParts = useHiddenParts({
    canHide: { lid: showLidSlider, feet: showFeetSlider, tray: hasTray, rest: showRestSlider },
    barsShown,
    isPreview,
  });
  const lidHidden = hiddenParts.includes('lid');
  // Without a lid on screen there is no slider to lower it, and the plates and
  // the tray would hang out of their places.
  const slideOutMm = showLidSlider && !lidHidden ? lidOffsetMm : 0;
  const pictureSlideOutMm = showLidSlider ? lidOffsetMm : 0;

  // Responsive state for touch optimizations
  const { isDesktop, isMobile, isTouchDevice, viewportHeight } = useResponsive();
  const [previewRef, roomForCube, isNarrow] = useRoomForViewCube(isMobile);
  const showViewCube = !hideChrome && roomForCube;
  // Cursor swap only applies when multi-color is on too — `colorTool` is
  // cleared on disable, but guard defensively in case state ever drifts.
  const toolActive = colorTool !== null && showColors;
  const toolInUse = measureActive || toolActive;
  const editorShows = useDisplayedDesigner((s) => cutoutEditorShows(s) || s.ui.bentoWorkspaceOpen);
  const inWorkspace = isDesktop && editorShows;
  const onePanel = fitsOnePanel(isMobile, viewportHeight);
  /** The bar of a tool in use has the room of the cut panel. */
  const toolInPlaceOfCut = barsShown && onePanel && toolInUse;
  const cutPanelShown = !hideChrome && !!cut && cutView.panelOpen && !toolInPlaceOfCut;
  const endTool = (): void => {
    setMeasureActive(false);
    setPickerOverlay(null);
    setColorTool(null);
  };
  const pressCutButton = (): void => {
    if (toolInPlaceOfCut) {
      endTool();
      if (cutView.on && cutView.panelOpen) return;
    }
    pressCut();
  };
  const panelPlace = cutPanelPlace(
    isMobile,
    barsShown ? [] : [showLidSlider, showFeetSlider, showRestSlider],
    barsShown
  );

  // Double-tap to reset view (touch only). The hook ignores multi-touch
  // gestures so pinch-to-zoom never misfires as a double-tap.
  const isPressOnCube = useCallback(
    (e: PointerEvent) =>
      showViewCube &&
      isOnViewCube({ x: e.clientX, y: e.clientY }, e.currentTarget.getBoundingClientRect()),
    [showViewCube]
  );
  const {
    onPointerDown: onDoubleTapPointerDown,
    onPointerUp: onDoubleTapPointerUp,
    onPointerCancel: onDoubleTapPointerCancel,
  } = useDoubleTapReset({
    onDoubleTap: showStartingView,
    disabled: isDesktop,
    ignores: isPressOnCube,
  });

  // A Manifold pre-draft can land while the exact worker's WASM is still
  // loading (cold start) — show it rather than the skeleton; the overlay below
  // keeps signalling that the exact geometry is still on its way.
  const proposalShown = useDesignPreview((session) => !!session?.generation.mesh);
  const showSkeleton =
    !hasMesh ||
    wasmStatus === 'error' ||
    wasmStatus === 'unsupported' ||
    (wasmStatus !== 'ready' && !isDraft);
  // The draft of a saved bin shows before its build starts. Once a build is
  // complete, a draft is all that this bin gets.
  const draftWaits = isDraft && (generationStatus !== 'complete' || wasmStatus !== 'ready');
  const showOverlay = (generationStatus === 'generating' || draftWaits) && hasMesh;

  const tagRef = useRef<NameTagHandle>(null);
  const movePartTag = useCallback((x: number, y: number) => tagRef.current?.moveTo(x, y), []);
  const partToolbarRef = useRef<PartBarHandle>(null);
  const placePartToolbar = useCallback(
    (place: ScreenRect) => partToolbarRef.current?.moveTo(place),
    []
  );
  const pickHintRef = useRef<PickHintHandle>(null);
  const showPickHint = useCallback((x: number, y: number) => pickHintRef.current?.show(x, y), []);
  const listRef = useRef<FeatureListHandle>(null);
  // Measure and the color tool take clicks on the bin, and a proposed design must
  // not pin the live one.
  const clicksFree = isBinKind && !isPreview && !measureActive && !toolActive;
  const pickingParts = modelEditing && clicksFree && !hideChrome;
  useLetGoOfPart({ pickingParts, isPreview, parts, hiddenParts });
  const partSelected = useDisplayedDesigner((s) => s.ui.selectedPartKey !== null);
  useEndPartHintOnSelect(pickingParts && partSelected);
  const seasonalSnow = useSnow();
  const snow = isPreview || hideChrome ? null : seasonalSnow;
  const settles =
    !wireframe && !xray && !cut && !toolInUse && !isMeasured && !checksSupports && !piecesApart;
  const bottomTaken = (isMobile && cutPanelShown) || (isNarrow && partSelected);

  return (
    <div
      ref={previewRef}
      data-chrome="quiet"
      className={`@container relative h-full w-full touch-manipulation ${
        toolActive ? '[&_canvas]:cursor-crosshair' : ''
      }`}
      onPointerDown={onDoubleTapPointerDown}
      onPointerUp={onDoubleTapPointerUp}
      onPointerCancel={onDoubleTapPointerCancel}
      // Page translators rewrap the frequently-updated overlay/status text
      // below, desyncing React's DOM and crashing the reconciler. This is a
      // 3D tool surface (icons + live status), so opting it out of translation
      // costs nothing and keeps the canvas subtree stable.
      translate="no"
    >
      {/* ARIA live region for status announcements */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {statusAnnouncement}
      </div>

      {!isPreview && (
        <>
          <SplitPreviewDriver />
          <DesignerKeyboard
            own={ownViewCommands}
            onUndo={undo}
            onRedo={redo}
            onToolSwitch={navigateToPlanner}
          />
        </>
      )}

      {!webgl.available && webgl.reason ? (
        <WebGLFallback />
      ) : showSkeleton ? (
        // A preview shows only once it has a mesh; its build state is the
        // caller's to show.
        isPreview ? null : (
          <PreviewSkeleton
            wasmStatus={wasmStatus}
            generationStatus={generationStatus}
            errorMessage={meshError}
            onRetry={handleRetry}
            onRevert={handleRevert}
            canRevert={canRevert}
            findCause={isBinKind ? <FindCause /> : undefined}
            backdrop={
              lastGood &&
              !proposalShown && (
                <LastGoodBin build={lastGood}>
                  <BinPreviewCanvas canvasRole="preview" centersView hideChrome />
                </LastGoodBin>
              )
            }
          />
        )
      ) : (
        <PanelErrorBoundary panelName="3D Preview">
          <WebGLErrorBoundary>
            <Canvas
              // On the canvas alone: an image hides the controls inside it from a screen reader.
              role="img"
              aria-label={binDescription}
              frameloop="demand"
              onCreated={({ gl }) => {
                if (!isPreview) setPreviewCanvas(gl.domElement);
              }}
              // The live canvas keeps its buffer for captures; nothing captures
              // a preview, and the second buffer costs a frame's worth of memory.
              // The cut view fills its cut with the stencil buffer.
              gl={{ antialias: true, stencil: true, preserveDrawingBuffer: !isPreview }}
            >
              <CameraRig
                projection={projection}
                initialPosition={[100, -100, 80]}
                target={orbitTarget}
                // Past the far side of the bin from as far away as the controls let it be.
                far={Math.max(2000, 4 * framedDistance)}
              />
              {!isPreview && <PreviewContextSync />}
              <WebGLContextLossGuard />
              {(!isPreview || centersView) && <SpaceMouseController onMoved={leaveView} />}

              <GradientBackground />

              {/* 3-point lighting (theme-aware ground bounce) */}
              <SceneLighting />

              {/* Camera controller for auto-framing */}
              <CameraController
                controlsRef={controlsRef}
                invalidateRef={invalidateRef}
                projection={projection}
                width={width}
                depth={depth}
                height={height}
                gridUnitMm={params.gridUnitMm}
                gridUnitMmY={params.gridUnitMmY}
                heightUnitMm={params.heightUnitMm}
                initialView={cameraInitialView}
                stopFramingRef={stopFramingRef}
                earlyViewRef={view.earlyViewRef}
                framingBox={framingBox}
              />

              <CutView
                modelRef={modelRef}
                cut={cut}
                highlight={highlight}
                onModelBox={setModelBox}
                // A finger on the model turns it; the panel's slider moves the cut there.
                {...(isTouchDevice ? {} : { onMove: moveCut })}
              >
                {/* Bin mesh — swap for per-piece meshes when split */}
                {showSplitPieces ? (
                  <SplitBinMeshes
                    color={previewColor}
                    wireframe={wireframe}
                    xray={xray}
                    {...(isPreview ? {} : { onZoneClick: handleZoneClick })}
                  />
                ) : (
                  <BinMesh
                    wireframe={wireframe}
                    xray={xray}
                    color={previewColor}
                    {...(isPreview ? {} : { onZoneClick: handleZoneClick })}
                  />
                )}

                {/* Click-lock lid (renders only when params.lid.enabled produced
                a mesh). `lidOffsetMm` controls position + opacity in lockstep. */}
                <group visible={!lidHidden} userData={IN_PICTURES}>
                  <LidMesh
                    color={previewColor}
                    lidOffsetMm={lidOffsetMm}
                    wireframe={wireframe}
                    xray={xray}
                    showSplitPieces={showSplitPieces}
                  />
                  {/* Separate stack-grid baseplate (renders only when
                params.lid.separateStackPlate produced a mesh) — floats above
                the lid to show the glue-on split. */}
                  <StackPlateMesh
                    color={previewColor}
                    lidOffsetMm={lidOffsetMm}
                    wireframe={wireframe}
                    xray={xray}
                  />
                </group>
                {/* Sliding tray, seated on its rail (renders only when
                params.slide produced a mesh). Shown in place because the
                mechanism is the point, and how far it stands proud of the rim
                is only obvious when you can see it sitting there. */}
                <group visible={!hiddenParts.includes('tray')} userData={IN_PICTURES}>
                  <SlideTrayMesh
                    color={previewColor}
                    lidOffsetMm={slideOutMm}
                    pictureOffsetMm={pictureSlideOutMm}
                    wireframe={wireframe}
                    xray={xray}
                  />
                </group>
                <group visible={!hiddenParts.includes('feet')} userData={IN_PICTURES}>
                  <DetachableFeetMesh
                    color={previewColor}
                    offsetMm={feetOffsetMm}
                    wireframe={wireframe}
                    xray={xray}
                  />
                </group>
                {/* Knife-block handle rest, standing beside the block on the same
                ground plane (renders only when the design's rest is a
                companion and the worker produced it). */}
                <group visible={!hiddenParts.includes('rest')} userData={IN_PICTURES}>
                  <KnifeRestMesh
                    color={previewColor}
                    offsetMm={restOffsetMm}
                    wireframe={wireframe}
                    xray={xray}
                  />
                </group>
                <SlantSupportMesh color={previewColor} wireframe={wireframe} xray={xray} />
                {/* Swappable label plates (socket mode): seated in their sockets
                and again in a reference row beside the bin. Shares the explode
                slider — it withdraws the seated ones, the row stays put. */}
                <LabelPlateMeshes
                  color={previewColor}
                  lidOffsetMm={slideOutMm}
                  pictureOffsetMm={pictureSlideOutMm}
                  wireframe={wireframe}
                  hideReferenceRow={cut !== null}
                />
              </CutView>
              <group visible={!lidHidden} userData={IN_PICTURES}>
                {/* Dashed guide line between bin's lip top and lid's mating opening,
                visible only when the lid is meaningfully exploded. */}
                {params.lid.enabled && params.base.stackingLip && (
                  <LidGuideLine lidOffsetMm={lidOffsetMm} />
                )}

                {/* Through-cuts in the lid's plate. Outside the bin-overlay block
                below because it rides the lid, not the bin, and needs the same
                explode offset the lid mesh does. */}
                <GhostLidCutouts lidOffsetMm={lidOffsetMm} />
              </group>

              {/* Ghost outlines during generation (bin-only feature overlays) */}
              {isBinKind && (
                <>
                  <GhostWireframe />
                  <GhostDividers />
                  <GhostCompartmentPreview />
                  <GhostLabelTabs />
                  <GhostScoops />
                  <GhostSlotLines />
                  <GhostAuthoredDividers />
                  <GhostDividerPieces hideReference={cut !== null} />
                  <GhostCutouts />
                  <GhostWallCutouts />
                  <GhostHandles />
                  <GhostSurfaceText />
                  <GhostKnives />
                </>
              )}

              {/* Overhang-section hover highlight — lights up the affected wall */}
              <OverhangHighlight />

              {/* Split lines for oversized bins — hidden when pieces are shown */}
              {!showSplitPieces && <BinSplitLines />}

              {snow?.on && !proposalShown && (
                <Snow
                  modelRef={modelRef}
                  isMobile={isMobile}
                  settles={settles}
                  throws={!modelEditing}
                  viewCube={showViewCube}
                />
              )}

              {/* Footprint grid */}
              {!hideChrome && (
                <FootprintGrid
                  width={width}
                  depth={depth}
                  gridUnitMm={params.gridUnitMm}
                  gridUnitMmY={params.gridUnitMmY}
                />
              )}

              {!hideChrome && !piecesApart && (
                <>
                  <BinAxisLabels
                    width={width}
                    depth={depth}
                    gridUnitMm={params.gridUnitMm}
                    gridUnitMmY={params.gridUnitMmY}
                  />
                  {isBinKind && (
                    <>
                      <AssembledBinDimensions
                        width={width}
                        depth={depth}
                        gridUnitMm={params.gridUnitMm}
                        gridUnitMmY={params.gridUnitMmY}
                        stackPitchLabel={
                          params.base.stackingLip
                            ? t('stackSolver.overlayPitch', {
                                pitch: readoutValue(
                                  stackPitchMm(
                                    height,
                                    params.heightUnitMm,
                                    stackJunctionMm(params.base.lowProfile)
                                  )
                                ),
                                unit: symbol,
                              })
                            : undefined
                        }
                      />
                      {!showSplitPieces && (
                        <>
                          {/* Active-compartment cavity dimensions (hover/select driven) */}
                          <CompartmentDimensions />
                          {clicksFree && !pickingParts && <CompartmentPicker />}
                        </>
                      )}
                    </>
                  )}
                  <BinNameLabel
                    width={width}
                    depth={depth}
                    gridUnitMm={params.gridUnitMm}
                    gridUnitMmY={params.gridUnitMmY}
                    name={designName}
                  />
                </>
              )}

              {/* Measuring tool. Last in the scene so its overlay draws over the
                  model; it raycasts the mesh arrays itself rather than joining
                  the scene, so nothing here reaches the published GLB. */}
              {!isPreview && (
                <MeasureTool
                  highlight={highlight}
                  modelRef={modelRef}
                  cut={cut?.plane ?? null}
                  inPieces={showSplitPieces}
                  viewCube={showViewCube}
                  arrangement={[
                    ...[lidOffsetMm, feetOffsetMm, restOffsetMm],
                    ...hiddenParts,
                    piecesApart && splitPieceMeshes.length,
                  ].join()}
                />
              )}

              {supports.result === 'found' && (
                <SupportAreas surface={supports.surface} color={warning} cut={cut?.plane ?? null} />
              )}

              {pickingParts && (
                <PartPicker
                  modelRef={modelRef}
                  inPieces={showSplitPieces}
                  highlight={highlight}
                  cut={cut?.plane ?? null}
                  plateSlideMm={slideOutMm}
                  viewCube={showViewCube}
                  onPoint={movePartTag}
                  onUnpickable={showPickHint}
                  onPlace={placePartToolbar}
                />
              )}

              {showViewCube && <ViewCube onView={turnToCubeView} />}

              {/* Orbit controls - Z-up with polar limits, pan disabled on mobile */}
              <OrbitControls
                ref={controlsRef}
                makeDefault
                target={orbitTarget}
                enableDamping
                dampingFactor={0.12}
                rotateSpeed={isTouchDevice ? 1.0 : 0.8}
                zoomSpeed={isTouchDevice ? 1.2 : 1.0}
                minDistance={20}
                maxDistance={Math.max(800, 3 * framedDistance)}
                {...ORBIT_LIMITS}
                enablePan={isDesktop}
                {...turnEvents}
              />
            </Canvas>

            {barsShown && (
              <DesignerViewBar
                view={view}
                cutPanelShown={cutPanelShown}
                onCutPress={pressCutButton}
                isPreview={isPreview}
                snow={snow}
                hasLid={showLidSlider}
                hingeStopDeg={hingeStopDeg}
                hasTray={hasTray}
                hasLooseFeet={showFeetSlider}
                hasLooseRest={showRestSlider}
                isSplit={needsSplit}
                offersSizes={!isPreview && isBinKind && !showSplitPieces}
                {...(canCheckSupports
                  ? { supports: { color: warning, result: supports.result, hasLooseParts } }
                  : {})}
                {...(!isPreview && isBinKind && !inWorkspace
                  ? { features: { onEndTool: endTool }, listHandle: listRef }
                  : {})}
              />
            )}
            {barsShown && (
              <PreviewBottom
                taken={bottomTaken}
                status={
                  <>
                    {showOverlay && <GeneratingIndicator docked />}
                    {isBinKind && !bottomTaken && <PrintEstimateLine />}
                  </>
                }
                notice={
                  !isPreview &&
                  !partSelected &&
                  !toolInUse &&
                  !cutPanelShown && (
                    <TouchHint
                      docked
                      viewChanged={!view.isStartingView}
                      next={pickingParts && parts.length > 0 && <PartHint />}
                    />
                  )
                }
                tools={
                  !isPreview &&
                  !(onePanel && cutPanelShown) && (
                    <DesignerToolBar hasParts={pickingParts && parts.length > 0} />
                  )
                }
                corner={showViewCube && <FitViewButton onFit={fitView} showKey={!isTouchDevice} />}
              />
            )}
          </WebGLErrorBoundary>

          {/* Nostalgic loading indicator (bottom center) */}
          {!barsShown && showOverlay && <GeneratingIndicator />}

          {!barsShown && (
            <div className={cutPanelShown ? panelPlace.sliders : 'contents'}>
              {/* Lid explode slider — only when the worker builds a lid. A flush
              sliding lid needs no stacking lip, and a blocked lid is never built. */}
              {/* A hinged lid swings, so its slider carries DEGREES and stops where
              the lid does. Same control, different units — see the slider's own
              note on why this is a prop and not a second component. */}
              {showLidSlider && (
                <LidExplodeSlider
                  value={lidOffsetMm}
                  onChange={separateLid}
                  {...(hingeStopDeg !== null
                    ? {
                        max: hingeStopDeg,
                        unit: t('binDesigner.preview.degreeUnit'),
                        labels: {
                          open: t('binDesigner.preview.lidOpen'),
                          closed: t('binDesigner.preview.lidClosed'),
                          aria: t('binDesigner.preview.lidHingeSlider'),
                        },
                      }
                    : {})}
                />
              )}

              {showFeetSlider && (
                <FeetDetachSlider
                  value={feetOffsetMm}
                  onChange={separateFeet}
                  showsBesideLid={showLidSlider}
                />
              )}

              {/* Slides the handle rest further from the block along the exit axis.
              Not inverted: the rest travels sideways, so neither end of the
              track is the way the part moves, and "up = further apart" is the
              reading the lid's slider already established. */}
              {showRestSlider && (
                <LidExplodeSlider
                  value={restOffsetMm}
                  onChange={separateRest}
                  slot={restSliderSlot}
                  labels={{
                    open: t('binDesigner.preview.knifeRestApart'),
                    closed: t('binDesigner.preview.knifeRestMated'),
                    aria: t('binDesigner.preview.knifeRestSlider'),
                  }}
                />
              )}
            </div>
          )}

          {cutPanelShown && (
            <div className={panelPlace.panel}>
              <CutPanel
                cut={cut}
                onChange={placeCut}
                onTurnOff={turnCutOff}
                onDone={closeCutPanel}
                ownsKey={ownsKey}
                compact={isMobile}
                {...(isTouchDevice ? {} : { shortcut: SHORTCUTS.TOGGLE_CUT.toUpperCase() })}
              />
            </div>
          )}

          {showViewCube && !barsShown && (
            <FitViewButton
              onFit={fitView}
              showKey={!isTouchDevice}
              className="absolute bottom-2 right-2 z-10"
            />
          )}

          {/* Control buttons */}
          {!hideChrome && !barsShown && (
            <PreviewControls
              wireframe={wireframe}
              xray={xray}
              projection={projection}
              previewColor={previewColor}
              activePreset={activePreset}
              onWireframeToggle={toggleWireframe}
              onXrayToggle={toggleXray}
              cutOn={cutView.on}
              cutPanelOpen={cutView.panelOpen}
              onCutPress={pressCut}
              onProjectionToggle={toggleProjection}
              onColorChange={savePreviewColor}
              onCameraPreset={setCameraPreset}
              onResetView={resetView}
              needsSplit={needsSplit}
              splitViewMode={splitViewMode}
              onSplitViewModeChange={changeSplitView}
              hideColorPicker={isPreview}
              backgroundOnly={showColors}
              snow={snow}
              {...(isPreview
                ? {}
                : {
                    measureActive,
                    onMeasureToggle: toggleMeasure,
                    showSizesToggle: isBinKind && !showSplitPieces,
                  })}
            />
          )}

          {/* Eyedropper toolbar button — only when multi-color is on. The
              button is paired with one in the Colors panel header; both
              enter eyedropper mode. */}
          {!hideChrome && !barsShown && !isPreview && showColors && (
            <IconButton
              type="button"
              data-at-bottom=""
              touchTarget={false}
              onClick={() => setColorTool(colorTool === 'eyedropper' ? null : 'eyedropper')}
              className={`absolute bottom-3 left-3 z-20 inline-flex h-9 w-9 items-center justify-center rounded-full border shadow-md backdrop-blur transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                colorTool === 'eyedropper'
                  ? 'border-accent bg-accent text-on-accent'
                  : 'border-stroke-subtle/60 bg-surface-elevated/90 text-content-secondary hover:text-content'
              }`}
              aria-label={t('binDesigner.colors.eyedropper.enter')}
              aria-pressed={colorTool === 'eyedropper'}
              title={t('binDesigner.colors.eyedropper.enter')}
            >
              <PipetteIcon size="sm" />
            </IconButton>
          )}

          {/* Banner + click-anchored picker — rendered above canvas. The
              overlay reads `pickerOverlay` from the store, so any tool exit
              clears it without prop drilling. */}
          {!isPreview && showColors && (
            <ColorToolOverlay onClosePicker={handleClosePicker} banner={!barsShown} />
          )}

          {/* Measuring tool chrome. Renders its own null when inactive, and is
              not gated on `showColors` because the two tools are exclusive. */}
          {!isPreview && !barsShown && <MeasureOverlay />}

          {pickingParts && (
            <>
              <PartNameTag handle={tagRef} inPieces={showSplitPieces} />
              {isSlanted && (
                <PickHint
                  handle={pickHintRef}
                  text={t('binDesigner.part.slantedHint')}
                  {...(inWorkspace
                    ? {}
                    : {
                        list: {
                          label: t('binDesigner.cutoutEditor.binFeatures'),
                          onOpen: () => listRef.current?.open(),
                        },
                      })}
                />
              )}
              {/* On a phone the two would leave little of the model to see. */}
              <PartToolbar
                handle={partToolbarRef}
                away={onePanel && cutPanelShown}
                viewCube={showViewCube}
              />
            </>
          )}

          {/* Touch gesture hint (mobile/tablet first visit) */}
          {!isPreview && !barsShown && !partSelected && <TouchHint />}
        </PanelErrorBoundary>
      )}
    </div>
  );
}
