import { useState, useCallback, useEffect, useRef } from 'react';
import { useInteractionStore, useLayoutStore } from '@/core/store';
import { resolveDrawerUpdate } from '@/core/cqrs/v2/domain/drawer/updateDrawer';
import { useMutations } from '@/shared/contexts';
import { useSettingsStore } from '@/core/store/settings';
import { CONSTRAINTS } from '@/core/constants';
import { clamp } from '@/shared/utils/math';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import type { DrawerSize } from '@/core/store/interaction';
import type { BinId } from '@/core/types';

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
  /** The size asked for, on the dragged axes only. */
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
  const { updateDrawer } = useMutations();

  // Grid edge resize state
  const [resizeDirection, setResizeDirection] = useState<ResizeDirection>(null);
  const [resizeStart, setResizeStart] = useState<{
    x: number;
    y: number;
    width: number;
    depth: number;
  } | null>(null);

  // Pending resize confirmation state
  const [pendingResize, setPendingResize] = useState<PendingResize | null>(null);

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
    const { width, depth } = useLayoutStore.getState().layout.drawer;
    setResizeStart({ x: e.clientX, y: e.clientY, width, depth });
  }, []);

  useEffect(() => {
    if (!resizeDirection || !resizeStart) return;
    let asked: { width: number; depth: number } | null = null;

    const handlePointerMove = (e: PointerEvent) => {
      const dx = e.clientX - resizeStart.x;
      const dy = e.clientY - resizeStart.y;
      const cellStep = cellSize + gap;
      const cellStepY = cellSizeY + gap;

      // Depth increases downward on screen, so a positive dy deepens the drawer.
      const along = (start: number, cells: number): number =>
        clamp(start + cells, 1, CONSTRAINTS.GRID_MAX);
      const next = {
        width:
          resizeDirection === 'depth'
            ? resizeStart.width
            : along(resizeStart.width, Math.round(dx / cellStep)),
        depth:
          resizeDirection === 'width'
            ? resizeStart.depth
            : along(resizeStart.depth, Math.round(dy / cellStepY)),
      };
      // Resolving a size checks every placed bin, so only a new size is resolved.
      if (next.width === asked?.width && next.depth === asked.depth) return;
      asked = next;

      const { layout } = useLayoutStore.getState();
      const {
        changes: { width, depth },
      } = resolveDrawerUpdate(layout, {
        ...(resizeDirection !== 'depth' && { width: next.width }),
        ...(resizeDirection !== 'width' && { depth: next.depth }),
      });
      const size = {
        ...(width !== undefined && { width }),
        ...(depth !== undefined && { depth }),
      };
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
      setDrawerSizePreview(null);
      setResizeDirection(null);
      setResizeStart(null);
    };

    const handlePointerUp = () => {
      const size = useInteractionStore.getState().drawerSizePreview;
      const { layout } = useLayoutStore.getState();
      const { drawer: before } = layout;
      endDrag();
      if (size && changesSize(before, size)) {
        const { displacedBinIds } = resolveDrawerUpdate(layout, size);
        if (displacedBinIds.length > 0) {
          setPendingResize({ size, clippedBinIds: displacedBinIds });
        } else {
          updateDrawer(size);
          mlTracking.trackDrawerResize(before, { ...before, ...size }, 0);
        }
      }
    };

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
    document.addEventListener('pointercancel', endDrag);
    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('pointercancel', endDrag);
      releaseCapture();
    };
  }, [resizeDirection, resizeStart, cellSize, cellSizeY, gap, setDrawerSizePreview, updateDrawer]);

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
    updateDrawer(size);
    mlTracking.trackDrawerResize(
      layout.drawer,
      { ...layout.drawer, ...size },
      displacedBinIds.length
    );
    setPendingResize(null);
  }, [pendingResize, updateDrawer]);

  // Cancel pending resize
  const cancelResize = useCallback(() => {
    setPendingResize(null);
  }, []);

  return {
    resizeDirection,
    pendingResize,
    shouldPulseResizeHandles,
    handleResizeStart,
    confirmResize,
    cancelResize,
  };
}
