/**
 * Pointer + marquee + pan handlers for the cutout workspace canvas.
 *
 * Owns:
 *   - marquee selection state (mm world coords)
 *   - middle-click and Space pan, through `useCanvasPan`
 *   - cursor world position for the coordinate display
 *   - keyboard shortcut: Ctrl/Cmd+0 (fit-to-view)
 *
 * Routes pointer events through the interaction state machine
 * (`useCutoutInteraction`) when the current mode is non-idle, otherwise
 * falls through to marquee selection.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useCanvasPan } from '@/features/bin-designer/hooks/useCanvasPan';
import { useCutoutSelection } from '@/features/bin-designer/store';
import { isWithin } from '@/features/bin-designer/utils/cutoutHierarchy';
import type { Cutout } from '@/features/bin-designer/types';
import type { InteractionMode } from '../panel/CutoutsSection/cutoutInteractionTypes';

interface UseCutoutWorkspacePointerArgs {
  mode: InteractionMode;
  setMode: (mode: InteractionMode) => void;
  cutouts: Cutout[];
  selectCutout: (id: string, additive: boolean) => void;
  deselectAll: () => void;
  handlePointerMove: (
    worldX: number,
    worldY: number,
    shift: boolean,
    alt: boolean,
    noSnap: boolean
  ) => void;
  handlePointerUp: () => void;
  handlePathBackgroundDown: (worldX: number, worldY: number, shift: boolean) => void;
  handleVertexBackgroundDown: (worldX: number, worldY: number, shift: boolean) => void;
  zoom: number;
  setCameraCenter: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
  fitToView: () => void;
}

interface MarqueeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A point on the board, in mm. */
export interface CursorPosition {
  readonly x: number;
  readonly y: number;
}

export interface CutoutWorkspacePointer {
  marquee: MarqueeRect | null;
  spaceHeld: boolean;
  /** A store, not state: each pointer move writes it, and state would render the whole editor. */
  cursor: StoreApi<CursorPosition | null>;
  handleBackgroundPointerDown: (worldX: number, worldY: number, nativeEvent: PointerEvent) => void;
  handleCanvasPointerMove: (worldX: number, worldY: number, nativeEvent: PointerEvent) => void;
  handleCanvasPointerUp: () => void;
}

export function useCutoutWorkspacePointer({
  mode,
  setMode,
  cutouts,
  selectCutout,
  deselectAll,
  handlePointerMove,
  handlePointerUp,
  handlePathBackgroundDown,
  handleVertexBackgroundDown,
  zoom,
  setCameraCenter,
  fitToView,
}: UseCutoutWorkspacePointerArgs): CutoutWorkspacePointer {
  // Marquee state — in mm world coordinates (no SVG pixel conversion needed)
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);
  const marqueeStartRef = useRef<{ x: number; y: number } | null>(null);

  const { spaceHeld, isPanning, onPointerDown: startPan } = useCanvasPan(setCameraCenter, zoom);

  const [cursor] = useState(() => createStore<CursorPosition | null>(() => null));

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '0' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        fitToView();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [fitToView]);

  // Background click handler — receives world-space mm coords from R3F
  const handleBackgroundPointerDown = useCallback(
    (worldX: number, worldY: number, nativeEvent: PointerEvent) => {
      if (startPan(nativeEvent)) return;

      // Ruler tool: sticky mode (toolbar) or Shift+drag quick measurement
      if (mode.type === 'ruler-ready' || (nativeEvent.shiftKey && mode.type === 'idle')) {
        const sticky = mode.type === 'ruler-ready';
        const splitId = mode.type === 'ruler-ready' ? mode.splitId : undefined;
        setMode({ type: 'measuring', startX: worldX, startY: worldY, sticky, splitId });
        return;
      }

      // Path tool: start or continue path drawing
      if ((mode.type === 'placing' && mode.shape === 'path') || mode.type === 'path-drawing') {
        handlePathBackgroundDown(worldX, worldY, nativeEvent.shiftKey);
        return;
      }

      // Vertex editing: an edge press adds a point or pulls the edge, a miss
      // draws a marquee over the points
      if (mode.type === 'vertex-editing') {
        handleVertexBackgroundDown(worldX, worldY, nativeEvent.shiftKey);
        return;
      }

      if (mode.type === 'placing') {
        setMode({ type: 'pending-place', shape: mode.shape, startMmX: worldX, startMmY: worldY });
        return;
      }

      deselectAll();
      // Marquee in mm world coords
      marqueeStartRef.current = { x: worldX, y: worldY };
      setMarquee({ x: worldX, y: worldY, w: 0, h: 0 });
    },
    [mode, setMode, deselectAll, startPan, handlePathBackgroundDown, handleVertexBackgroundDown]
  );

  // Pointer move — receives world-space mm coords from R3F
  const handleCanvasPointerMove = useCallback(
    (worldX: number, worldY: number, nativeEvent: PointerEvent) => {
      cursor.setState({ x: worldX, y: worldY });

      if (isPanning) return;

      if (
        mode.type === 'pending-place' ||
        mode.type === 'dragging' ||
        mode.type === 'resizing' ||
        mode.type === 'rotating' ||
        mode.type === 'group-rotating' ||
        mode.type === 'group-scaling' ||
        mode.type === 'drawing' ||
        mode.type === 'path-drawing' ||
        mode.type === 'vertex-editing' ||
        mode.type === 'measuring'
      ) {
        handlePointerMove(
          worldX,
          worldY,
          nativeEvent.shiftKey,
          nativeEvent.altKey,
          nativeEvent.ctrlKey || nativeEvent.metaKey
        );
        return;
      }

      // Marquee update — in mm world coords
      if (!marqueeStartRef.current) return;
      setMarquee({
        x: marqueeStartRef.current.x,
        y: marqueeStartRef.current.y,
        w: worldX - marqueeStartRef.current.x,
        h: worldY - marqueeStartRef.current.y,
      });
    },
    [mode, handlePointerMove, isPanning, cursor]
  );

  const handleCanvasPointerUp = useCallback(() => {
    if (isPanning) return;

    if (
      mode.type === 'pending-place' ||
      mode.type === 'dragging' ||
      mode.type === 'resizing' ||
      mode.type === 'rotating' ||
      mode.type === 'group-rotating' ||
      mode.type === 'group-scaling' ||
      mode.type === 'drawing' ||
      mode.type === 'path-drawing' ||
      mode.type === 'vertex-editing' ||
      mode.type === 'measuring'
    ) {
      handlePointerUp();
      return;
    }

    // Marquee selection — coordinates are already in mm world space
    if (marquee && marqueeStartRef.current) {
      const mmLeft = Math.min(marquee.x, marquee.x + marquee.w);
      const mmRight = Math.max(marquee.x, marquee.x + marquee.w);
      const mmBottom = Math.min(marquee.y, marquee.y + marquee.h);
      const mmTop = Math.max(marquee.y, marquee.y + marquee.h);

      const mw = mmRight - mmLeft;
      const mh = mmTop - mmBottom;

      if (mw + mh > 2) {
        // Only what is inside the entered group. A marquee that swept up
        // out-of-branch shapes would select things every arrange operation then
        // silently drops, since `toArrangeUnits` has no unit for them.
        const context = useCutoutSelection.getState().groupContext;
        for (const cutout of cutouts) {
          if (!isWithin(cutout, context)) continue;
          const cRight = cutout.x + cutout.width;
          const cTop = cutout.y + cutout.depth;
          if (cutout.x < mmRight && cRight > mmLeft && cutout.y < mmTop && cTop > mmBottom) {
            selectCutout(cutout.id, true);
          }
        }
      }
    }

    marqueeStartRef.current = null;
    setMarquee(null);
  }, [mode, handlePointerUp, isPanning, marquee, cutouts, selectCutout]);

  return {
    marquee,
    spaceHeld,
    cursor,
    handleBackgroundPointerDown,
    handleCanvasPointerMove,
    handleCanvasPointerUp,
  };
}
