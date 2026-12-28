import { useRef, useState, useCallback, useEffect, Suspense, useMemo } from 'react';
import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store';
import { useViewStore } from '@/core/store/view';
import { useInteractionStore } from '@/core/store/interaction';
import { useSelectionStore } from '@/core/store/selection';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import {
  useInteraction,
  useGridResize,
  useGridZoom,
  useRevealGridBin,
  useGridAxisLabels,
  useGridRowColumnSelection,
  useAlignBins,
  useGridCoords,
} from '@/features/grid-editor/hooks';
import { useDrawerSizePrompt } from '@/features/grid-editor/hooks/useDrawerSizePrompt';
import { useResponsive } from '@/shared/hooks';
import { getBaseCellSize, getCellSizeY, HALF_BIN_SCALE } from '@/core/constants';
import { getLayerBins } from '@/shared/utils';
import type { Bin, GridUnits } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import { LazyPlacementBar, LazyPlacementLayer } from './lazyPlacement';
import { IsometricPreview } from './lazyIsometricPreview';
import { PlacementLoadFailure } from './PlacementLoadFailure';
import { PlacementLoading } from './PlacementLoading';
import { NewDesignBar } from '@/features/grid-editor/components/Grid/NewDesignBar';
import { GridCanvas } from './GridCanvas';
import { DrawerMargin, useDrawerMarginInsets } from './DrawerMargin';
import { useOutlineOverhangInsets } from './DrawerOutlineOverlay';
import { useProposedBins } from '../../store/proposedBins';
import { gridPictureRef } from '../../utils/gridPicture';
import { Overlay } from './Overlay';
import { QuickLabelPopover } from './QuickLabelPopover';
import { SelectionToolbar } from './SelectionToolbar';
import { useSelectionActions } from '@/shared/hooks/useSelectionActions';
import { useShownDrawer } from '@/shared/hooks/useShownDrawer';
import { useExpandToFit } from '@/shared/hooks/useExpandToFit';
import { GridToolbar } from './GridToolbar';
import { RowLabels, ColumnLabels } from './GridAxisLabels';
import { DrawerResizeHandles } from './DrawerResizeHandles';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog';
import { BackgroundMountBoundary } from '@/shared/components/BackgroundMountBoundary';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import { useCollabMode } from '@/shared/hooks/useCollabMode';
import { useCollabPresence } from '@/shared/hooks/useCollabPresence';
import { useTranslation } from '@/i18n';
import { useDrawerSettings } from '@/shared/hooks/useDrawerSettings';
import { trackDrawerSizePrompt } from '@/shared/analytics/posthog';
import { DrawerSizeCard } from '@/features/grid-editor/components/Grid/DrawerSizeCard';

function DrawerSizeAsk({
  onShown,
  onDone,
}: {
  onShown: () => void;
  onDone: (action: 'set' | 'skipped') => void;
}) {
  const { fitDrawerToMeasurement } = useDrawerSettings();
  useEffect(() => {
    onShown();
  }, [onShown]);
  const handleSet = useCallback(
    (widthMm: number, depthMm: number) => {
      if (fitDrawerToMeasurement(widthMm, depthMm)) onDone('set');
    },
    [fitDrawerToMeasurement, onDone]
  );
  const handleSkip = useCallback(() => onDone('skipped'), [onDone]);
  return <DrawerSizeCard onSet={handleSet} onSkip={handleSkip} />;
}

/**
 * Main grid container with zoom controls, layer indicator, and row/column numbering.
 * Displays the drawer grid with bins, handles user interactions.
 */
interface GridProps {
  /** When true, show the animated drag-to-draw gesture on empty first-layer grids */
  shouldShowDrawTutorial?: boolean;
  /** Shell-owned toolbar shown above the grid on mobile; receives the fit-to-screen action */
  renderMobileToolbar?: (fitToScreen: () => void) => ReactNode;
  /** Shell-owned overlays drawn in grid space while a collaborative session is active */
  collabOverlay?: ReactNode;
  /** Shell-owned button on the one selected bin; phones use the bin menu instead */
  renderSelectedBinAction?: (bin: Bin) => ReactNode;
  renderToolbarAction?: (narrow: boolean) => ReactNode;
}

export function Grid({
  shouldShowDrawTutorial = false,
  renderMobileToolbar,
  collabOverlay,
  renderSelectedBinAction,
  renderToolbarAction,
}: GridProps) {
  const t = useTranslation();
  const { isMobile, viewportWidth } = useResponsive();
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Interaction store - paint mode
  const { isInteracting, paintSize, setPaintSize } = useInteractionStore(
    useShallow((state) => ({
      isInteracting: state.interaction !== null,
      paintSize: state.paintSize,
      setPaintSize: state.setPaintSize,
    }))
  );

  const activeLayoutId = useLayoutStore((state) => state.activeLayoutId);
  const placing = useInteractionStore(
    (state) => state.placement !== null && state.placement.request.layoutId === activeLayoutId
  );
  const newDesignDraw = useInteractionStore((state) => state.newDesignDraw);
  const { arm: drawerSizeArm, markPromptDone } = useDrawerSizePrompt(shouldShowDrawTutorial);
  const drawerSizeAskedRef = useRef(false);
  const handleDrawerSizeShown = useCallback(() => {
    drawerSizeAskedRef.current = true;
    trackDrawerSizePrompt('shown');
  }, []);
  const handleDrawerSizeDone = useCallback(
    (action: 'set' | 'skipped') => {
      drawerSizeAskedRef.current = false;
      trackDrawerSizePrompt(action);
      markPromptDone();
    },
    [markPromptDone]
  );

  // View store - 3D preview state
  const showIsometricPreview = useViewStore((state) => state.showIsometricPreview);

  // Selection store - active layer, selected bins
  const { activeLayerId, selectedBinIds, setSelectedBins } = useSelectionStore(
    useShallow((state) => ({
      activeLayerId: state.activeLayerId,
      selectedBinIds: state.selectedBinIds,
      setSelectedBins: state.setSelectedBins,
    }))
  );

  // Alignment hook - for floating toolbar
  const { alignBins, canAlign } = useAlignBins();

  // Bulk action hooks - for selection toolbar
  const { setCategory, rotateAll, matchHeight, moveToLayer, moveToStash, deleteAll } =
    useSelectionActions();
  const { expandToFit } = useExpandToFit();

  // Half-bin mode - single value, no useShallow needed
  const halfGridMode = useHalfGridModeStore((state) => state.halfGridMode);

  const drawer = useShownDrawer();
  const resizingDrawer = useInteractionStore((state) => state.drawerSizePreview !== null);
  const { layers, bins, categories, gridUnitMm, gridUnitMmY } = useLayoutStore(
    useShallow((state) => ({
      layers: state.layout.layers,
      bins: state.layout.bins,
      categories: state.layout.categories,
      gridUnitMm: state.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(state.layout),
    }))
  );

  const clearSelection = useCallback(() => setSelectedBins([]), [setSelectedBins]);

  // Collaborative editing hooks
  const { isCollaborative } = useCollabMode();
  const { updateCursor, clearPresence } = useCollabPresence();
  const { getPixelCoords } = useGridCoords(gridRef);

  // Track cursor position for collaborative presence (normalized 0-1 coords for smooth movement)
  const handlePointerMoveForCollab = useCallback(
    (e: React.PointerEvent) => {
      if (!isCollaborative) return;
      const coords = getPixelCoords(e.clientX, e.clientY);
      if (coords) {
        updateCursor({ x: coords.nx as GridUnits, y: coords.ny as GridUnits });
      }
    },
    [isCollaborative, getPixelCoords, updateCursor]
  );

  const handlePointerLeaveForCollab = useCallback(() => {
    if (!isCollaborative) return;
    updateCursor(null);
  }, [isCollaborative, updateCursor]);

  // Clear presence on unmount
  useEffect(() => {
    return () => {
      if (isCollaborative) {
        clearPresence();
      }
    };
  }, [isCollaborative, clearPresence]);

  // Track if 3D preview has ever been shown (keep mounted once shown to avoid WebGL context issues)
  const [hasEverShownPreview, setHasEverShownPreview] = useState(showIsometricPreview);
  useEffect(() => {
    if (showIsometricPreview && !hasEverShownPreview) {
      // oxlint-disable-next-line react-hooks/set-state-in-effect -- One-time state sync, only triggers once
      setHasEverShownPreview(true);
    }
  }, [showIsometricPreview, hasEverShownPreview]);

  // Single interaction hook instance for the entire grid
  const { startDraw, startDrag, startResize } = useInteraction(gridRef);

  // Grid resize hook - handles drawer edge/corner resize logic
  // Note: We get zoom from the view store directly (instead of from useGridZoom)
  // to avoid circular dependency - useGridZoom needs isResizing from useGridResize
  const gap = 1; // 1px gap between cells
  const zoomFromStore = useViewStore((state) => state.zoom);
  const baseCellSize = getBaseCellSize(viewportWidth);
  const zoomedCellSize = Math.round(baseCellSize * zoomFromStore);

  const {
    resizeDirection,
    pendingResize,
    shouldPulseResizeHandles,
    handleResizeStart,
    confirmResize,
    cancelResize,
  } = useGridResize({
    cellSize: zoomedCellSize,
    cellSizeY: getCellSizeY(zoomedCellSize, gridUnitMm, gridUnitMmY),
    gap,
  });

  useRevealGridBin();

  // A proposed grid size shows as an outline over the grid, so the view fits both.
  const proposedGrid = useProposedBins((s) => s.proposal?.grid);

  // Grid zoom hook - encapsulates zoom controls
  const zoomState = useGridZoom({
    scrollContainerRef,
    drawerWidth: Math.max(drawer.width, proposedGrid?.width ?? 0),
    drawerDepth: Math.max(drawer.depth, proposedGrid?.depth ?? 0),
    gap,
    isMobile,
    isResizing: !!resizeDirection,
  });

  // Listen for fit-to-screen command from command palette
  const fitToScreen = zoomState.fitToScreen;
  useEffect(() => {
    const handleFitToScreen = () => fitToScreen();
    window.addEventListener('fit-to-screen', handleFitToScreen);
    return () => window.removeEventListener('fit-to-screen', handleFitToScreen);
  }, [fitToScreen]);

  // Calculate cellSize using zoom from zoomState (may differ slightly due to fit-to-screen)
  const cellSize = Math.round(baseCellSize * zoomState.zoom);
  // Depth-axis cell size for a non-square grid; equals cellSize when square.
  const cellSizeY = getCellSizeY(cellSize, gridUnitMm, gridUnitMmY);

  // Per-side overhang band (baseplate padding) in px. The row/column labels are
  // opaque and sit above the band, so on the padded left/front sides they'd hide
  // the overhang — push them out by the band's extent so both stay visible.
  const marginInsets = useDrawerMarginInsets(cellSize, gap);
  // A grid-shifted custom perimeter is drawn outside the grid box; the scroll
  // container can't reach negative offsets, so reserve the gutter.
  const outlineInsets = useOutlineOverhangInsets(cellSize, gap);

  // In half-bin mode, visual cells are smaller to fit 2x cells in the same space
  // Formula accounts for extra gaps: (cellSize - gap) / 2 keeps total grid size constant
  const visualCellSize = halfGridMode ? (cellSize - gap) / HALF_BIN_SCALE : cellSize;
  const visualCellSizeY = halfGridMode ? (cellSizeY - gap) / HALF_BIN_SCALE : cellSizeY;
  // Scale factor for grid dimensions
  const scale = halfGridMode ? HALF_BIN_SCALE : 1;

  // Grid axis labels hook - computes label arrays and sizing
  const labelsState = useGridAxisLabels({
    drawer,
    zoom: zoomState.zoom,
    cellSize,
  });

  // Row/column selection hook - handles click selection with shift/ctrl modifiers
  const { handleRowClick, handleColumnClick } = useGridRowColumnSelection({
    bins,
    activeLayerId,
  });

  // Get active layer info (memoized to prevent recalculation on every render)
  const activeLayer = useMemo(
    () => layers.find((l) => l.id === activeLayerId),
    [layers, activeLayerId]
  );
  const layerBins = useMemo(() => getLayerBins(bins, activeLayerId), [bins, activeLayerId]);
  const isEmpty = layerBins.length === 0;
  const isFirstLayer = layers.length > 0 && activeLayerId === layers[0].id;

  const hasAnyBin = bins.length > 0;
  useEffect(() => {
    if (!hasAnyBin || !drawerSizeAskedRef.current) return;
    drawerSizeAskedRef.current = false;
    trackDrawerSizePrompt('drew');
    markPromptDone();
  }, [hasAnyBin, markPromptDone]);

  // Layers that don't contain any selected bins (for "move to layer" dropdown)
  const otherLayers = useMemo(() => {
    const selectedSet = new Set(selectedBinIds);
    const occupiedLayerIds = new Set(
      bins.filter((b) => selectedSet.has(b.id)).map((b) => b.layerId)
    );
    return layers.filter((l) => !occupiedLayerIds.has(l.id));
  }, [layers, bins, selectedBinIds]);

  // Grid dimensions in pixels
  const gridWidth = drawer.width * scale * (visualCellSize + gap) + gap;
  const gridHeight = drawer.depth * scale * (visualCellSizeY + gap) + gap;
  // The proposed grid grows from the front edge up, past where the container scrolls.
  const proposedTop = proposedGrid
    ? Math.max(0, proposedGrid.depth * scale * (visualCellSizeY + gap) + gap - gridHeight)
    : 0;

  // Calculate axis label sizes for row/column labels
  const fullRowSize = scale * visualCellSizeY + (scale - 1) * gap;
  const fractionalDepthPart = drawer.depth - labelsState.integerDepth;
  const fractionalRowSize = fractionalDepthPart * (cellSizeY + gap) - gap;

  const fullColSize = scale * visualCellSize + (scale - 1) * gap;
  const fractionalWidthPart = drawer.width - labelsState.integerWidth;
  const fractionalColSize = fractionalWidthPart * (cellSize + gap) - gap;

  return (
    <div className="flex flex-col h-full w-full overflow-hidden bg-surface relative">
      {/* Mobile toolbar - always at very top */}
      {isMobile && renderMobileToolbar && (
        <Suspense fallback={<div className="h-12 bg-surface-secondary" />}>
          {renderMobileToolbar(zoomState.fitToScreen)}
        </Suspense>
      )}

      {/* Main content area: horizontal split on desktop, vertical on mobile */}
      <div
        className={`flex flex-1 min-h-0 ${!isMobile && showIsometricPreview ? 'flex-row overflow-hidden' : 'flex-col'}`}
      >
        {/* Mobile: 3D preview as top portion */}
        {/* Keep mounted once shown to avoid WebGL context issues with StrictMode */}
        {isMobile && hasEverShownPreview && (
          <div
            data-3d-preview
            className={`w-full flex-1 min-h-0 bg-surface-secondary border-b border-stroke-subtle overflow-hidden ${!showIsometricPreview ? 'hidden' : ''}`}
          >
            <PanelErrorBoundary panelName="3D Preview">
              <Suspense
                fallback={
                  // Reserve minimum height to prevent CLS while loading
                  <div className="w-full h-full min-h-[200px] flex items-center justify-center bg-surface-secondary">
                    <div className="animate-pulse motion-reduce:animate-none text-content-tertiary text-sm">
                      Loading 3D preview...
                    </div>
                  </div>
                }
              >
                <IsometricPreview inline />
              </Suspense>
            </PanelErrorBoundary>
          </div>
        )}

        {/* Grid area */}
        <div
          className={`relative flex flex-col ${isMobile && showIsometricPreview ? 'flex-1 min-h-0' : 'h-full'} ${!isMobile && showIsometricPreview ? 'w-1/2 min-w-0 border-r border-stroke-subtle' : 'w-full'}`}
        >
          {/* Desktop toolbar */}
          {!isMobile && (
            <GridToolbar
              zoomState={zoomState}
              layers={layers}
              activeLayer={activeLayer}
              renderLeadingAction={renderToolbarAction}
            />
          )}

          {/* Above the grid: the stash below collapses once its bin is placed, which would move the bar's buttons. */}
          {placing && (
            <BackgroundMountBoundary mountName="PlacementBar">
              <LazyPlacementBar />
            </BackgroundMountBoundary>
          )}
          {newDesignDraw && <NewDesignBar />}

          {/* Grid container with scroll - click background to deselect */}
          <div
            ref={scrollContainerRef}
            className={`flex-1 overflow-auto bg-surface relative ${isMobile ? 'py-3 pr-3' : 'p-6 pr-8'}`}
            onPointerDown={(e) => {
              // Deselect if clicking on container or wrapper areas (not interactive elements)
              // Bins call stopPropagation on pointerdown, so this only fires for empty space
              const target = e.target as HTMLElement;
              // Don't deselect if clicking on buttons, inputs, or bin elements
              if (
                !target.closest('button') &&
                !target.closest('input') &&
                !target.closest('[data-bin-id]')
              ) {
                clearSelection();
                // Exit paint mode when clicking off the grid
                if (paintSize) {
                  setPaintSize(null);
                }
              }
            }}
          >
            {/* Grid with row/column labels wrapper - uses CSS Grid for sticky row labels */}
            <div
              ref={gridPictureRef}
              className={`inline-grid ${isMobile ? 'pb-6' : 'pr-6 pb-6'}`}
              style={{
                gridTemplateColumns: labelsState.axisLabelsVisible ? `auto 1fr` : '1fr',
                gridTemplateRows: '1fr',
                // Widen the row-label gutter by the left overhang so the band
                // sits between the labels and the grid instead of under them.
                columnGap: labelsState.axisLabelsVisible
                  ? 4 + marginInsets.left + outlineInsets.left
                  : 0,
                // Reserve the two directions the scroll container would clip
                //. The left gutter only exists with labels, so pad the
                // wrapper itself when they're hidden; the top has no gutter at
                // all. Both are 0 unless the shape actually reaches out there.
                paddingLeft: labelsState.axisLabelsVisible ? undefined : outlineInsets.left,
                paddingTop: Math.max(outlineInsets.top, proposedTop),
              }}
            >
              {/* Row labels column - sticky to left edge */}
              {labelsState.axisLabelsVisible && (
                <RowLabels
                  labels={labelsState}
                  fullRowSize={fullRowSize}
                  fractionalRowSize={fractionalRowSize}
                  gap={gap}
                  onRowClick={handleRowClick}
                />
              )}

              {/* Grid with resize handles */}
              <div className="relative">
                {/* Grid itself */}
                <div
                  ref={gridRef}
                  data-placement-area
                  className={`relative ${labelsState.axisLabelsVisible ? '' : 'rounded-lg'}`}
                  style={{
                    // In half-bin mode, grid has 2x cells at half the size
                    width: gridWidth,
                    height: gridHeight,
                    backgroundColor: 'var(--grid-bg)',
                    boxShadow: 'var(--shadow-lg)',
                    // A hovered or selected bin raises its z-index to the axis
                    // labels' 30 or past it, and its resize handles reach past
                    // the grid edge. Without a stacking context of its own, a
                    // first-column bin covers the row numbers and takes their clicks.
                    isolation: 'isolate',
                  }}
                  role="application"
                  aria-label={t('grid.gridAria', { width: drawer.width, depth: drawer.depth })}
                  onPointerMove={handlePointerMoveForCollab}
                  onPointerLeave={handlePointerLeaveForCollab}
                >
                  {/* Drawer-fit margin (baseplate padding), drawn behind the
                      grid so only the surrounding ring shows (#2462). */}
                  <DrawerMargin cellSize={cellSize} gap={gap} />
                  <GridCanvas
                    gridRef={gridRef}
                    cellSize={cellSize}
                    gap={gap}
                    onStartDraw={startDraw}
                    onStartDrag={startDrag}
                    onStartResize={startResize}
                    renderSelectedBinAction={isMobile ? undefined : renderSelectedBinAction}
                  />
                  <Overlay cellSize={cellSize} gap={gap} />
                  {placing && (
                    <BackgroundMountBoundary
                      mountName="PlacementLayer"
                      loading={<PlacementLoading />}
                      fallback={<PlacementLoadFailure />}
                    >
                      <LazyPlacementLayer gridRef={gridRef} cellSize={cellSize} gap={gap} />
                    </BackgroundMountBoundary>
                  )}
                  {isCollaborative && collabOverlay && !resizingDrawer && (
                    <Suspense fallback={null}>{collabOverlay}</Suspense>
                  )}

                  {/* Empty state overlay */}
                  {isEmpty &&
                    !isInteracting &&
                    !placing &&
                    drawerSizeArm !== 'pending' &&
                    drawer.width * cellSize > 200 &&
                    drawer.depth * cellSize > 150 && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-[5]">
                        {drawerSizeArm === 'ask' ? (
                          <DrawerSizeAsk
                            onShown={handleDrawerSizeShown}
                            onDone={handleDrawerSizeDone}
                          />
                        ) : (
                          <div
                            className="flex flex-col items-center p-6 rounded-xl max-w-xs text-center bg-surface"
                            style={{ opacity: 0.95, backdropFilter: 'blur(4px)' }}
                          >
                            {isFirstLayer && shouldShowDrawTutorial ? (
                              <>
                                {/* Animated draw gesture */}
                                <div
                                  className="mb-3 relative"
                                  style={{ width: 104, height: 80 }}
                                  aria-hidden="true"
                                >
                                  <div
                                    className="absolute rounded-full border-2 border-accent animate-draw-hint-click"
                                    style={{ width: 36, height: 36, top: -14, left: -14 }}
                                  />
                                  <div className="absolute top-0 left-0 border-2 border-dashed border-accent/60 bg-accent/10 rounded-sm animate-draw-hint-rect" />
                                  <div
                                    className="absolute top-0 left-0 animate-draw-hint-cursor"
                                    style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.25))' }}
                                  >
                                    {isMobile ? (
                                      /* Touch circle for mobile */
                                      <div className="w-6 h-6 rounded-full bg-white/90 border-2 border-gray-700" />
                                    ) : (
                                      /* Mouse cursor for desktop */
                                      <svg width="20" height="24" viewBox="0 0 18 22" fill="none">
                                        <path
                                          d="M2 1 L2 17 L6.2 13 L9.5 20 L12.2 18.8 L9 12.5 L14 12.5 Z"
                                          fill="white"
                                          stroke="#222"
                                          strokeWidth="1.5"
                                          strokeLinejoin="round"
                                        />
                                      </svg>
                                    )}
                                  </div>
                                </div>
                                <p className="font-medium mb-1 text-sm text-content-secondary">
                                  {t('onboarding.drawTutorial.hint')}
                                </p>
                              </>
                            ) : (
                              <>
                                {/* Static icon for empty layers */}
                                <div className="w-12 h-12 mb-4 flex items-center justify-center rounded-lg bg-surface-hover">
                                  <svg
                                    className="w-6 h-6 text-content-tertiary"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    aria-hidden="true"
                                  >
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      strokeWidth={1.5}
                                      d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z"
                                    />
                                  </svg>
                                </div>
                                <p className="font-medium mb-1 text-sm text-content-secondary">
                                  {isMobile
                                    ? t('grid.emptyHint.tapToDraw')
                                    : t('grid.emptyHint.clickToDraw')}
                                </p>
                                {!isFirstLayer && (
                                  <p className="text-xs text-content-tertiary">
                                    {t('grid.emptyHint.stripedBlocked')}
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                </div>

                {/* Grid resize handles - hidden on mobile (use Settings to change dimensions) */}
                {!isMobile && (
                  <DrawerResizeHandles
                    gridWidth={gridWidth}
                    gridHeight={gridHeight}
                    columnLabelHeight={labelsState.columnLabelHeight}
                    axisLabelsVisible={labelsState.axisLabelsVisible}
                    resizeDirection={resizeDirection}
                    shouldPulse={shouldPulseResizeHandles}
                    onResizeStart={handleResizeStart}
                  />
                )}

                {/* Column labels row (at bottom, 1-indexed from left) */}
                {labelsState.axisLabelsVisible && (
                  <ColumnLabels
                    labels={labelsState}
                    fullColSize={fullColSize}
                    fractionalColSize={fractionalColSize}
                    gap={gap}
                    // Drop the column labels below the front overhang band so it
                    // isn't hidden behind them.
                    gridTop={gridHeight + marginInsets.front}
                    onColumnClick={handleColumnClick}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Resize confirmation dialog */}
          <ConfirmDialog
            isOpen={pendingResize !== null}
            title={t('grid.resizeGrid')}
            message={
              pendingResize
                ? t('grid.resizeWillStashBins', { count: pendingResize.clippedBinIds.length })
                : ''
            }
            confirmText={t('grid.moveToStashConfirm')}
            onConfirm={confirmResize}
            onCancel={cancelResize}
          />
        </div>
        {/* End of grid area wrapper */}

        {/* Right side: 3D Preview (50% when shown on desktop) */}
        {/* Keep mounted once shown to avoid WebGL context issues with StrictMode */}
        {!isMobile && hasEverShownPreview && (
          <div
            data-3d-preview
            className={`w-1/2 h-full bg-surface-secondary overflow-hidden ${!showIsometricPreview ? 'hidden' : ''}`}
          >
            <PanelErrorBoundary panelName="3D Preview">
              <Suspense
                fallback={
                  // Reserve full space to prevent CLS while loading
                  <div className="w-full h-full min-h-[300px] flex items-center justify-center bg-surface-secondary">
                    <div className="animate-pulse motion-reduce:animate-none text-content-tertiary text-sm">
                      Loading 3D preview...
                    </div>
                  </div>
                }
              >
                <IsometricPreview inline />
              </Suspense>
            </PanelErrorBoundary>
          </div>
        )}
      </div>

      {/* Quick label popover for desktop double-click / L shortcut */}
      <QuickLabelPopover />

      {/* Floating selection toolbar for multi-selected bins (desktop only) */}
      {!isMobile && canAlign && (
        <SelectionToolbar
          selectedBinIds={selectedBinIds}
          canvasRef={scrollContainerRef}
          onAlign={alignBins}
          onSetCategory={setCategory}
          onRotateAll={rotateAll}
          onMatchHeight={matchHeight}
          onExpandToFit={expandToFit}
          onMoveToLayer={moveToLayer}
          onMoveToStash={moveToStash}
          onDeleteAll={deleteAll}
          categories={categories}
          otherLayers={otherLayers}
        />
      )}
    </div>
  );
}
