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
import { useShallow } from 'zustand/react/shallow';
import { PerspectiveCamera } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { FootprintGrid } from '@/shared/components/preview/FootprintGrid';
import { BinAxisLabels } from '@/shared/components/preview/BinAxisLabels';
import { GradientBackground } from '@/shared/components/preview/GradientBackground';
import type { DrawerOutline } from '@/core/types';
import { useLayoutStore } from '@/core/store/layout';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { SplitViewMode } from '../../store/baseplatePageStore';
import { SplitBaseplateMeshes } from './SplitBaseplateMeshes';
import { StackedBaseplateMeshes } from './StackedBaseplateMeshes';
import { StackSeparationSlider } from './StackSeparationSlider';
import { ConnectorKeyMeshes } from './ConnectorKeyMeshes';
import { GhostPaddingOutline } from './GhostPaddingOutline';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { trackSplitView, trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import type { CameraPreset } from '@/shared/utils/cameraPresets';
import { calculateIdealDistance, calculateMaxOrbitDistance } from './cameraUtils';
import { BaseplateMesh } from './BaseplateMesh';
import { MarginMeshes } from './MarginMeshes';
import { SceneLighting } from '@/shared/components/preview/SceneLighting';
import { CameraController } from './CameraController';
import { CameraRig, type Projection } from '@/shared/components/preview/CameraRig';
import { SpaceMouseController } from '@/shared/spacemouse/components/SpaceMouseController';
import { DimensionLabels } from './DimensionLabels';
import { useBaseplatePresetTransition } from './useBaseplatePresetTransition';
import { BaseplatePreviewControls } from './BaseplatePreviewControls';
import { BaseplatePreviewError } from './BaseplatePreviewError';
import { overlayStatusText } from './overlayStatusText';
import { useGenerationElapsed } from './useGenerationElapsed';
import { useBaseplateKeyboard } from '../../hooks/useBaseplateKeyboard';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import {
  detectWebGL,
  WebGLFallback,
  WebGLErrorBoundary,
  WebGLContextLossGuard,
} from '@/shared/webgl';
import { setPreviewCanvas, setPreviewContext, clearPreviewCanvas } from '../../utils/thumbnail';
import { PreviewBackgroundScope } from '@/shared/components/preview/usePreviewColors';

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
  const { isDesktop } = useResponsive();
  const filamentColor = useSettingsStore((s) => s.settings.baseplateFilamentColor);
  const webgl = detectWebGL();

  // Release the thumbnail-capture references when the preview unmounts.
  useEffect(() => () => clearPreviewCanvas(), []);

  const {
    wasmStatus,
    hasMesh,
    hasSplitMeshes,
    isSplit,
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
      splitViewMode: s.splitViewMode,
      generationStatus: s.generation.status,
      splitProgress: s.splitProgress,
      dedupStats: s.dedupStats,
    }))
  );

  const setSplitViewMode = useBaseplatePageStore((s) => s.setSplitViewMode);
  const setSelectedPieceLabel = useBaseplatePageStore((s) => s.setSelectedPieceLabel);
  const handlePointerMissed = useCallback(() => {
    setSelectedPieceLabel(null);
  }, [setSelectedPieceLabel]);

  const [activePreset, setActivePreset] = useState<CameraPreset | null>(null);
  // Projection + xray state (ephemeral, per-viewport)
  const [projection, setProjection] = useState<Projection>('perspective');
  const [xray, setXray] = useState(false);

  const toggleProjection = useCallback(() => {
    trackViewToolUsed('baseplate', 'projection');
    setProjection((p) => (p === 'perspective' ? 'orthographic' : 'perspective'));
  }, []);
  const toggleXray = useCallback(() => {
    trackViewToolUsed('baseplate', 'xray');
    setXray((x) => !x);
  }, []);

  useBaseplateKeyboard({
    onToggleXray: toggleXray,
    onToggleProjection: toggleProjection,
  });

  const setCameraPreset = useBaseplatePresetTransition(
    controlsRef,
    invalidateRef,
    width,
    depth,
    gridUnitMm,
    gridUnitMmY,
    paddingLeft,
    paddingRight,
    paddingFront,
    paddingBack
  );

  const handleCameraPreset = useCallback(
    (preset: CameraPreset) => {
      trackViewToolUsed('baseplate', 'camera_preset');
      setActivePreset(preset);
      setCameraPreset(preset);
    },
    [setCameraPreset]
  );

  const handleResetView = useCallback(() => {
    trackViewToolUsed('baseplate', 'reset');
    setActivePreset('top');
    setCameraPreset('top');
  }, [setActivePreset, setCameraPreset]);

  const changeViewMode = useCallback(
    (mode: SplitViewMode) => {
      trackSplitView('baseplate', splitViewMode, mode);
      setSplitViewMode(mode);
    },
    [splitViewMode, setSplitViewMode]
  );

  const handleOrbitStart = useCallback(() => {
    setActivePreset(null);
  }, []);

  const handleOrbitEnd = useCallback(() => {
    invalidateRef.current?.();
  }, []);

  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const handleColorChange = useCallback(
    (color: string) => {
      trackViewToolUsed('baseplate', 'color');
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
  const [stackBounds, setStackBounds] = useState<{
    widthMm: number;
    depthMm: number;
    heightMm: number;
  } | null>(null);
  const handleStackBounds = useCallback(
    (b: { widthMm: number; depthMm: number; heightMm: number }) => setStackBounds(b),
    []
  );
  useEffect(() => {
    // oxlint-disable-next-line react-hooks/set-state-in-effect -- syncing opacity gate to stackEnabled toggle; stale bounds cause a dark-flash on re-entry
    if (!stackEnabled) setStackBounds(null);
  }, [stackEnabled]);
  const targetZ = stackEnabled && stackBounds ? stackBounds.heightMm / 2 : totalH / 2;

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
          45
        )
      ),
    [width, depth, gridUnitMm, paddingLeft, paddingRight, paddingFront, paddingBack]
  );
  // A stack is far taller/wider than one plate — let the camera pull back enough
  // to see the whole tower field.
  const maxOrbitDistance =
    stackEnabled && stackBounds
      ? Math.max(baseMaxOrbitDistance, stackBounds.heightMm * 4, stackBounds.widthMm * 3)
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
  /**
   * Big initial-load skeleton appears only when the canvas is genuinely
   * blank — direct-mesh normally lands within ~100ms so this is rare in
   * practice (kept as fallback for the very first render frame and for
   * the unhappy path where direct-mesh fails before BREP completes).
   */
  const showInitSkeleton = isWasmLoading && !hasAnyMesh;

  // Elapsed time tracking for generation
  const elapsedSec = useGenerationElapsed(isGenerating);

  return (
    <div
      className="@container relative h-full w-full touch-manipulation"
      role="img"
      aria-label={t('baseplate.title')}
    >
      {/* Initial load skeleton -- matches bin designer PreviewSkeleton.
          Only shown when the canvas is genuinely blank; direct-mesh preview
          normally hides this within ~100ms. */}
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
          className={`h-full w-full transition-opacity duration-500 ${hasAnyMesh ? 'opacity-100' : 'opacity-0'}`}
        >
          <PanelErrorBoundary panelName="3D Preview">
            <WebGLErrorBoundary>
              <Canvas
                frameloop="demand"
                // preserveDrawingBuffer keeps the framebuffer readable after
                // compositing so the library thumbnail can be captured from it.
                gl={{ antialias: true, preserveDrawingBuffer: true }}
                onCreated={({ gl }) => setPreviewCanvas(gl.domElement)}
                onPointerMissed={handlePointerMissed}
              >
                <BaseplatePreviewContextSync />
                <WebGLContextLossGuard />
                <SpaceMouseController />
                <CameraRig
                  projection={projection}
                  initialPosition={[100, -100, 80]}
                  target={[0, 0, targetZ]}
                  far={20_000}
                />

                <GradientBackground />
                <SceneLighting />

                <CameraController
                  controlsRef={controlsRef}
                  invalidateRef={invalidateRef}
                  width={width}
                  depth={depth}
                  gridUnitMm={gridUnitMm}
                  gridUnitMmY={gridUnitMmY}
                  paddingLeft={paddingLeft}
                  paddingRight={paddingRight}
                  paddingFront={paddingFront}
                  paddingBack={paddingBack}
                  stackEnabled={stackEnabled}
                  stackBounds={stackBounds}
                />

                {stackPrint && stackEnabled ? (
                  <StackedBaseplateMeshes
                    stack={stackPrint}
                    color={filamentColor}
                    separationMm={separationMm}
                    onBounds={handleStackBounds}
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
                    />
                    <ConnectorKeyMeshes />
                  </>
                ) : (
                  <BaseplateMesh color={filamentColor} isPreview={hasDirectPreview} xray={xray} />
                )}

                {/* Detached margin rails render in every mode. In stack mode they
                    ring the tower field (gated on stackBounds so a rail can't
                    flash at a stale assembled position while the towers are
                    still being built). */}
                {(!stackEnabled || stackBounds !== null) && (
                  <MarginMeshes
                    color={filamentColor}
                    xray={xray}
                    stackField={stackEnabled ? stackBounds : null}
                  />
                )}

                {/* Footprint grid renders in every mode so the scene always reads
                    as parts on a build plate (in stack mode it spans the towers). */}
                <FootprintGrid
                  width={gridWidthUnits}
                  depth={gridDepthUnits}
                  gridUnitMm={gridUnitMm}
                  gridUnitMmY={gridUnitMmY}
                />

                {/* Remaining single-plate overlays (ghost, dimensions) don't apply
                    to the stacked tower layout — hide them while stacking. */}
                {!stackEnabled && (
                  <>
                    {/* Ghost outline only in assembled mode -- exploded scatters pieces beyond slab bounds */}
                    {splitViewMode !== 'exploded' && (
                      <GhostPaddingOutline
                        width={width}
                        depth={depth}
                        gridUnitMm={gridUnitMm}
                        gridUnitMmY={gridUnitMmY}
                        paddingLeft={paddingLeft}
                        paddingRight={paddingRight}
                        paddingFront={paddingFront}
                        paddingBack={paddingBack}
                        isGenerating={generationStatus === 'generating'}
                      />
                    )}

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

                <OrbitControls
                  ref={controlsRef}
                  makeDefault
                  target={[0, 0, targetZ]}
                  enableDamping
                  dampingFactor={0.12}
                  rotateSpeed={0.8}
                  minDistance={20}
                  maxDistance={maxOrbitDistance}
                  maxPolarAngle={Math.PI * 0.85}
                  minPolarAngle={Math.PI * 0.05}
                  enablePan={isDesktop}
                  onStart={handleOrbitStart}
                  onEnd={handleOrbitEnd}
                />
              </Canvas>
            </WebGLErrorBoundary>
          </PanelErrorBoundary>

          {stackEnabled && hasAnyMesh && (
            <StackSeparationSlider value={separationMm} onChange={separateStack} />
          )}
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
        xray={xray}
        onCameraPreset={handleCameraPreset}
        onResetView={handleResetView}
        onViewModeChange={changeViewMode}
        onColorChange={handleColorChange}
        onToggleProjection={toggleProjection}
        onToggleXray={toggleXray}
      />

      {hasError && <BaseplatePreviewError wasmStatus={wasmStatus} />}

      {/* Bottom-center status chip. Pairs with the desaturated mesh tint so the
          two preview signals reinforce each other (geometry says "draft," chip
          spells out why). Suppressed when the canvas is blank — the initial
          skeleton already conveys "loading." */}
      {isGenerating && !showInitSkeleton && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center"
          role="status"
          aria-live="polite"
        >
          <div className="pointer-events-auto flex items-center gap-2.5 rounded-lg border border-stroke-subtle bg-surface-elevated/95 px-3 py-2 font-mono text-xs shadow-lg backdrop-blur-sm">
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
        </div>
      )}
    </div>
  );
}
