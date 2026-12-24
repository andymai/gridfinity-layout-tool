/**
 * Three.js 3D preview canvas for the standalone baseplate page.
 *
 * Renders the generated baseplate mesh with lighting, gradient background,
 * footprint grid, axis labels, dimension annotations, and orbit controls.
 *
 * Pockets are always centered at origin (aligned with the FootprintGrid).
 * The slab extends asymmetrically when padding differs per side.
 */

import { useRef, useCallback, useEffect, useMemo, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
// Side-effect: must run before any <Text> mounts under this Canvas.
import '@/shared/webgl/configureTroikaText';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { PerspectiveCamera } from 'three';
import type { Group } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { FootprintGrid } from '@/shared/components/preview/FootprintGrid';
import { BinAxisLabels } from '@/shared/components/preview/BinAxisLabels';
import { GradientBackground } from '@/shared/components/preview/GradientBackground';
import type { DrawerOutline } from '@/core/types';
import { useLayoutStore } from '@/core/store/layout';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { SplitViewMode } from '../../store/baseplatePageStore';
import type { BaseplatePiece } from '../../types/tiling';
import { SplitBaseplateMeshes } from './SplitBaseplateMeshes';
import { StackedBaseplateMeshes } from './StackedBaseplateMeshes';
import { StackSeparationSlider } from './StackSeparationSlider';
import { ConnectorKeyMeshes } from './ConnectorKeyMeshes';
import { GhostPaddingOutline } from './GhostPaddingOutline';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { SHORTCUTS } from '@/core/constants';
import { useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { trackSplitView, trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { sceneHighlight } from '@/shared/utils/sceneHighlight';
import {
  CAMERA_FOV,
  calculateIdealDistance,
  calculateMaxOrbitDistance,
  calculateStackIdealDistance,
  distanceToShowPlate,
} from './cameraUtils';
import { BaseplateMesh } from './BaseplateMesh';
import { MarginMeshes } from './MarginMeshes';
import { SceneLighting } from '@/shared/components/preview/SceneLighting';
import type { CameraDirection } from '@/shared/utils/cameraPresets';
import { ORBIT_LIMITS } from '@/shared/utils/cameraPresets';
import { CameraController } from './CameraController';
import { CameraRig } from '@/shared/components/preview/CameraRig';
import { CutPanel } from '@/shared/components/preview/cutView/CutPanel';
import { cutPanelPlace, PREVIEW_SIDE } from '@/shared/components/preview/cutView/cutPanelPlace';
import type { CutBox } from '@/shared/components/preview/cutView/cutPlacement';
import { CutView } from '@/shared/components/preview/cutView/CutView';
import { useCut } from '@/shared/components/preview/cutView/useCut';
import { FitViewButton, useRoomForViewCube, ViewCube } from '@/shared/components/preview/ViewCube';
import { createMeasureStore } from '@/shared/components/preview/measure/measureStore';
import { useEndPlateMeasure } from '../../hooks/useEndPlateMeasure';
import { SpaceMouseController } from '@/shared/spacemouse/components/SpaceMouseController';
import { DimensionLabels } from './DimensionLabels';
import { PlateMeasureOverlay, PlateMeasureTool } from './PlateMeasure';
import type { WholeFrame } from './useBaseplatePresetTransition';
import { useBaseplatePresetTransition } from './useBaseplatePresetTransition';
import type { ShownPlate } from './useBaseplateViewState';
import { useBaseplateViewState } from './useBaseplateViewState';
import { BaseplatePreviewControls } from './BaseplatePreviewControls';
import { BaseplatePreviewError } from './BaseplatePreviewError';
import { isFirstPlateBuild } from './isFirstPlateBuild';
import { MissingDetailNotice } from './MissingDetailNotice';
import { overlayStatusText } from './overlayStatusText';
import { useGenerationElapsed } from './useGenerationElapsed';
import { useBaseplateKeyboard } from '../../hooks/useBaseplateKeyboard';
import { useShownPlateParams } from '../../hooks/useShownPlateParams';
import type { StackField } from '../../utils/plateCut';
import { plateCut, stackCut, topCutHeight } from '../../utils/plateCut';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import {
  detectWebGL,
  WebGLFallback,
  WebGLErrorBoundary,
  WebGLContextLossGuard,
} from '@/shared/webgl';
import { setPreviewCanvas, setPreviewContext, clearPreviewCanvas } from '../../utils/thumbnail';
import { PreviewBackgroundScope } from '@/shared/components/preview/usePreviewColors';
import { useShownBackdrop } from '@/shared/components/preview/usePreviewBackgroundSwatch';

/**
 * Publishes the live renderer/scene/camera to the thumbnail-capture util.
 *
 * `Canvas.onCreated` fires against R3F's transient default camera, which
 * `CameraRig` immediately replaces via `makeDefault`, so we resync through
 * `useThree().camera`. Only the perspective camera is published: the capture
 * math reads `camera.fov`, which is `undefined` on the orthographic camera and
 * would yield NaN-positioned (blank) frames. Drei's `<PerspectiveCamera>` stays
 * mounted across projection toggles, so the last-published reference stays valid
 * while the user is in ortho mode.
 */
function BaseplatePreviewContextSync() {
  const { gl, scene, camera, invalidate } = useThree();
  useEffect(() => {
    if (camera instanceof PerspectiveCamera) {
      setPreviewContext(gl, scene, camera, invalidate);
    }
  }, [gl, scene, camera, invalidate]);
  return null;
}

const NO_PIECES: readonly BaseplatePiece[] = [];

/** On a phone on its side, the Cut view panel reaches down to the measuring bar. */
const TWO_PANELS_MIN_HEIGHT_PX = 480;

interface BaseplatePreviewProps {
  width: number;
  depth: number;
  gridUnitMm: number;
  gridUnitMmY: number;
  paddingLeft: number;
  paddingRight: number;
  paddingFront: number;
  paddingBack: number;
  /** Resolved plate-local perimeter, when the plate has one. Only the dimension
   * annotations read it — the meshes carry their own geometry. */
  outline?: DrawerOutline;
}

export function BaseplatePreview(props: BaseplatePreviewProps) {
  return (
    <PreviewBackgroundScope value>
      <BaseplatePreviewView {...props} />
    </PreviewBackgroundScope>
  );
}

function BaseplatePreviewView({
  width,
  depth,
  gridUnitMm,
  gridUnitMmY,
  paddingLeft,
  paddingRight,
  paddingFront,
  paddingBack,
  outline,
}: BaseplatePreviewProps) {
  const t = useTranslation();
  const controlsRef = useRef<OrbitControlsType>(null);
  const invalidateRef = useRef<(() => void) | null>(null);
  const { isDesktop, isMobile, isTouchDevice, viewportHeight } = useResponsive();
  const filamentColor = useSettingsStore((s) => s.settings.baseplateFilamentColor);
  const webgl = detectWebGL();

  // Release the thumbnail-capture references when the preview unmounts.
  useEffect(() => () => clearPreviewCanvas(), []);

  const {
    wasmStatus,
    hasMesh,
    hasSplitMeshes,
    isSplit,
    pieces,
    splitViewMode,
    generationStatus,
    splitProgress,
    dedupStats,
  } = useBaseplatePageStore(
    useShallow((s) => ({
      wasmStatus: s.wasmStatus,
      hasMesh: s.generation.mesh !== null && s.generation.mesh.vertices !== null,
      hasSplitMeshes: s.pieceMeshes.length > 0,
      isSplit: s.tiling?.isSplit ?? false,
      pieces: s.tiling?.pieces ?? NO_PIECES,
      splitViewMode: s.splitViewMode,
      generationStatus: s.generation.status,
      splitProgress: s.splitProgress,
      dedupStats: s.dedupStats,
    }))
  );

  const setSplitViewMode = useBaseplatePageStore((s) => s.setSplitViewMode);
  const setSelectedPieceLabel = useBaseplatePageStore((s) => s.setSelectedPieceLabel);
  const [measure] = useState(createMeasureStore);
  const measuring = useStore(measure.state, (s) => s.active);
  const handlePointerMissed = useCallback(() => {
    if (!measure.actions.now().active) setSelectedPieceLabel(null);
  }, [measure, setSelectedPieceLabel]);

  const changeViewMode = useCallback(
    (mode: SplitViewMode) => {
      trackSplitView('baseplate', splitViewMode, mode);
      setSplitViewMode(mode);
    },
    [splitViewMode, setSplitViewMode]
  );

  const handleOrbitEnd = useCallback(() => {
    invalidateRef.current?.();
  }, []);

  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const handleColorChange = useCallback(
    (color: string) => {
      updateSetting('baseplateFilamentColor', color);
    },
    [updateSetting]
  );

  const totalH = GRIDFINITY_SPEC.BASEPLATE_HEIGHT;

  // Stack-print preview: replaces the assembled plate with flipped towers.
  const stackPrint = useLayoutStore((s) => s.layout.baseplateParams?.stackPrint);
  const stackEnabled = stackPrint?.enabled === true;
  const [separationMm, setSeparationMm] = useState(0);
  const separateStack = useCallback((mm: number) => {
    trackViewToolUsed('baseplate', 'parts_apart');
    setSeparationMm(mm);
  }, []);
  const [stackBounds, setStackBounds] = useState<StackField | null>(null);
  useEffect(() => {
    // oxlint-disable-next-line react-hooks/set-state-in-effect -- syncing opacity gate to stackEnabled toggle; stale bounds cause a dark-flash on re-entry
    if (!stackEnabled) setStackBounds(null);
  }, [stackEnabled]);
  const stackField = stackEnabled && stackBounds?.heightMm ? stackBounds : null;
  const targetZ = (stackField?.heightMm ?? totalH) / 2;

  const baseMaxOrbitDistance = useMemo(
    () =>
      calculateMaxOrbitDistance(
        calculateIdealDistance(
          width,
          depth,
          gridUnitMm,
          paddingLeft,
          paddingRight,
          paddingFront,
          paddingBack,
          CAMERA_FOV
        )
      ),
    [width, depth, gridUnitMm, paddingLeft, paddingRight, paddingFront, paddingBack]
  );
  const wholeFrame = useCallback<WholeFrame>(
    (aspect, eye) => {
      const center: CameraDirection = [0, 0, targetZ];
      if (stackField) {
        const { widthMm, depthMm, heightMm } = stackField;
        const distance = calculateStackIdealDistance(
          widthMm,
          depthMm,
          heightMm,
          CAMERA_FOV,
          aspect
        );
        return { center, distance };
      }
      const fromAbove = calculateIdealDistance(
        width,
        depth,
        gridUnitMm,
        paddingLeft,
        paddingRight,
        paddingFront,
        paddingBack,
        CAMERA_FOV,
        aspect,
        gridUnitMmY
      );
      if (!eye) return { center, distance: fromAbove };
      const widthMm = width * gridUnitMm + paddingLeft + paddingRight;
      const depthMm = depth * gridUnitMmY + paddingFront + paddingBack;
      const turned = distanceToShowPlate(widthMm, depthMm, eye, CAMERA_FOV, aspect);
      return { center, distance: Math.max(fromAbove, turned) };
    },
    [
      stackField,
      targetZ,
      width,
      depth,
      gridUnitMm,
      gridUnitMmY,
      paddingLeft,
      paddingRight,
      paddingFront,
      paddingBack,
    ]
  );
  const plateSize = (
    stackField
      ? ['stack', stackField.widthMm, stackField.depthMm]
      : [
          ...[width, depth, gridUnitMm, gridUnitMmY],
          ...[paddingLeft, paddingRight, paddingFront, paddingBack],
        ]
  ).join(' ');
  const moves = useBaseplatePresetTransition(controlsRef, invalidateRef, wholeFrame);

  const plateParams = useShownPlateParams();
  const apart = isSplit && splitViewMode === 'exploded' ? pieces : NO_PIECES;
  const cutBounds = useMemo(
    () => (stackField ? stackCut(stackField) : plateCut(plateParams, apart)),
    [apart, plateParams, stackField]
  );
  const shownRef = useRef<ShownPlate | null>(null);
  const {
    activePreset,
    projection,
    orbitTarget,
    wireframe,
    xray,
    cutView,
    reframe,
    toggleCut,
    pressCut,
    placeCut,
    moveCut,
    turnCutOff,
    closeCutPanel,
    setCameraPreset,
    turnToCubeView,
    fitView,
    resetView,
    toggleProjection,
    toggleWireframe,
    toggleXray,
    handleOrbitStart,
  } = useBaseplateViewState({
    controlsRef,
    ...moves,
    plateCut: cutBounds,
    cellMm: Math.max(gridUnitMm, gridUnitMmY),
    centerZ: targetZ,
    shownRef,
  });
  const maxPrintHeightMm = useSettingsStore((s) => s.settings.printSettings.maxPrintHeightMm);
  useEndPlateMeasure(
    measure.actions,
    plateParams,
    [splitViewMode, stackEnabled, separationMm, maxPrintHeightMm].join()
  );
  const onePanel = isMobile || viewportHeight < TWO_PANELS_MIN_HEIGHT_PX;
  const [previewRef, showViewCube] = useRoomForViewCube(isMobile);
  const measureInPlaceOfCut = onePanel && measuring && cutView.on && cutView.panelOpen;
  const pressCutKey = useCallback(() => {
    if (onePanel && !cutView.on) measure.actions.setActive(false);
    toggleCut();
  }, [cutView.on, measure, onePanel, toggleCut]);
  useBaseplateKeyboard({
    onCameraPreset: setCameraPreset,
    onResetView: resetView,
    onFitView: fitView,
    onToggleWireframe: toggleWireframe,
    onToggleXray: toggleXray,
    onToggleCut: pressCutKey,
    onToggleProjection: toggleProjection,
  });
  const toggleMeasure = useCallback(() => {
    trackViewToolUsed('baseplate', 'measure');
    const { now, setActive } = measure.actions;
    setActive(!now().active);
    if (onePanel) closeCutPanel();
  }, [closeCutPanel, measure, onePanel]);
  const pressCutButton = useCallback(() => {
    if (onePanel) measure.actions.setActive(false);
    if (!measureInPlaceOfCut) pressCut();
  }, [measure, measureInPlaceOfCut, onePanel, pressCut]);
  const modelRef = useRef<Group>(null);
  const { cut, setModelBox } = useCut(
    cutView.on ? cutView.placement : null,
    cutBounds.body,
    cutBounds.start
  );
  const showModelBox = useCallback(
    (box: CutBox) => {
      shownRef.current = { plate: cutBounds, box };
      setModelBox(box);
    },
    [cutBounds, setModelBox]
  );
  const highlight = sceneHighlight(filamentColor, useShownBackdrop());

  const maxOrbitDistance =
    stackEnabled && stackBounds
      ? Math.max(
          baseMaxOrbitDistance,
          calculateMaxOrbitDistance(
            calculateStackIdealDistance(
              stackBounds.widthMm,
              stackBounds.depthMm,
              stackBounds.heightMm,
              CAMERA_FOV
            )
          )
        )
      : baseMaxOrbitDistance;

  // The footprint grid renders in every mode (including stacking) so the scene
  // always reads as "parts on a build plate". In stack mode it's sized to the
  // tower field so the grid reaches under every tower, not just one plate.
  // Divide each axis by its own pitch so FootprintGrid multiplies it back to the
  // true field mm — the depth axis must use gridUnitMmY on a non-square grid.
  const gridWidthUnits = stackEnabled && stackBounds ? stackBounds.widthMm / gridUnitMm : width;
  const gridDepthUnits = stackEnabled && stackBounds ? stackBounds.depthMm / gridUnitMmY : depth;

  // In stack mode the canvas renders StackedBaseplateMeshes instead of
  // BaseplateMesh/SplitBaseplateMeshes. Gate visibility on stackBounds so
  // the canvas only becomes opaque once the tower preview has been built and
  // its dimensions reported — otherwise the gradient background shows through
  // while StackedBaseplateMeshes is still constructing or returns null.
  const hasAnyMesh = stackEnabled ? stackBounds !== null : isSplit ? hasSplitMeshes : hasMesh;
  const cutPanelShown = !!cut && cutView.panelOpen && hasAnyMesh && !measureInPlaceOfCut;
  const panelPlace = cutPanelPlace(isMobile, [stackEnabled]);
  const hasError =
    wasmStatus === 'error' || wasmStatus === 'unsupported' || generationStatus === 'error';
  const isWasmLoading = !hasError && wasmStatus !== 'ready';
  const isGenerating = generationStatus === 'generating';
  /**
   * Direct-mesh preview is on screen while BREP is still in flight. The
   * canvas is interactive; the user just doesn't have the high-fidelity
   * geometry yet. Used to soften the loading indicator from a centered
   * blocking spinner into a subtle pill.
   */
  const hasDirectPreview = hasAnyMesh && isGenerating;
  const isFirstBuild = isFirstPlateBuild({
    hasPlateMesh: isSplit ? hasSplitMeshes : hasMesh,
    isGenerating,
    hasError,
  });
  const showScene = hasAnyMesh || isFirstBuild;
  const showInitSkeleton = isWasmLoading && !showScene;

  // Elapsed time tracking for generation
  const elapsedSec = useGenerationElapsed(isGenerating);

  return (
    <div
      ref={previewRef}
      className="relative h-full w-full touch-manipulation"
      role="group"
      aria-label={t('baseplate.title')}
    >
      {/* Initial load skeleton -- matches bin designer PreviewSkeleton. */}
      {showInitSkeleton && (
        <div
          className="absolute inset-0 z-10 flex items-center justify-center bg-surface"
          role="status"
          aria-live="polite"
        >
          <div className="text-center">
            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-xl bg-surface-elevated animate-pulse motion-reduce:animate-none">
              <svg
                className="h-8 w-8 text-content-tertiary"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M21 7.5l-9-5.25L3 7.5m18 0l-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9"
                />
              </svg>
            </div>
            <p className="text-sm font-medium text-content-tertiary">
              {t('baseplate.loadingEngine')}
            </p>
          </div>
        </div>
      )}

      {!webgl.available && webgl.reason ? (
        <WebGLFallback />
      ) : (
        <div
          className={`h-full w-full transition-opacity duration-500 ${showScene ? 'opacity-100' : 'opacity-0'}`}
        >
          <PanelErrorBoundary panelName="3D Preview">
            <WebGLErrorBoundary>
              <Canvas
                frameloop="demand"
                // preserveDrawingBuffer keeps the framebuffer readable after
                // compositing so the library thumbnail can be captured from it.
                // The cut view fills its faces through the stencil buffer.
                gl={{ antialias: true, preserveDrawingBuffer: true, stencil: true }}
                onCreated={({ gl }) => setPreviewCanvas(gl.domElement)}
                onPointerMissed={handlePointerMissed}
              >
                <BaseplatePreviewContextSync />
                <WebGLContextLossGuard />
                <SpaceMouseController />
                <CameraRig
                  projection={projection}
                  initialPosition={[100, -100, 80]}
                  target={orbitTarget}
                  far={20_000}
                />

                <GradientBackground />
                <SceneLighting />

                <CameraController
                  controlsRef={controlsRef}
                  invalidateRef={invalidateRef}
                  whole={wholeFrame}
                  plateSize={plateSize}
                  copies={(stackField?.towers ?? []).map((tower) => tower.copies).join()}
                  strideMm={stackField?.towers[0]?.strideMm ?? 0}
                  topCutMm={cutView.on ? topCutHeight(cutView.placement, cutBounds) : null}
                  reframe={reframe}
                />

                <CutView
                  modelRef={modelRef}
                  cut={cut}
                  highlight={highlight}
                  onModelBox={showModelBox}
                  // A finger on the model turns it; the panel's slider moves the cut there.
                  {...(isTouchDevice ? {} : { onMove: moveCut })}
                >
                  {stackPrint && stackEnabled ? (
                    <StackedBaseplateMeshes
                      stack={stackPrint}
                      color={filamentColor}
                      separationMm={separationMm}
                      onBounds={setStackBounds}
                      xray={xray}
                      wireframe={wireframe}
                    />
                  ) : isSplit ? (
                    <>
                      <SplitBaseplateMeshes
                        totalWidthUnits={width}
                        totalDepthUnits={depth}
                        gridUnitMm={gridUnitMm}
                        gridUnitMmY={gridUnitMmY}
                        isPreview={hasDirectPreview}
                        xray={xray}
                        wireframe={wireframe}
                        pickable={!measuring}
                      />
                      <ConnectorKeyMeshes wireframe={wireframe} />
                    </>
                  ) : (
                    <BaseplateMesh
                      color={filamentColor}
                      isPreview={hasDirectPreview}
                      xray={xray}
                      wireframe={wireframe}
                    />
                  )}

                  {/* Detached margin rails render in every mode. In stack mode they
                    ring the tower field (gated on stackBounds so a rail can't
                    flash at a stale assembled position while the towers are
                    still being built). */}
                  {(!stackEnabled || stackBounds !== null) && (
                    <MarginMeshes
                      color={filamentColor}
                      xray={xray}
                      wireframe={wireframe}
                      stackField={stackField}
                    />
                  )}
                </CutView>

                {/* Footprint grid renders in every mode so the scene always reads
                    as parts on a build plate (in stack mode it spans the towers). */}
                <FootprintGrid
                  width={gridWidthUnits}
                  depth={gridDepthUnits}
                  gridUnitMm={gridUnitMm}
                  gridUnitMmY={gridUnitMmY}
                />

                {/* The ghost traces the assembled plate, which exploded pieces and
                    stacked towers do not match. With no mesh yet, nothing disagrees. */}
                {(isFirstBuild || (!stackEnabled && splitViewMode !== 'exploded')) && (
                  <GhostPaddingOutline
                    width={width}
                    depth={depth}
                    gridUnitMm={gridUnitMm}
                    gridUnitMmY={gridUnitMmY}
                    paddingLeft={paddingLeft}
                    paddingRight={paddingRight}
                    paddingFront={paddingFront}
                    paddingBack={paddingBack}
                    outline={outline}
                    isGenerating={isGenerating}
                    isFirstBuild={isFirstBuild}
                  />
                )}

                {/* Dimensions don't apply to the stacked tower layout. */}
                {!stackEnabled && (
                  <>
                    {/* Hide measurement labels in exploded mode -- pieces scatter beyond these positions */}
                    {splitViewMode !== 'exploded' && (
                      <>
                        <BinAxisLabels
                          width={width}
                          depth={depth}
                          gridUnitMm={gridUnitMm}
                          gridUnitMmY={gridUnitMmY}
                        />
                        <DimensionLabels
                          width={width}
                          depth={depth}
                          gridUnitMm={gridUnitMm}
                          gridUnitMmY={gridUnitMmY}
                          outline={outline}
                          paddingLeft={paddingLeft}
                          paddingRight={paddingRight}
                          paddingFront={paddingFront}
                          paddingBack={paddingBack}
                        />
                      </>
                    )}
                  </>
                )}

                {hasAnyMesh && (
                  <PlateMeasureTool
                    store={measure}
                    modelRef={modelRef}
                    highlight={highlight}
                    cut={cut?.plane ?? null}
                    viewCube={showViewCube}
                  />
                )}

                {showViewCube && <ViewCube onView={turnToCubeView} />}

                <OrbitControls
                  ref={controlsRef}
                  makeDefault
                  target={orbitTarget}
                  enableDamping
                  dampingFactor={0.12}
                  rotateSpeed={0.8}
                  minDistance={20}
                  maxDistance={maxOrbitDistance}
                  {...ORBIT_LIMITS}
                  enablePan={isDesktop}
                  onStart={handleOrbitStart}
                  onEnd={handleOrbitEnd}
                />
              </Canvas>
            </WebGLErrorBoundary>
          </PanelErrorBoundary>

          <div className={PREVIEW_SIDE}>
            {stackEnabled && hasAnyMesh && (
              <div className={cutPanelShown ? panelPlace.sliders : 'contents'}>
                <StackSeparationSlider value={separationMm} onChange={separateStack} />
              </div>
            )}

            {cutPanelShown && (
              <div className={panelPlace.panel}>
                <CutPanel
                  cut={cut}
                  onChange={placeCut}
                  onTurnOff={turnCutOff}
                  onDone={closeCutPanel}
                  compact={isMobile}
                  {...(isTouchDevice ? {} : { shortcut: SHORTCUTS.TOGGLE_CUT.toUpperCase() })}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Camera controls + view toggle overlay */}
      {/* Assembled/Exploded is for split pieces; stack mode shows towers with
          their own separation slider instead, so hide that toggle there. */}
      <BaseplatePreviewControls
        activePreset={activePreset}
        isSplit={isSplit && !stackEnabled}
        splitViewMode={splitViewMode}
        filamentColor={filamentColor}
        projection={projection}
        wireframe={wireframe}
        xray={xray}
        cutOn={cutView.on}
        cutPanelOpen={cutView.panelOpen}
        onCameraPreset={setCameraPreset}
        onResetView={resetView}
        onViewModeChange={changeViewMode}
        onColorChange={handleColorChange}
        onToggleProjection={toggleProjection}
        onToggleWireframe={toggleWireframe}
        onToggleXray={toggleXray}
        measuring={measuring}
        onCutPress={pressCutButton}
        onToggleMeasure={toggleMeasure}
      />

      {hasError && <BaseplatePreviewError wasmStatus={wasmStatus} />}

      {/* Bottom-center status chip. Pairs with the desaturated mesh tint so the
          two preview signals reinforce each other (geometry says "draft," chip
          spells out why). Suppressed when the canvas is blank — the initial
          skeleton already conveys "loading." */}
      {/* The bar is in the middle, or left of the view cube where there is no room beside it. */}
      <div className="@container pointer-events-none absolute inset-x-2 bottom-4 z-20 grid grid-cols-[minmax(0,1fr)_auto_minmax(min-content,1fr)] gap-x-2">
        <div className="col-start-2 flex flex-col items-center gap-2">
          <MissingDetailNotice />
          <PlateMeasureOverlay store={measure} />
          {isGenerating && !showInitSkeleton && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-auto flex items-center gap-2.5 rounded-lg border border-stroke-subtle bg-surface-elevated/95 px-3 py-2 font-mono text-xs shadow-lg backdrop-blur-sm"
            >
              <svg
                className="h-4 w-4 shrink-0 text-accent animate-spin"
                viewBox="0 0 24 24"
                fill="none"
              >
                <circle
                  className="opacity-20"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="3"
                />
                <path
                  className="opacity-80"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                />
              </svg>
              <span className="text-content-secondary">
                {overlayStatusText(isWasmLoading, splitProgress, dedupStats, hasDirectPreview, t)}
                {elapsedSec !== null && elapsedSec >= 3 && (
                  <span className="ml-1.5 text-content-tertiary">
                    {t('baseplate.elapsed', { seconds: elapsedSec })}
                  </span>
                )}
              </span>
            </div>
          )}
        </div>
        {showViewCube && showScene && (
          <FitViewButton
            onFit={fitView}
            showKey={!isTouchDevice}
            className="col-start-3 -mb-2 self-end justify-self-end"
          />
        )}
      </div>
    </div>
  );
}
