import type { CSSProperties, RefObject, PointerEvent, JSX, ReactNode } from 'react';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore, useSelectionStore, useViewStore, useInteractionStore } from '@/core/store';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { getCellSizeY } from '@/core/constants';
import { effectiveGridUnitMmY } from '@/core/types';
import { useGridCoords, useGridTemplate } from '@/features/grid-editor/hooks';
import { toPixels } from '@/features/grid-editor/utils/fractionalPixels';
import { Bin } from '../Bin';
import { BrushHoverGhost } from '../BrushHoverGhost';
import { getBlockedZones } from '@/shared/utils/restingStack';
import { isInsideDrawer, useShownDrawer } from '@/shared/hooks/useShownDrawer';
import { useRestingStack } from '@/shared/hooks/useRestingStack';
import { getLayerBins } from '@/shared/utils/bins';
import { DEFAULT_CATEGORY_COLOR } from '@/core/constants';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import type { Bin as BinData, Coord, ResizeHandle, BinId, LayerId } from '@/core/types';
import { useTranslation } from '@/i18n';
import { DrawerOutlineOverlay } from '../DrawerOutlineOverlay';
import { SelectedBinAction } from '../SelectedBinAction';
import { useBinDoubleTap } from './useBinDoubleTap';
import { BackgroundMountBoundary } from '@/shared/components/BackgroundMountBoundary';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { useProposedBins } from '@/features/grid-editor/store/proposedBins';

const ProposedBins = lazyWithRetry(() =>
  import('../ProposedBins').then(namedExport('ProposedBins'))
);
const ProposedGrid = lazyWithRetry(() =>
  import('../ProposedBins').then(namedExport('ProposedGrid'))
);

// Amber paintbrush cursor shown while a brush size is loaded (falls back to the
// cell cursor if the inline SVG can't be loaded). Built from the shared brush
// icon path so it stays in sync with the on-screen icon; stroke is --color-accent.
const BRUSH_CURSOR = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%23f59e0b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='${ICON_PATHS.brush[0]}'/></svg>") 2 20, cell`;

/**
 * The midline of a whole cell is where a half-unit bin edge snaps: the gap
 * between two half-unit bins is centred on it, as the gap between cells is.
 * Dashed, and fainter than the `--grid-line-cell` gap between whole cells: a
 * midline read as a cell edge puts the drawer's half column on the wrong side.
 */
const MIDLINE = {
  across: {
    image: 'linear-gradient(to right, var(--grid-line-half) 50%, transparent 50%)',
    size: '6px 1px',
    position: 'left center',
    repeat: 'repeat-x',
  },
  down: {
    image: 'linear-gradient(to bottom, var(--grid-line-half) 50%, transparent 50%)',
    size: '1px 6px',
    position: 'center top',
    repeat: 'repeat-y',
  },
} as const;

function midlines(...lines: (keyof typeof MIDLINE)[]): CSSProperties {
  const layers = lines.map((line) => MIDLINE[line]);
  return {
    backgroundImage: layers.map((l) => l.image).join(', '),
    backgroundSize: layers.map((l) => l.size).join(', '),
    backgroundPosition: layers.map((l) => l.position).join(', '),
    backgroundRepeat: layers.map((l) => l.repeat).join(', '),
  };
}

interface GridCanvasProps {
  gridRef: RefObject<HTMLDivElement | null>;
  cellSize: number;
  gap: number;
  onStartDraw: (coord: Coord, pointerId?: number) => void;
  onStartDrag: (
    binId: BinId,
    clientX: number,
    clientY: number,
    pointerId?: number,
    duplicate?: boolean,
    swapMode?: boolean
  ) => void;
  onStartResize: (binId: BinId, handle: ResizeHandle, pointerId?: number) => void;
  renderSelectedBinAction?: (bin: BinData) => ReactNode;
}

/**
 * Cell rendering and mouse handling.
 * Uses CSS Grid to render cells and bins.
 */
export function GridCanvas({
  gridRef,
  cellSize,
  gap,
  onStartDraw,
  onStartDrag,
  onStartResize,
  renderSelectedBinAction,
}: GridCanvasProps) {
  const t = useTranslation();
  const drawer = useShownDrawer();
  const { placedBins, layers, categories, gridUnitMm, gridUnitMmY } = useLayoutStore(
    useShallow((state) => ({
      placedBins: state.layout.bins,
      layers: state.layout.layers,
      categories: state.layout.categories,
      gridUnitMm: state.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(state.layout),
    }))
  );

  // Depth-axis cell size for a non-square grid; equals cellSize when square.
  const cellSizeY = getCellSizeY(cellSize, gridUnitMm, gridUnitMmY);
  const halfGridMode = useHalfGridModeStore((state) => state.halfGridMode);

  const { activeLayerId, selectedBinIds, setSelectedBin, setActiveLayer } = useSelectionStore(
    useShallow((state) => ({
      activeLayerId: state.activeLayerId,
      selectedBinIds: state.selectedBinIds,
      setSelectedBin: state.setSelectedBin,
      setActiveLayer: state.setActiveLayer,
    }))
  );

  const showOtherLayers = useViewStore((state) => state.showOtherLayers);
  const hasProposal = useProposedBins((state) => state.proposal !== null);
  const hasProposedGrid = useProposedBins((state) => state.proposal?.grid !== undefined);

  const paintSize = useInteractionStore((state) => state.paintSize);
  const resizingDrawer = useInteractionStore((state) => state.drawerSizePreview !== null);

  const bins = useMemo(
    () => (resizingDrawer ? placedBins.filter((b) => isInsideDrawer(drawer, b)) : placedBins),
    [placedBins, resizingDrawer, drawer]
  );

  const { getGridCoords } = useGridCoords(gridRef);
  const { onPointerDownCapture: watchForDoubleTap, ...doubleTapHandlers } = useBinDoubleTap();

  // Memoized: Filter bins for current layer
  const activeBins = useMemo(() => getLayerBins(bins, activeLayerId), [bins, activeLayerId]);

  // Memoized: Filter ghost bins (bins from layers below)
  const ghostBins = useMemo(() => {
    if (!showOtherLayers) return [];
    const activeLayerIndex = layers.findIndex((l) => l.id === activeLayerId);
    const layersBelowIds = layers.slice(0, activeLayerIndex).map((l) => l.id);
    return bins.filter((b) => layersBelowIds.includes(b.layerId));
  }, [bins, layers, activeLayerId, showOtherLayers]);

  const restingStack = useRestingStack(bins, layers);
  const blockedZones = useMemo(
    () => getBlockedZones(activeLayerId, bins, layers, restingStack),
    [activeLayerId, bins, layers, restingStack]
  );

  // Performance: Create O(1) lookup maps to avoid O(n²) .find() calls in render loops
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const layerMap = useMemo(() => new Map(layers.map((l) => [l.id, l])), [layers]);
  const binMap = useMemo(() => new Map(bins.map((b) => [b.id, b])), [bins]);
  const selectedBinIdSet = useMemo(() => new Set(selectedBinIds), [selectedBinIds]);

  // Capture phase handler for paint mode - runs before Bin components can stop propagation
  const handlePointerDownCapture = (e: PointerEvent<HTMLDivElement>) => {
    watchForDoubleTap(e);
    if (e.button !== 0) return;
    // Ignore non-primary pointer (second finger) - allow two-finger pan
    if (!e.isPrimary) return;

    // In paint mode, intercept clicks on empty space to start paint interaction
    // But allow clicks on bins to fall through (to select the bin and exit paint mode)
    if (paintSize) {
      const target = e.target as HTMLElement;
      if (target.closest('[data-bin-id]')) {
        // Click is on a bin - don't intercept, let it select the bin
        return;
      }
      const coords = getGridCoords(e.clientX, e.clientY);
      if (coords) {
        e.preventDefault();
        e.stopPropagation();
        onStartDraw(coords, e.pointerId);
      }
    }
  };

  // Bubble phase handler for normal draw mode
  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (paintSize) return;
    if (e.button !== 0) return;
    // Ignore non-primary pointer (second finger) - allow two-finger pan
    if (!e.isPrimary) return;
    if ((e.target as HTMLElement).closest('[data-bin-id]')) return;

    const coords = getGridCoords(e.clientX, e.clientY);
    if (coords) {
      onStartDraw(coords, e.pointerId);
    }
  };

  const handleBlockedZoneClick = (id: BinId, layer: LayerId) => {
    setActiveLayer(layer);
    setSelectedBin(id);
  };

  // Use shared hook for grid template computation
  const {
    gridTemplateColumns,
    gridTemplateRows,
    integerWidth,
    integerDepth,
    hasFractionalWidth,
    hasFractionalDepth,
    fractionalEdgeX,
    fractionalEdgeY,
    fractionalCellWidth,
    fractionalCellHeight,
    gridCols,
    gridRows,
    getCssColForCell: getCssCol,
    getCssRowForCell: getCssRow,
  } = useGridTemplate({ drawer, cellSize, cellSizeY, gap });

  // Generate grid cells for visual reference
  // Only render full integer cells - fractional portions are handled separately
  const cells: JSX.Element[] = [];
  for (let y = 0; y < integerDepth; y++) {
    for (let x = 0; x < integerWidth; x++) {
      cells.push(
        <div
          key={`${x}-${y}`}
          style={{
            gridColumn: getCssCol(x),
            gridRow: getCssRow(y),
            width: cellSize,
            height: cellSizeY,
            backgroundColor: 'var(--grid-cell)',
            ...(halfGridMode && midlines('across', 'down')),
            borderRadius: '2px',
          }}
        />
      );
    }
  }

  // Fractional cells - render actual grid cells for fractional row/column
  const fractionalCells: JSX.Element[] = [];

  // Fractional column cells - one for each integer row
  if (hasFractionalWidth) {
    const fracColCss = fractionalEdgeX === 'start' ? 1 : gridCols;
    for (let y = 0; y < integerDepth; y++) {
      fractionalCells.push(
        <div
          key={`frac-col-${y}`}
          style={{
            gridColumn: fracColCss,
            gridRow: getCssRow(y),
            width: fractionalCellWidth,
            height: cellSizeY,
            backgroundColor: 'var(--grid-cell)',
            ...(halfGridMode && midlines('across')),
            borderRadius: '2px',
          }}
        />
      );
    }
  }

  // Fractional row cells - one for each integer column
  if (hasFractionalDepth) {
    const fracRowCss = fractionalEdgeY === 'end' ? 1 : gridRows;
    for (let x = 0; x < integerWidth; x++) {
      fractionalCells.push(
        <div
          key={`frac-row-${x}`}
          style={{
            gridColumn: getCssCol(x),
            gridRow: fracRowCss,
            width: cellSize,
            height: fractionalCellHeight,
            backgroundColor: 'var(--grid-cell)',
            ...(halfGridMode && midlines('down')),
            borderRadius: '2px',
          }}
        />
      );
    }
  }

  // Corner cell (if both width and depth are fractional)
  if (hasFractionalWidth && hasFractionalDepth) {
    const fracColCss = fractionalEdgeX === 'start' ? 1 : gridCols;
    const fracRowCss = fractionalEdgeY === 'end' ? 1 : gridRows;
    fractionalCells.push(
      <div
        key="frac-corner"
        style={{
          gridColumn: fracColCss,
          gridRow: fracRowCss,
          width: fractionalCellWidth,
          height: fractionalCellHeight,
          backgroundColor: 'var(--grid-cell)',
          borderRadius: '2px',
        }}
      />
    );
  }

  return (
    <div
      className="absolute inset-0"
      onPointerDownCapture={handlePointerDownCapture}
      onPointerDown={handlePointerDown}
      {...doubleTapHandlers}
      style={{
        cursor: paintSize ? BRUSH_CURSOR : 'crosshair',
        // Always disable native touch actions on the grid canvas.
        // Per CSS spec, browser determines touch behavior at pointerdown time and
        // ignores subsequent changes. Conditional touchAction caused draw gestures
        // on empty cells to be cancelled (pointercancel) because the browser locked
        // in pan-x/pan-y before the interaction state could update.
        touchAction: 'none',
      }}
    >
      {/* CSS Grid container */}
      <div
        className="absolute inset-0"
        style={{
          display: 'grid',
          gridTemplateColumns,
          gridTemplateRows,
          gap: `${gap}px`,
          padding: `${gap}px`,
          ...(halfGridMode && { backgroundColor: 'var(--grid-line-cell)' }),
        }}
      >
        {/* Grid cells */}
        {cells}

        {/* Fractional cells (for half-unit drawer dimensions) */}
        {fractionalCells}

        {/* Ghost bins (other layers) */}
        {ghostBins.map((bin) => (
          <Bin
            key={bin.id}
            bin={bin}
            category={categoryMap.get(bin.category)}
            drawer={drawer}
            cellSize={cellSize}
            gap={gap}
            isGhost
            isSelected={false}
            onStartDrag={onStartDrag}
            onStartResize={onStartResize}
          />
        ))}

        {/* Clearance that lower-layer bins reserve above themselves */}
        {blockedZones.map((zone) => {
          const sourceBin = binMap.get(zone.sourceBinId);
          const category = sourceBin ? categoryMap.get(sourceBin.category) : undefined;
          const sourceLayer = sourceBin ? layerMap.get(sourceBin.layerId) : undefined;

          // Calculate grid position (always use standard grid, no scaling)
          // Apply same fractional edge positioning as bins
          const gridCol =
            hasFractionalWidth && fractionalEdgeX === 'start'
              ? Math.floor(zone.x) + 2 // +1 for 1-based, +1 to skip fractional column
              : Math.floor(zone.x) + 1;
          const gridColSpan = Math.ceil(zone.x + zone.width) - Math.floor(zone.x);
          const zoneGridRowStart = hasFractionalDepth
            ? fractionalEdgeY === 'end'
              ? integerDepth - Math.ceil(zone.y + zone.depth) + 2 // +2: +1 for 1-based, +1 to skip fractional row at top
              : integerDepth - Math.ceil(zone.y + zone.depth) + 1 // Fractional at bottom, integers from 1
            : integerDepth - Math.ceil(zone.y + zone.depth) + 1;
          const gridRowSpan = Math.ceil(zone.y + zone.depth) - Math.floor(zone.y);

          // Check if zone has fractional dimensions (from half-bin mode bins)
          const hasFractionalDims =
            zone.x % 1 !== 0 || zone.y % 1 !== 0 || zone.width % 1 !== 0 || zone.depth % 1 !== 0;
          // Calculate true pixel size for fractional zones
          const zonePixelWidth = hasFractionalDims
            ? toPixels(zone.width, cellSize, gap)
            : undefined;
          const zonePixelHeight = hasFractionalDims
            ? toPixels(zone.depth, cellSizeY, gap)
            : undefined;
          // Calculate pixel offset for fractional positions
          const fractionalX = zone.x - Math.floor(zone.x);
          const fractionalYFromTop = Math.ceil(zone.y + zone.depth) - (zone.y + zone.depth);
          const offsetX = hasFractionalDims ? fractionalX * (cellSize + gap) : 0;
          const offsetY = hasFractionalDims ? fractionalYFromTop * (cellSizeY + gap) : 0;

          return (
            <div
              key={`${zone.sourceBinId}:${String(zone.x)}:${String(zone.y)}`}
              className="blocked-zone relative cursor-pointer transition-all duration-150 hover:opacity-50 hover:ring-2 hover:ring-white/60"
              style={{
                gridColumn: `${gridCol} / span ${gridColSpan}`,
                gridRow: `${zoneGridRowStart} / span ${gridRowSpan}`,
                // Override size and position for fractional zones
                ...(hasFractionalDims
                  ? {
                      width: zonePixelWidth,
                      height: zonePixelHeight,
                      marginLeft: offsetX,
                      marginTop: offsetY,
                    }
                  : {}),
                backgroundColor: category?.color || DEFAULT_CATEGORY_COLOR,
                opacity: 0.3,
                zIndex: 8,
              }}
              // A press that reached the grid would start a draw, whose pointer
              // capture on document.body steals the click from this zone.
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => sourceBin && handleBlockedZoneClick(sourceBin.id, sourceBin.layerId)}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && sourceBin) {
                  e.preventDefault();
                  handleBlockedZoneClick(sourceBin.id, sourceBin.layerId);
                }
              }}
              role="button"
              tabIndex={0}
              title={
                sourceLayer
                  ? `${t('grid.blockedByBin', { layer: sourceLayer.name })}. ${t('grid.blockedZoneClick')}`
                  : undefined
              }
              aria-label={
                sourceLayer
                  ? `${t('grid.blockedByBin', { layer: sourceLayer.name })}. ${t('grid.blockedZoneClick')}`
                  : t('grid.blockedZone')
              }
            >
              {/* Diagonal hatching pattern */}
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <defs>
                  <pattern
                    id={`hatch-${zone.sourceBinId}`}
                    patternUnits="userSpaceOnUse"
                    width="8"
                    height="8"
                  >
                    <path
                      d="M-2,2 l4,-4 M0,8 l8,-8 M6,10 l4,-4"
                      stroke="#000"
                      strokeWidth="1"
                      opacity="0.3"
                    />
                  </pattern>
                </defs>
                <rect width="100%" height="100%" fill={`url(#hatch-${zone.sourceBinId})`} />
              </svg>
            </div>
          );
        })}

        {/* Active layer bins */}
        {activeBins.map((bin) => (
          <Bin
            key={bin.id}
            bin={bin}
            category={categoryMap.get(bin.category)}
            drawer={drawer}
            cellSize={cellSize}
            gap={gap}
            isGhost={false}
            isSelected={selectedBinIdSet.has(bin.id)}
            onStartDrag={onStartDrag}
            onStartResize={onStartResize}
          />
        ))}

        {renderSelectedBinAction && !resizingDrawer && (
          <SelectedBinAction cellSize={cellSize} gap={gap} render={renderSelectedBinAction} />
        )}

        {/* Brush footprint preview that follows the cursor in paint mode */}
        <BrushHoverGhost gridRef={gridRef} cellSize={cellSize} gap={gap} />

        {hasProposal && !resizingDrawer && (
          <BackgroundMountBoundary mountName="ProposedBins">
            <ProposedBins cellSize={cellSize} gap={gap} />
          </BackgroundMountBoundary>
        )}
      </div>

      {hasProposedGrid && !resizingDrawer && (
        <BackgroundMountBoundary mountName="ProposedGrid">
          <ProposedGrid cellSize={cellSize} gap={gap} />
        </BackgroundMountBoundary>
      )}

      {/* Non-rectangular drawer: hatch outside the outline (issue #2528) */}
      <DrawerOutlineOverlay cellSize={cellSize} gap={gap} />
    </div>
  );
}
