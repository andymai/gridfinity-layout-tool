/**
 * State machine hook for cutout editor interactions.
 *
 * Manages placement, selection, dragging, resizing, and marquee states.
 * Keyboard shortcuts: Delete, Ctrl+A, arrows (nudge), Escape.
 *
 * Pointer-move logic for each interaction mode is delegated to focused
 * handler functions in ./handlers/. Concern-specific state and effects
 * (clipboard, context menu, undo toasts, keyboard shortcuts, recovery,
 * transform starters, path tool) live in sibling sub-hooks below.
 */

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import type { CutoutShape } from '@/features/bin-designer/types';
import { useCutoutSelection } from '@/features/bin-designer/store';
import {
  groupChain,
  isWithin,
  unitSelectionIds,
} from '@/features/bin-designer/utils/cutoutHierarchy';
import { snapToGrid, type AlignmentGuide } from './geometry';
import { reportPointEdits } from './handlers';
import { nudgeUpdates } from './handlers/nudgeHandler';
import type { PathDrawingPreviewState, SegmentHoverInfo } from './handlers';
import { buildSnapModel } from './handlers/rulerHandler';
import type { RulerMeasurement } from './handlers/rulerHandler';
import {
  type InteractionMode,
  type PreviewMap,
  type UseCutoutInteractionOptions,
} from './cutoutInteractionTypes';
import { useCutoutClipboard } from './useCutoutClipboard';
import { useCutoutContextMenu } from './useCutoutContextMenu';
import { useCutoutUndoToasts } from './useCutoutUndoToasts';
import { useCutoutKeyboardShortcuts } from './useCutoutKeyboardShortcuts';
import { useCutoutRecovery } from './useCutoutRecovery';
import { useCutoutTransformStarters } from './useCutoutTransformStarters';
import { useCutoutPathTool } from './useCutoutPathTool';
import { useCutoutPointerHandlers } from './useCutoutPointerHandlers';

export type { ResizeHandle, InteractionMode, PreviewMap } from './cutoutInteractionTypes';

export function useCutoutInteraction({
  cutouts,
  onUpdate,
  onRemove,
  onAdd,
  onAddRefused,
  transaction,
  onGroup,
  onUngroup,
  onMakeRepeat,
  onUpdateBatch,
  onRemoveBatch,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onLock,
  onUnlock,
  onSplitLine,
  onImportSvg,
  onImportStl,
  shapes,
  scope,
  binWidth,
  binDepth,
  gridSize = 0.5,
  cellMask,
  maskCellSize,
  meshAssets,
  spacing,
}: UseCutoutInteractionOptions) {
  // Opening a board that already has shapes starts on the pointer/marquee tool
  // so the first click selects instead of drawing a stray rectangle over
  // existing work. An empty board keeps the rectangle tool armed — there is
  // nothing to select, and the first click should draw.
  const [mode, setMode] = useState<InteractionMode>(() =>
    cutouts.length > 0 ? { type: 'idle' } : { type: 'placing', shape: 'rectangle' }
  );
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [preview, setPreview] = useState<PreviewMap>(new Map());
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [activeGuides, setActiveGuides] = useState<AlignmentGuide[]>([]);
  /** Container ref — kept for potential external use but no longer needed for coordinate conversion */
  const containerRef = useRef<HTMLElement | null>(null);
  /** Track whether the dead zone has been exceeded during this drag/resize */
  const pastDeadZoneRef = useRef(false);
  /** Drawing preview (corner-to-corner shape being drawn) */
  const [drawingPreview, setDrawingPreview] = useState<{
    x: number;
    y: number;
    width: number;
    depth: number;
    shape: CutoutShape;
    /** Wall-aligned angle for a knife slot flicked into orientation (deg). */
    rotation?: number;
  } | null>(null);
  /** Path drawing preview (pen tool multi-click) */
  const [pathDrawingPreview, setPathDrawingPreview] = useState<PathDrawingPreviewState | null>(
    null
  );
  const [segmentHover, setSegmentHover] = useState<SegmentHoverInfo | null>(null);
  const [rulerMeasurement, setRulerMeasurement] = useState<RulerMeasurement | null>(null);
  /** Screen pixels per mm, kept by the canvas, so snap reaches stay the same on screen. */
  const zoomRef = useRef(1);

  /**
   * Snap model for the ruler: shape outlines, the interior walls, and the
   * editor's own snap lattice. Rebuilt when any of those move, which is why it
   * takes the board frame rather than the cutouts alone (#3696).
   */
  const rulerSnapTargets = useMemo(
    () =>
      buildSnapModel({
        cutouts,
        meshAssets,
        innerW: binWidth,
        innerD: binDepth,
        gridSize: snapEnabled ? gridSize : null,
      }),
    [cutouts, meshAssets, binWidth, binDepth, snapEnabled, gridSize]
  );

  const snap = useCallback(
    (v: number) => (snapEnabled ? snapToGrid(v, gridSize) : v),
    [snapEnabled, gridSize]
  );

  // ── Selection ──────────────────────────────────────────────────────

  /** Select cutout; expands to full group unless additive. Skips hidden cutouts. */
  const selectCutout = useCallback(
    (id: string, additive: boolean) => {
      const cutout = cutouts.find((c) => c.id === id);
      if (!cutout) return;
      if (cutout.hidden) return;

      if (additive) {
        setSelection((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
        return;
      }

      // A click selects the whole UNIT the cutout belongs to at the current
      // depth: the outermost assembly from the top, a subgroup once drilled in.
      const { groupContext, setGroupContext } = useCutoutSelection.getState();
      // Clicking outside the entered branch leaves it, rather than selecting
      // nothing — the alternative traps the user inside a group they can only
      // escape by keyboard.
      const context = isWithin(cutout, groupContext) ? groupContext : [];
      if (context !== groupContext) setGroupContext(context);
      setSelection(unitSelectionIds(cutouts, cutout, context));
    },
    [cutouts]
  );

  /**
   * Double-click drills IN one level toward the clicked shape, selecting the
   * unit at the new depth — the assembly's subgroup first, the shape itself
   * only once there is nothing left to enter. Jumping straight to the shape
   * would make the levels in between unreachable by pointer.
   */
  const selectIndividual = useCallback(
    (id: string) => {
      const cutout = cutouts.find((c) => c.id === id);
      if (!cutout) return;
      const { groupContext, setGroupContext } = useCutoutSelection.getState();
      const chain = groupChain(cutout);
      const base = isWithin(cutout, groupContext) ? groupContext : [];
      const context = chain.slice(0, Math.min(base.length + 1, chain.length));
      setGroupContext(context);
      setSelection(unitSelectionIds(cutouts, cutout, context));
    },
    [cutouts]
  );

  /**
   * Select an explicit set of ids, for the shape list.
   *
   * Unlike {@link selectCutout} this does NOT skip hidden cutouts and does not
   * expand to the whole group: the list already decides what a row stands for
   * (a group row passes every member), and reaching a hidden shape to unhide it
   * is one of the reasons the list exists.
   */
  const selectIds = useCallback((ids: readonly string[], additive: boolean) => {
    setSelection((prev) => {
      if (!additive) return new Set(ids);
      const next = new Set(prev);
      // Toggle as a block: a fully-selected row clears, anything else adds.
      const allOn = ids.length > 0 && ids.every((id) => next.has(id));
      for (const id of ids) {
        if (allOn) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const take = (): void => {
      const { requested, setGroupContext } = useCutoutSelection.getState();
      if (!requested) return;
      useCutoutSelection.setState({ requested: null });
      setMode({ type: 'idle' });
      setPreview(new Map());
      setDrawingPreview(null);
      setPathDrawingPreview(null);
      setSegmentHover(null);
      setGroupContext(requested.context);
      selectIds(requested.ids, false);
    };
    take();
    return useCutoutSelection.subscribe(take);
  }, [selectIds]);

  const deselectAll = useCallback(() => {
    setSelection(new Set());
    setActiveGuides([]);
  }, []);

  const selectAll = useCallback(() => {
    setSelection(new Set(cutouts.map((c) => c.id)));
  }, [cutouts]);

  // ── Bulk operations ────────────────────────────────────────────────

  /**
   * Select the copies an edit made, or nothing after a delete. Open points
   * belong to the shape that was selected. Copies have fresh groups, so an open
   * group never holds them, and the arrange actions skip what it does not hold.
   */
  const selectResult = useCallback((ids: ReadonlySet<string>) => {
    setSelection(ids);
    setMode((current) => (current.type === 'vertex-editing' ? { type: 'idle' } : current));
    if (ids.size > 0) useCutoutSelection.getState().setGroupContext([]);
  }, []);

  /** The selection without its locked cutouts, which a delete always keeps. */
  const deletable = useMemo(
    () => cutouts.filter((c) => selection.has(c.id) && !c.locked).map((c) => c.id),
    [cutouts, selection]
  );
  const canDelete = deletable.length > 0;

  const deleteSelected = useCallback(() => {
    if (deletable.length === 0) return;
    if (onRemoveBatch) {
      onRemoveBatch(deletable);
    } else {
      for (const id of deletable) {
        onRemove(id);
      }
    }
    selectResult(new Set());
  }, [deletable, onRemove, onRemoveBatch, selectResult]);

  const nudgeSelected = useCallback(
    (dx: number, dy: number) => {
      const bounds = { binWidth, binDepth, cellMask, maskCellSize, meshAssets, spacing };
      const updates = nudgeUpdates(cutouts, selection, dx, dy, bounds);
      if (!updates) return;
      if (onUpdateBatch) {
        onUpdateBatch(updates);
      } else {
        for (const [id, partial] of updates) {
          onUpdate(id, partial);
        }
      }
    },
    [
      selection,
      cutouts,
      onUpdate,
      onUpdateBatch,
      binWidth,
      binDepth,
      cellMask,
      maskCellSize,
      meshAssets,
      spacing,
    ]
  );

  // ── Sub-hooks: clipboard, context menu, undo toasts ───────────────

  const { clipboard, copySelected, pasteFromClipboard, duplicateSelected } = useCutoutClipboard({
    cutouts,
    selection,
    setSelection: selectResult,
    onAdd,
    transaction,
    binWidth,
    binDepth,
    cellMask,
    maskCellSize,
    meshAssets,
  });

  const { contextMenu, openContextMenu, closeContextMenu } = useCutoutContextMenu();

  const { undoWithToast, redoWithToast } = useCutoutUndoToasts({
    canUndo,
    canRedo,
    onUndo,
    onRedo,
  });

  // ── Sub-hooks: path tool, transform lifecycle starters ────────────

  const {
    commitPath,
    handlePathBackgroundDown,
    onPathDrawingVertexDown,
    enterVertexEditing,
    handleVertexPointDown,
    handleVertexHandleDown,
    handleVertexTransformDown,
    handleVertexBackgroundDown,
  } = useCutoutPathTool({
    mode,
    setMode,
    cutouts,
    onAdd,
    onAddRefused,
    onUpdate,
    setSelection,
    setPathDrawingPreview,
    setPreview,
    setSegmentHover,
    snap,
    binWidth,
    binDepth,
    cellMask,
    maskCellSize,
  });

  const {
    startDrag,
    startLabelDrag,
    startResize,
    startRotation,
    startGroupRotation,
    startGroupScale,
  } = useCutoutTransformStarters({
    cutouts,
    selection,
    setSelection,
    selectCopies: selectResult,
    onAdd,
    setMode,
    pastDeadZoneRef,
  });

  /**
   * Double-click: drill in toward the shape, and once nothing is left to
   * enter, edit a path's points. Opening the points straight away would leave
   * a path in a group, such as one tool of a scan, no pointer route to be
   * picked out on its own.
   */
  const openCutout = useCallback(
    (id: string) => {
      const cutout = cutouts.find((c) => c.id === id);
      if (!cutout) return;
      const { groupContext } = useCutoutSelection.getState();
      const base = isWithin(cutout, groupContext) ? groupContext : [];
      if (cutout.shape === 'path' && groupChain(cutout).length <= base.length) {
        enterVertexEditing(id);
      } else {
        selectIndividual(id);
      }
    },
    [cutouts, enterVertexEditing, selectIndividual]
  );

  // ── Sub-hook: pointer move/up dispatcher ──────────────────────────

  const { handlePointerMove, handlePointerUp } = useCutoutPointerHandlers({
    mode,
    setMode,
    cutouts,
    preview,
    setPreview,
    setActiveGuides,
    drawingPreview,
    setDrawingPreview,
    setPathDrawingPreview,
    setSegmentHover,
    setSelection,
    setRulerMeasurement,
    snap,
    snapEnabled,
    binWidth,
    binDepth,
    cellMask,
    maskCellSize,
    meshAssets,
    spacing,
    rulerSnapTargets,
    zoomRef,
    pastDeadZoneRef,
    commitPath,
    onAdd,
    onAddRefused,
    onUpdate,
    onUpdateBatch,
    onSplitLine,
  });

  // ── Sub-hooks: keyboard shortcuts, recovery effects ───────────────

  useCutoutKeyboardShortcuts({
    selection,
    cutouts,
    mode,
    deleteSelected,
    deselectAll,
    selectAll,
    nudgeSelected,
    copySelected,
    pasteFromClipboard,
    duplicateSelected,
    makeRepeat: onMakeRepeat,
    undoWithToast,
    redoWithToast,
    onGroup,
    onUngroup,
    onUpdate,
    onUpdateBatch,
    onLock,
    onUnlock,
    setPreview,
    setActiveGuides,
    setDrawingPreview,
    setPathDrawingPreview,
    setMode,
    setSegmentHover,
    setSelection,
    onImportSvg,
    onImportStl,
    shapes,
    scope,
  });

  useCutoutRecovery({
    mode,
    setMode,
    setPreview,
    setActiveGuides,
    setDrawingPreview,
    setPathDrawingPreview,
    setRulerMeasurement,
  });

  // ── Derived state ──────────────────────────────────────────────────

  // Derive effective selection by pruning stale IDs (avoids setState in effect)
  const effectiveSelection = useMemo(() => {
    const cutoutIds = new Set(cutouts.map((c) => c.id));
    let hasStale = false;
    for (const id of selection) {
      if (!cutoutIds.has(id)) {
        hasStale = true;
        break;
      }
    }
    if (!hasStale) return selection;
    const cleaned = new Set<string>();
    for (const id of selection) {
      if (cutoutIds.has(id)) cleaned.add(id);
    }
    return cleaned;
  }, [cutouts, selection]);

  // ── Store sync ─────────────────────────────────────────────────────

  // Sync selection to shared store so the 3D preview can highlight selected cutouts
  useEffect(() => {
    useCutoutSelection.getState().setSelectedIds(effectiveSelection);
  }, [effectiveSelection]);

  // Sync preview overrides to shared store so 3D preview updates during interactions
  useEffect(() => {
    useCutoutSelection.getState().setPreviewOverrides(preview);
  }, [preview]);

  // One analytics event for each time a path's points are open, sent as they
  // close, and on unmount for a session the editor closes under.
  const editingPoints = mode.type === 'vertex-editing';
  useEffect(() => {
    if (!editingPoints) return;
    return () => reportPointEdits();
  }, [editingPoints]);

  // Clear shared selection on unmount (e.g. switching away from solid mode)
  useEffect(() => {
    return () => {
      useCutoutSelection.getState().setSelectedIds(new Set());
      useCutoutSelection.getState().setPreviewOverrides(new Map());
    };
  }, []);

  return {
    mode,
    setMode,
    selection: effectiveSelection,
    selectCutout,
    selectIndividual,
    openCutout,
    selectIds,
    deselectAll,
    selectAll,
    deleteSelected,
    canDelete,
    containerRef,
    preview,
    drawingPreview,
    pathDrawingPreview,
    segmentHover,
    startDrag,
    startLabelDrag,
    startResize,
    startRotation,
    startGroupRotation,
    startGroupScale,
    handlePointerMove,
    handlePointerUp,
    handlePathBackgroundDown,
    onPathDrawingVertexDown,
    enterVertexEditing,
    handleVertexPointDown,
    handleVertexHandleDown,
    handleVertexTransformDown,
    handleVertexBackgroundDown,
    snapEnabled,
    setSnapEnabled,
    activeGuides,
    copySelected,
    pasteFromClipboard,
    duplicateSelected,
    clipboard,
    contextMenu,
    openContextMenu,
    closeContextMenu,
    canUndo: canUndo ?? false,
    canRedo: canRedo ?? false,
    undoWithToast,
    redoWithToast,
    rulerMeasurement,
    zoomRef,
  };
}
