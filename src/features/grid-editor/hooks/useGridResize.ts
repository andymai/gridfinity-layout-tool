import { useState, useCallback, useEffect, useRef } from 'react';
import { useInteractionStore, useLayoutStore } from '@/core/store';
import { resolveDrawerUpdate } from '@/core/cqrs/v2/domain/drawer/updateDrawer';
import { useMutations } from '@/shared/contexts';
import { useSettingsStore } from '@/core/store/settings';
import { CONSTRAINTS } from '@/core/constants';
import { useDrawerChange } from '@/shared/hooks/useDrawerChange';
import { clamp } from '@/shared/utils/math';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import type { DrawerSize } from '@/core/store/interaction';
import { gridUnits } from '@/core/types';
import type { BinId, GridUnits, Layout, LayoutId } from '@/core/types';

/**
 * Grid Resize Hook
 *
 * Handles grid edge resize logic including:
 * - Mouse drag to resize drawer dimensions
 * - Detection of bins that would be clipped
 * - Confirmation dialog state for clipped bins
 * - First-use pulse animation
 *
 * Extracted from Grid/index.tsx as part of component decomposition.
 */

export type ResizeDirection = 'width' | 'depth' | 'both' | null;

export interface PendingResize {
  /** On the dragged axes only, so a collaborator's change to the other axis stays. */
  size: Partial<DrawerSize>;
  clippedBinIds: readonly BinId[];
}

export interface GridResizeState {
  /** Current resize direction being dragged (null when not resizing) */
  resizeDirection: ResizeDirection;
  /** Pending resize awaiting user confirmation (for clipped bins) */
  pendingResize: PendingResize | null;
  /** Whether resize handles should pulse (first-use hint) */
  shouldPulseResizeHandles: boolean;
  /** Start resize operation from pointer event */
  handleResizeStart: (direction: ResizeDirection, e: React.PointerEvent) => void;
  /** Confirm pending resize - moves clipped bins to staging */
  confirmResize: () => void;
  /** Cancel pending resize - reverts to original size */
  cancelResize: () => void;
}

function changesSize(from: DrawerSize, size: Partial<DrawerSize>): boolean {
  const { width = from.width, depth = from.depth } = size;
  return width !== from.width || depth !== from.depth;
}

/** The size that a request lands on, and the bins that no longer fit in it. */
function resolveSize(
  layout: Layout,
  requested: Partial<DrawerSize>
): { size: Partial<DrawerSize>; displacedBinIds: readonly BinId[] } {
  const {
    changes: { width, depth },
    displacedBinIds,
  } = resolveDrawerUpdate(layout, requested);
  return {
    size: {
      ...(width !== undefined && { width }),
      ...(depth !== undefined && { depth }),
    },
    displacedBinIds,
  };
}

export interface UseGridResizeOptions {
  /** Cell size in pixels along X/columns (already scaled by zoom) */
  cellSize: number;
  /** Cell size in pixels along Y/rows (non-square grid); defaults to cellSize */
  cellSizeY?: number;
  /** Gap between grid cells in pixels */
  gap: number;
}

export function useGridResize(options: UseGridResizeOptions): GridResizeState {
  const { cellSize, gap } = options;
  const cellSizeY = options.cellSizeY ?? cellSize;

  const setDrawerSizePreview = useInteractionStore((state) => state.setDrawerSizePreview);
  const activeLayoutId = useLayoutStore((state) => state.activeLayoutId);
  const { updateDrawer } = useMutations();
  const { changeDrawer } = useDrawerChange();

  // Grid edge resize state
  const [resizeDirection, setResizeDirection] = useState<ResizeDirection>(null);
  const [resizeStart, setResizeStart] = useState<{
    x: number;
    y: number;
    width: number;
    depth: number;
    layoutId: LayoutId | null;
  } | null>(null);
  /** The size under the pointer, which the outline can hold back from landing. */
  const requestRef = useRef<{ size: Partial<DrawerSize>; resolvedFor: Layout } | null>(null);

  // Pending resize confirmation state
  const [pendingResize, setPendingResize] = useState<PendingResize | null>(null);
  // The browser's Back button opens another layout without unmounting the grid.
  const [pendingLayoutId, setPendingLayoutId] = useState(activeLayoutId);
  if (pendingLayoutId !== activeLayoutId) {
    setPendingLayoutId(activeLayoutId);
    setPendingResize(null);
  }

  // Track if grid resize handles should pulse (first load)
  const [shouldPulseResizeHandles, setShouldPulseResizeHandles] = useState(false);

  // Refs for timeout cleanup
  const pulseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopPulseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Track captured pointer for explicit release on cleanup (matches useInteraction pattern)
  const capturedPointerRef = useRef<{ element: HTMLElement; pointerId: number } | null>(null);

  // Pulse grid resize handles on first load
  useEffect(() => {
    const { settings, updateSetting } = useSettingsStore.getState();
    if (!settings.dismissedHints.includes('grid-resize')) {
      updateSetting('dismissedHints', [...settings.dismissedHints, 'grid-resize']);
      // Defer state update to avoid cascading renders
      pulseTimeoutRef.current = setTimeout(() => {
        setShouldPulseResizeHandles(true);
        // Stop pulsing after 3 seconds
        stopPulseTimeoutRef.current = setTimeout(() => setShouldPulseResizeHandles(false), 3000);
      }, 0);
    }

    // Cleanup timeouts on unmount
    return () => {
      if (pulseTimeoutRef.current) clearTimeout(pulseTimeoutRef.current);
      if (stopPulseTimeoutRef.current) clearTimeout(stopPulseTimeoutRef.current);
    };
  }, []);

  const handleResizeStart = useCallback((direction: ResizeDirection, e: React.PointerEvent) => {
    e.preventDefault();
    const target = e.target as HTMLElement;
    target.setPointerCapture(e.pointerId);
    capturedPointerRef.current = { element: target, pointerId: e.pointerId };
    setResizeDirection(direction);
    const { layout, activeLayoutId: layoutId } = useLayoutStore.getState();
    const { width, depth } = layout.drawer;
    requestRef.current = null;
    setResizeStart({ x: e.clientX, y: e.clientY, width, depth, layoutId });
  }, []);

  useEffect(() => {
    if (!resizeDirection || !resizeStart) return;

    const handlePointerMove = (e: PointerEvent) => {
      const dx = e.clientX - resizeStart.x;
      const dy = e.clientY - resizeStart.y;
      const cellStep = cellSize + gap;
      const cellStepY = cellSizeY + gap;

      // Depth increases downward on screen, so a positive dy deepens the drawer.
      const along = (start: number, cells: number): GridUnits =>
        gridUnits(clamp(start + cells, 1, CONSTRAINTS.GRID_MAX));
      const requested = {
        ...(resizeDirection !== 'depth' && {
          width: along(resizeStart.width, Math.round(dx / cellStep)),
        }),
        ...(resizeDirection !== 'width' && {
          depth: along(resizeStart.depth, Math.round(dy / cellStepY)),
        }),
      };
      const { layout } = useLayoutStore.getState();
      const last = requestRef.current;
      // Resolving a size checks every placed bin, so nothing is resolved twice.
      if (
        last?.resolvedFor === layout &&
        last.size.width === requested.width &&
        last.size.depth === requested.depth
      ) {
        return;
      }
      requestRef.current = { size: requested, resolvedFor: layout };

      const { size } = resolveSize(layout, requested);
      const shown = { ...layout.drawer, ...useInteractionStore.getState().drawerSizePreview };
      if (changesSize(shown, size)) setDrawerSizePreview(size);
    };

    const releaseCapture = () => {
      if (capturedPointerRef.current) {
        try {
          capturedPointerRef.current.element.releasePointerCapture(
            capturedPointerRef.current.pointerId
          );
        } catch {
          // Element may have been removed from DOM
        }
        capturedPointerRef.current = null;
      }
    };

    const endDrag = () => {
      releaseCapture();
      requestRef.current = null;
      setDrawerSizePreview(null);
      setResizeDirection(null);
      setResizeStart(null);
    };

    const handlePointerUp = () => {
      const requested = requestRef.current?.size;
      const { layout } = useLayoutStore.getState();
      const { drawer: before } = layout;
      endDrag();
      if (!requested) return;
      // Resolved again: a collaborator can change the outline after the last move.
      const { size, displacedBinIds } = resolveSize(layout, requested);
      if (!changesSize(before, size)) return;
      if (displacedBinIds.length > 0) {
        setPendingResize({ size, clippedBinIds: displacedBinIds });
      } else {
        changeDrawer(() => updateDrawer(size));
        mlTracking.trackDrawerResize(before, { ...before, ...size }, 0);
      }
    };

    const unsubscribe = useLayoutStore.subscribe((state) => {
      if (state.activeLayoutId !== resizeStart.layoutId) endDrag();
    });

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
    document.addEventListener('pointercancel', endDrag);
    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('pointercancel', endDrag);
      unsubscribe();
      releaseCapture();
    };
  }, [
    resizeDirection,
    resizeStart,
    cellSize,
    cellSizeY,
    gap,
    setDrawerSizePreview,
    updateDrawer,
    changeDrawer,
  ]);

  useEffect(() => () => setDrawerSizePreview(null), [setDrawerSizePreview]);

  // The command moves the bins that no longer fit to staging itself.
  const confirmResize = useCallback(() => {
    if (!pendingResize) return;

    const { size, clippedBinIds } = pendingResize;
    const { layout } = useLayoutStore.getState();
    // A collaborator can put a bin past the new edge while the dialog is open.
    const { displacedBinIds } = resolveDrawerUpdate(layout, size);
    if (displacedBinIds.some((id) => !clippedBinIds.includes(id))) {
      setPendingResize({ size, clippedBinIds: displacedBinIds });
      return;
    }
    changeDrawer(() => updateDrawer(size));
    mlTracking.trackDrawerResize(
      layout.drawer,
      { ...layout.drawer, ...size },
      displacedBinIds.length
    );
    setPendingResize(null);
  }, [pendingResize, updateDrawer, changeDrawer]);

  // The dialog also cancels right after a confirm, which can have asked a new question.
  const cancelResize = useCallback(() => {
    setPendingResize((current) => (current === pendingResize ? null : current));
  }, [pendingResize]);

  return {
    resizeDirection,
    pendingResize,
    shouldPulseResizeHandles,
    handleResizeStart,
    confirmResize,
    cancelResize,
  };
}
