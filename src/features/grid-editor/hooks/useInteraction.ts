import { useEffect, useLayoutEffect, useCallback, useRef, useMemo } from 'react';
import type { RefObject } from 'react';
import type { BinId, Coord, Interaction, ResizeHandle } from '@/core/types';
import { useLayoutStore, useSelectionStore, useInteractionStore } from '@/core/store';
import { batch } from '@/core/cqrs';
import { useMutations } from '@/shared/contexts';
import { useGridCoords } from './useGridCoords';
import { useCollabPresence } from '@/shared/hooks/useCollabPresence';
import { throttleRAF, cancelThrottledRAF } from '@/shared/utils';
import { mapInteractionToHint } from '@/shared/hooks/interactions/interaction';
import { useDrawInteraction } from '@/shared/hooks/interactions/useDrawInteraction';
import { useDragInteraction } from '@/shared/hooks/interactions/useDragInteraction';
import { useResizeInteraction } from '@/shared/hooks/interactions/useResizeInteraction';
import { useStagingDragInteraction } from '@/shared/hooks/interactions/useStagingDragInteraction';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import type {
  InteractionContext,
  ModeHandlers,
  DrawStartArgs,
  DragStartArgs,
  ResizeStartArgs,
  StagingDragStartArgs,
} from '@/shared/hooks/interactions/types';

/**
 * Hook for managing all grid interactions including bin creation, movement, and resizing.
 *
 * This hook provides the core interaction logic for the grid editor, handling five distinct
 * interaction modes:
 *
 * ## Interaction Modes
 *
 * 1. **draw** - Create a new bin by clicking and dragging on an empty grid area.
 *    The drawn rectangle becomes a new bin when the mouse is released.
 *
 * 2. **drag** - Move one or more selected bins by clicking and dragging them.
 *    Supports multi-select dragging when bins are already selected.
 *
 * 3. **resize** - Resize bins using corner/edge handles. Supports resizing multiple
 *    selected bins simultaneously with proportional scaling.
 *
 * 4. **stagingDrag** - Drag a bin from the staging area (stash) onto the grid.
 *    Shows a ghost preview until the bin is placed.
 *
 * 5. **paint** - Fill mode where dragging selects an area to fill with uniform-sized bins.
 *    Activated when paintSize is set in UI state.
 *
 * ## Validation
 *
 * All interactions validate placement against:
 * - Grid bounds (drawer dimensions)
 * - Collision with existing bins
 * - Blocked zones from bins on lower layers
 * - Height constraints (bin must fit within remaining drawer height)
 *
 * @param gridRef - React ref to the grid container element for coordinate conversion
 * @returns Object with interaction handlers:
 *   - `startDraw(coord)` - Begin drawing a new bin
 *   - `startDrag(binId, clientX, clientY)` - Begin dragging bin(s)
 *   - `startResize(binId, handle)` - Begin resizing bin(s)
 *   - `startStagingDrag(binId)` - Begin dragging from staging area
 *   - `handlePointerDown(e)` - Generic pointer down handler
 *   - `handlePointerMove(e)` - Generic pointer move handler
 *   - `handlePointerUp(e)` - Generic pointer up handler
 *
 * @example
 * ```tsx
 * function GridCanvas() {
 *   const gridRef = useRef<HTMLDivElement>(null);
 *   const {
 *     handlePointerDown,
 *     handlePointerMove,
 *     handlePointerUp,
 *   } = useInteraction(gridRef);
 *
 *   return (
 *     <div
 *       ref={gridRef}
 *       onPointerDown={handlePointerDown}
 *       onPointerMove={handlePointerMove}
 *       onPointerUp={handlePointerUp}
 *     >
 *       {/* Grid content *\/}
 *     </div>
 *   );
 * }
 * ```
 */
export function useInteraction(gridRef: RefObject<HTMLDivElement | null>) {
  // Track active pointer for multi-touch detection
  const activePointerIdRef = useRef<number | null>(null);
  // Track captured pointer for reliable event delivery
  const capturedPointerRef = useRef<{ element: HTMLElement; pointerId: number } | null>(null);
  // Track Ctrl key state for disabling smart snap
  const ctrlKeyRef = useRef(false);
  const { getGridCoords, clampCoords, isInBounds } = useGridCoords(gridRef);
  const { updateInteraction } = useCollabPresence();
  const isInteracting = useInteractionStore((state) => state.interaction !== null);
  const setInteraction = useInteractionStore((state) => state.setInteraction);
  const setDropTarget = useInteractionStore((state) => state.setDropTarget);
  const paintSize = useInteractionStore((state) => state.paintSize);
  const paintSlant = useInteractionStore((state) => state.paintSlant);
  const selectedBinIds = useSelectionStore((state) => state.selectedBinIds);
  const setSelectedBin = useSelectionStore((state) => state.setSelectedBin);
  const setSelectedBins = useSelectionStore((state) => state.setSelectedBins);
  const activeLayerId = useSelectionStore((state) => state.activeLayerId);
  const activeCategoryId = useSelectionStore((state) => state.activeCategoryId);
  const layout = useLayoutStore((state) => state.layout);
  const { addBin, updateBin, deleteBin } = useMutations();

  // Build shared context for mode hooks
  const interactionContext: InteractionContext = useMemo(
    () => ({
      getGridCoords,
      clampCoords,
      isInBounds,
      gridRef,
      layout,
      activeLayerId,
      activeCategoryId,
      paintSize,
      paintSlant,
      selectedBinIds,
      setInteraction,
      setDropTarget,
      setSelectedBin,
      setSelectedBins,
      addBin,
      updateBin,
      deleteBin,
      execute: batch,
      activePointerIdRef,
      capturedPointerRef,
      ctrlKeyRef,
    }),
    [
      getGridCoords,
      clampCoords,
      isInBounds,
      gridRef,
      layout,
      activeLayerId,
      activeCategoryId,
      paintSize,
      paintSlant,
      selectedBinIds,
      setInteraction,
      setDropTarget,
      setSelectedBin,
      setSelectedBins,
      addBin,
      updateBin,
      deleteBin,
      ctrlKeyRef,
    ]
  );

  // Mode hooks - use refs to always access current handlers while keeping
  // wrapper functions stable (fixes stale closure bug from empty deps)
  const drawMode = useDrawInteraction(interactionContext);
  const dragMode = useDragInteraction(interactionContext);
  const resizeMode = useResizeInteraction(interactionContext);
  const stagingDragMode = useStagingDragInteraction(interactionContext);

  // Refs to hold current mode handlers — allows stable callbacks while using current handlers
  const drawModeRef = useRef<ModeHandlers<DrawStartArgs>>(drawMode);
  const dragModeRef = useRef<ModeHandlers<DragStartArgs>>(dragMode);
  const resizeModeRef = useRef<ModeHandlers<ResizeStartArgs>>(resizeMode);
  const stagingDragModeRef = useRef<ModeHandlers<StagingDragStartArgs>>(stagingDragMode);
  const coordsRef = useRef({ getGridCoords, clampCoords });

  // Keep refs in sync with current mode handlers (useLayoutEffect runs before any event handlers)
  useLayoutEffect(() => {
    drawModeRef.current = drawMode;
    dragModeRef.current = dragMode;
    resizeModeRef.current = resizeMode;
    stagingDragModeRef.current = stagingDragMode;
    coordsRef.current = { getGridCoords, clampCoords };
  });

  // Start drawing a new bin (or start paint drag if paint mode active).
  // Uses ref to always access current drawMode handlers
  const startDraw = useCallback((coord: Coord, pointerId?: number) => {
    drawModeRef.current.start(coord, pointerId);
  }, []);

  // Start dragging bins (single or multiple)
  // Set duplicate=true for Alt+drag to duplicate bins instead of moving them
  // Set swapMode=true for Shift+drag to swap with a same-size bin
  // Uses ref to always access current dragMode handlers
  const startDrag = useCallback((...args: DragStartArgs) => {
    dragModeRef.current.start(...args);
  }, []);

  // Start resizing bins (single or multiple)
  // Uses ref to always access current resizeMode handlers
  const startResize = useCallback((binId: BinId, handle: ResizeHandle, pointerId?: number) => {
    resizeModeRef.current.start(binId, handle, pointerId);
  }, []);

  // Cancel current interaction
  const cancel = useCallback(() => {
    // Track rejection for draw/paint interactions (ML negative signal)
    const currentInteraction = useInteractionStore.getState().interaction;
    if (currentInteraction?.type === 'draw' || currentInteraction?.type === 'paint') {
      mlTracking.trackRejection('cancelled', currentInteraction.type, {
        start: currentInteraction.start,
        current: currentInteraction.current,
      });
    }
    setInteraction(null);
  }, [setInteraction]);

  // Document-level pointer tracking (unified mouse/touch/pen)
  // useLayoutEffect ensures listeners are attached synchronously before paint,
  // preventing a race condition where quick mobile touch gestures complete
  // (pointerup fires) before async useEffect attaches the listener.
  //
  // The effect must not depend on the interaction itself: each move replaces that
  // object, and a new effect run would drop the throttle and its waiting move.
  useLayoutEffect(() => {
    if (!isInteracting) {
      // Reset pointer tracking when no interaction
      activePointerIdRef.current = null;
      return;
    }

    const getInteraction = () => useInteractionStore.getState().interaction;

    // `from` ties the move to its interaction: another one can take over within
    // the frame without a null in between, and must not get this move.
    let waitingMove: { coords: Coord; clamped: Coord; from: Interaction } | null = null;

    const releaseCapture = () => {
      if (!capturedPointerRef.current) return;
      try {
        capturedPointerRef.current.element.releasePointerCapture(
          capturedPointerRef.current.pointerId
        );
      } catch {
        // Ignore if release fails
      }
      capturedPointerRef.current = null;
    };

    // Cancel draw/paint if a second finger arrives (allow two-finger pan)
    const handlePointerDown = (e: PointerEvent) => {
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
        // Second finger - cancel current interaction to allow pan
        const interaction = getInteraction();
        if (interaction?.type === 'draw' || interaction?.type === 'paint') {
          // Track rejection (ML negative signal)
          mlTracking.trackRejection('second_touch', interaction.type, {
            start: interaction.start,
            current: interaction.current,
          });
          setInteraction(null);
          activePointerIdRef.current = null;
        }
      }
    };

    // Core move processing logic - separated for throttling
    // Draw and paint interactions are NOT throttled for instant visual feedback
    // Drag, resize, and stagingDrag ARE throttled because they involve heavy validation
    // Uses refs to always access current handlers (avoids stale closures)
    const processWaitingMove = () => {
      const move = waitingMove;
      waitingMove = null;
      if (!move || getInteraction() !== move.from) return;
      const { type } = move.from;
      if (type === 'drag') {
        dragModeRef.current.handleMove(move.coords, move.clamped);
      } else if (type === 'resize') {
        resizeModeRef.current.handleMove(move.coords, move.clamped);
      } else if (type === 'stagingDrag') {
        stagingDragModeRef.current.handleMove(move.coords, move.clamped);
      }
    };
    const processHeavyMove = throttleRAF(processWaitingMove);

    const handlePointerMove = (e: PointerEvent) => {
      const interaction = getInteraction();
      if (!interaction) return;
      // Ignore secondary touches (allow two-finger pan)
      if (!e.isPrimary) return;
      // Track the first pointer that moves during interaction (fallback for draw/paint mode)
      if (activePointerIdRef.current === null) {
        activePointerIdRef.current = e.pointerId;
      }
      // Ignore events from other pointers
      if (e.pointerId !== activePointerIdRef.current) return;
      const coords = coordsRef.current.getGridCoords(e.clientX, e.clientY);
      if (!coords) return;
      const clamped = coordsRef.current.clampCoords(coords);

      // Draw and paint are NOT throttled - they need instant visual feedback
      // and don't involve heavy collision detection
      if (interaction.type === 'draw' || interaction.type === 'paint') {
        drawModeRef.current.handleMove(coords, clamped);
      } else {
        // Drag, resize, stagingDrag involve heavy validation - throttle to RAF
        waitingMove = { coords, clamped, from: interaction };
        processHeavyMove();
      }

      // While the body holds the capture, the grid gets no pointermove, and its
      // handler is what sends this user's cursor to collaborators.
      releaseCapture();
    };

    // Shared cleanup for pointer tracking and capture release
    const cleanupPointer = (e: PointerEvent) => {
      if (e.pointerId === activePointerIdRef.current) {
        activePointerIdRef.current = null;
      }
      releaseCapture();
    };

    const handlePointerUp = (e: PointerEvent) => {
      cleanupPointer(e);

      // A release can come before the next frame. The drop must still use the
      // last position of the pointer.
      processWaitingMove();

      // Delegate to mode hooks (using refs for current handlers)
      const type = getInteraction()?.type;
      if (type === 'draw' || type === 'paint') {
        drawModeRef.current.handleUp();
      } else if (type === 'drag') {
        dragModeRef.current.handleUp();
      } else if (type === 'resize') {
        resizeModeRef.current.handleUp();
      } else if (type === 'stagingDrag') {
        stagingDragModeRef.current.handleUp();
      }

      setInteraction(null);
    };

    // pointercancel fires when the OS/browser takes over the gesture (e.g.,
    // system scroll, incoming call, notification). Discard the interaction
    // without committing changes - the user didn't intentionally complete it.
    const handlePointerCancel = (e: PointerEvent) => {
      cleanupPointer(e);

      // Track rejection for ML telemetry
      const interaction = getInteraction();
      if (interaction?.type === 'draw' || interaction?.type === 'paint') {
        mlTracking.trackRejection('pointer_cancel', interaction.type, {
          start: interaction.start,
          current: interaction.current,
        });
      }

      // Clear drop target if set (drag was interrupted)
      setDropTarget(null);
      setInteraction(null);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    // On window, to run after DragPreview's document listener. React then commits
    // its position with this move. In the other order it is painted a frame late.
    window.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
    document.addEventListener('pointercancel', handlePointerCancel);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('pointercancel', handlePointerCancel);
      // Cancel any pending throttled move operations
      cancelThrottledRAF(processHeavyMove);
      releaseCapture();
    };
    // Mode handlers and coordinate conversion are accessed via refs (drawModeRef,
    // coordsRef, etc.) so they're always current. The refs are updated on every
    // render, allowing this effect to have minimal deps while still using current
    // handler implementations.
  }, [isInteracting, setInteraction, setDropTarget]);

  // Track Ctrl key state for smart snap override (hold Ctrl to disable snapping).
  // Reset on blur/visibilitychange to prevent stale state when tab loses focus
  // while Ctrl is held (keyup never fires in that case).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      ctrlKeyRef.current = e.ctrlKey;
    };
    const resetCtrlKey = () => {
      ctrlKeyRef.current = false;
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('keyup', onKey);
    window.addEventListener('blur', resetCtrlKey);
    document.addEventListener('visibilitychange', resetCtrlKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', resetCtrlKey);
      document.removeEventListener('visibilitychange', resetCtrlKey);
    };
  }, [ctrlKeyRef]);

  // Broadcast interaction state to remote users for collaborative previews
  useEffect(() => {
    updateInteraction(mapInteractionToHint(useInteractionStore.getState().interaction));
    return useInteractionStore.subscribe((state, previous) => {
      if (state.interaction !== previous.interaction) {
        updateInteraction(mapInteractionToHint(state.interaction));
      }
    });
  }, [updateInteraction]);

  return {
    startDraw,
    startDrag,
    startResize,
    cancel,
  };
}
