import { loadPanelCollapsed } from '@/design-system';
/**
 * Full-workspace cutout editor layout shell.
 *
 * Replaces the sidebar when cutoutEditorOpen is true, providing a larger
 * canvas area for editing cutouts alongside the 3D preview.
 *
 * Composes: WorkspaceHeader, CutoutCanvas3D (WebGL renderer), and
 * wires useCutoutInteraction for the interaction state machine.
 *
 * Sub-modules in sibling files:
 *   - `useCutoutWorkspaceCamera`         — zoom/pan state + handleWheel
 *   - `useCutoutWorkspacePointer`        — background/move/up + marquee + pan
 *   - `cutoutWorkspaceContextActions`    — right-click menu builder
 */

import { useCallback, useState, useMemo, useRef, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  useCutoutSelection,
  useDesignerStore,
  remainingCutoutCapacity,
} from '@/features/bin-designer/store';
import { unitTag } from '@/features/bin-designer/utils/cutoutHierarchy';
import { fullNotice } from '@/features/bin-designer/utils/clippedNotice';
import {
  MAX_LID_CUTOUTS,
  MAX_RAISED_SHAPES,
  RAISED_SHAPE_KINDS,
  type Cutout,
} from '@/features/bin-designer/types';
import { cutoutInterior, cutoutTaperBand } from '@/shared/utils/binDimensions';
import { lidCutoutHostFace, lidCutoutWindow } from '@/shared/utils/lidCutoutPlan';
import { useCutoutInteraction } from '../panel/CutoutsSection/useCutoutInteraction';
import { useSpacingRule } from '../panel/CutoutsSection/useSpacingRule';
import {
  getOffBoardCutoutIds,
  centerOffBoardCutouts,
  clampOffBoardCutouts,
} from '../panel/CutoutsSection/offBoardCutouts';
import { computeGrowToFit } from '../panel/CutoutsSection/growBinToFit';
import { cutoutDepthShortfall } from '../panel/CutoutsSection/cutoutDepthShortfall';
import { cutoutDepthFrame, isThroughCut, maxPocketDepthMm } from '@/shared/utils/cutoutDepth';
import { raisedShapeMaxHeightMm } from '@/shared/utils/raisedShapes';
import { CutoutCanvas3D } from '../panel/CutoutsSection/renderer';
import { WorkspaceHeader } from './WorkspaceHeader';
import { CutoutShapeToolbar } from '../panel/CutoutsSection/CutoutShapeToolbar';
import { useSvgImport } from '../panel/CutoutsSection/svgImport';
import { useSvgExport } from '../panel/CutoutsSection/svgExport';
import { useStlImport, StlImportDialog } from '../panel/CutoutsSection/stlImport';
import { ScanToolDialog } from '../panel/CutoutsSection/scanImport';
import { ToolSetDialog } from '../panel/CutoutsSection/toolSets/ToolSetDialog';
import { groupDisplayNames } from '../panel/CutoutsSection/toolSets/toolSetName';
import { ToolThicknessPrompt } from '../panel/CutoutsSection/ToolThicknessPrompt';
import { useAddFingerAccess } from '../panel/CutoutsSection/useAddFingerAccess';
import type { RulerMeasurement } from '../panel/CutoutsSection/handlers/rulerHandler';
import { drawnSplit } from '@/shared/utils/cutoutSplit';
import { usePocketChecks } from '../panel/CutoutsSection/usePocketChecks';
import { InspectorDock } from './InspectorDock';
import { useCutoutLibraryWorkspace } from '../CutoutLibrary/useCutoutLibraryWorkspace';
import { ShapeList } from './ShapeList';
import type { FitCue } from '../panel/CutoutsSection/cutoutSectionVisibility';
import { showsEmptyBoardHint } from '../panel/CutoutsSection/cutoutSectionVisibility';
import { applyFlattenArray, applyFlattenGroupArray } from '../panel/CutoutsSection/cutoutHelpers';
import { CutoutContextMenu } from '../panel/CutoutsSection/CutoutContextMenu';
import { TopRuler, LeftRuler, RulerCorner } from './Rulers';
import { CutoutQuickstartOverlay } from './CutoutQuickstartOverlay';
import { RepeatSuggestion } from './RepeatSuggestion';
import { useRepeatSuggestion, applyRepeatMerge } from '../../hooks/useRepeatSuggestion';
import { detectRepeatPattern, type RepeatDetection } from '@/shared/utils/cutoutRepeatDetect';
import { arrayInstanceCount, canArray } from '@/shared/utils/cutoutArray';
import { clampedDefaultConfig } from '../panel/CutoutsSection/repeatPresets';
import { trackEvent } from '@/shared/analytics/posthog';
import { useToastStore } from '@/core/store/toast';
import { CutoutEmptyState } from '../panel/CutoutsSection/CutoutEmptyState';
import { useCutoutQuickstart } from '../../hooks/useCutoutQuickstart';
import { useGroupLevel } from '../../hooks/useGroupLevel';
import { useConvertMeshToOutline } from '@/features/bin-designer/hooks/useConvertMeshToOutline';
import { useTranslation } from '@/i18n';
import { useLoadedMeshAssets } from '@/shared/hooks/useMeshOutlines';
import { useCutoutWorkspaceCamera } from './useCutoutWorkspaceCamera';
import { useCutoutWorkspacePointer } from './useCutoutWorkspacePointer';
import { useGhostPocketMarks } from './useGhostPocketMarks';
import { usePhotoDropAndPaste, type PhotoArrival } from './usePhotoDropAndPaste';
import { ScanToolIcon } from '@/design-system/Icon';
import { buildCutoutContextActions } from './cutoutWorkspaceContextActions';
import type { PointTool } from './CutoutPointControls';
import { countPointEdit, pointKindUpdate } from '../panel/CutoutsSection/handlers';
import { ringsOf, selectedIndices } from '../panel/CutoutsSection/handlers/pathEditHandler';
import { normalizeSelection } from '../panel/CutoutsSection/handlers/pointEdits';

export function CutoutWorkspace() {
  const {
    params,
    addCutout,
    startTransaction,
    commitTransaction,
    updateCutout,
    removeCutout,
    clearCutouts,
    setGroupOp,
    updateCutoutsBatch,
    removeCutoutsBatch,
    reorderCutouts,
    moveCutoutsAbove,
    setCutoutProperty,
    reparentCutouts,
    moveUnitsIntoGroup,
    setCutoutGroupName,
    undo,
    redo,
    canUndo,
    canRedo,
    lockCutouts,
    unlockCutouts,
    halfGridMode,
    setParams,
    cutoutTarget,
  } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      addCutout: s.addCutout,
      startTransaction: s.startTransaction,
      commitTransaction: s.commitTransaction,
      updateCutout: s.updateCutout,
      removeCutout: s.removeCutout,
      clearCutouts: s.clearCutouts,
      setGroupOp: s.setGroupOp,
      updateCutoutsBatch: s.updateCutoutsBatch,
      removeCutoutsBatch: s.removeCutoutsBatch,
      reorderCutouts: s.reorderCutouts,
      moveCutoutsAbove: s.moveCutoutsAbove,
      setCutoutProperty: s.setCutoutProperty,
      reparentCutouts: s.reparentCutouts,
      moveUnitsIntoGroup: s.moveUnitsIntoGroup,
      setCutoutGroupName: s.setCutoutGroupName,
      undo: s.undo,
      redo: s.redo,
      canUndo: s.history.past.length > 0,
      canRedo: s.history.future.length > 0,
      lockCutouts: s.lockCutouts,
      unlockCutouts: s.unlockCutouts,
      halfGridMode: s.ui.halfGridMode,
      setParams: s.setParams,
      cutoutTarget: s.ui.cutoutTarget,
    }))
  );

  // Which part is being drawn on. The store actions already follow this (see
  // `cutoutOwner`), so everything below is about the BOARD: which array to draw,
  // how big it is, and what a depth means on it.
  const isLid = cutoutTarget === 'lid';
  const isRaised = cutoutTarget === 'raised';
  // Scans, imports, finger cuts, splits and the pocket checks all describe a
  // pocket in the bin body, so only the bin's own board offers them.
  const onBin = cutoutTarget === 'bin';
  const lidWindow = useMemo(() => (isLid ? lidCutoutWindow(params) : null), [isLid, params]);
  const lidHost = useMemo(() => (isLid ? lidCutoutHostFace(params) : null), [isLid, params]);

  // Memoized because `lid.cutouts` is absent rather than empty on a lid with no
  // holes, and a fresh `[]` each render would invalidate every memo below it.
  const cutouts = useMemo(
    () => (isLid ? params.lid.cutouts : isRaised ? params.raisedShapes : params.cutouts) ?? [],
    [isLid, isRaised, params.lid.cutouts, params.raisedShapes, params.cutouts]
  );
  // The depth ceiling and the shortfall warning measure from the fill surface,
  // not the wall top. A lid host bores its plate through.
  const maxCutDepth =
    lidHost?.thickness ?? (isRaised ? raisedShapeMaxHeightMm(params) : maxPocketDepthMm(params));
  // Cutouts live on the interior floor, which grows outward with overhang — use
  // the overhang-expanded interior so cutouts can be placed/centered over that
  // extra floor and land where the generator puts them.
  const interior = cutoutInterior(params);
  // The lid's board is its mating-cavity window, which is neither the bin's
  // interior nor the lid's outer plate. A null window means a gate refused the
  // lid cutouts entirely; fall back to the interior so the canvas still has a
  // finite extent rather than collapsing to zero mid-render.
  const binWidth = lidWindow?.spanW ?? interior.innerW;
  const binDepth = lidWindow?.spanD ?? interior.innerD;
  // Both are bin-interior concepts. A lid cutout goes clean through a flat plate:
  // there is no tapered wall to clip against, and a polygon lid never reaches the
  // editor because `lidCutoutsAllowed` refuses one.
  const taperBand = isLid ? null : cutoutTaperBand(params);
  const depthFrame = useMemo(() => (onBin ? cutoutDepthFrame(params) : undefined), [onBin, params]);
  const boardMask = isLid ? undefined : params.cellMask;
  // On the lid, put the bin's interior on screen as a dashed underlay. The two
  // frames are deliberately separate (a shared origin would be one more
  // relationship to keep true), so this is what makes "put the slot over the
  // contents" something the user can see rather than compute. Both rectangles are
  // centred on their own part, so no rebasing is needed.
  const binInteriorReference = useMemo(
    () => (isLid ? { width: interior.innerW, depth: interior.innerD } : null),
    [isLid, interior.innerW, interior.innerD]
  );
  // See CutoutEditor for rationale — separate X/Y cell sizes keep validator and
  // polygon rendering aligned for non-square bins. Memoized so the off-board
  // hooks below keep a stable dependency across renders.
  const maskCellSize = useMemo(
    () =>
      boardMask
        ? { cellMmX: binWidth / boardMask.cols, cellMmY: binDepth / boardMask.rows }
        : undefined,
    [boardMask, binWidth, binDepth]
  );

  // What the generator will actually cut on. Resizing the bin can strand cutouts
  // past the new (smaller) footprint (they are stored in absolute mm and never
  // auto-rescaled); on the lid, the window is rounded and a retention magnet's
  // boss is a hole the cut must leave intact. Both are the same question, so
  // both feed one flagged set, one banner and one clamp.
  const meshAssets = useLoadedMeshAssets(params.meshAssets);
  const ghostMarks = useGhostPocketMarks(cutoutTarget, cutouts, meshAssets);
  const cutoutBoard = useMemo(
    () => ({
      width: binWidth,
      depth: binDepth,
      mask: boardMask,
      cellSize: maskCellSize,
      lidWindow: lidWindow ?? undefined,
      meshAssets,
    }),
    [binWidth, binDepth, boardMask, maskCellSize, lidWindow, meshAssets]
  );
  const spacing = useSpacingRule(params, cutoutBoard, !onBin);

  const offBoardIds = useMemo(
    () => getOffBoardCutoutIds(cutouts, cutoutBoard),
    [cutouts, cutoutBoard]
  );

  // Cutouts the generator will cut shallower than their requested depth (a
  // stored depth outliving a shrunken bin, or a lean sliding the pocket into
  // a wall or the floor). Hidden cutouts are not cut at all, so they cannot
  // fall short. Through-cut lid holes have no depth to miss.
  const depthShortfallCount = useMemo(() => {
    if (!onBin) return 0;
    let count = 0;
    for (const c of cutouts) {
      if (c.hidden === true || isThroughCut(c, params)) continue;
      if (cutoutDepthShortfall(c, binWidth, binDepth, maxCutDepth)) count++;
    }
    return count;
  }, [onBin, cutouts, params, binWidth, binDepth, maxCutDepth]);

  const t = useTranslation();
  const { triggerImport: triggerSvgImport } = useSvgImport();
  const stlImport = useStlImport();
  const scanDialogSource = useDesignerStore((s) => s.ui.scanDialogSource);
  const toolSetDialog = useDesignerStore((s) => s.ui.toolSetDialog);
  const openToolSetDialog = useDesignerStore((s) => s.openToolSetDialog);
  const closeToolSetDialog = useDesignerStore((s) => s.closeToolSetDialog);
  const openScanDialog = useDesignerStore((s) => s.openScanDialog);
  const closeScanDialog = useDesignerStore((s) => s.closeScanDialog);
  const [droppedPhoto, setDroppedPhoto] = useState<File | null>(null);
  const takePhoto = useCallback(
    (file: File, how: PhotoArrival) => {
      setDroppedPhoto(file);
      openScanDialog(how);
    },
    [openScanDialog]
  );
  const handleScanDialogClose = useCallback(() => {
    closeScanDialog();
    setDroppedPhoto(null);
  }, [closeScanDialog]);

  // Mirrors the dock's own collapsed state (which it persists) so the canvas
  // knows whether the inspector is there to hold the repeat suggestion.
  const [dockCollapsed, setDockCollapsed] = useState(() =>
    loadPanelCollapsed('gridfinity-cutout-inspector')
  );

  // Quickstart overlay state
  const { quickstartSeen, markQuickstartSeen } = useCutoutQuickstart();
  const [overlayForcedVisible, setOverlayForcedVisible] = useState(false);
  // Held back while the scan dialog is up, so opening straight into a scan
  // shows one overlay at a time; the card follows once the dialog closes.
  const showQuickstart = (!quickstartSeen || overlayForcedVisible) && scanDialogSource === null;

  const handleDismissQuickstart = useCallback(() => {
    markQuickstartSeen();
    setOverlayForcedVisible(false);
  }, [markQuickstartSeen]);

  const handleShowHelp = useCallback(() => {
    setOverlayForcedVisible(true);
  }, []);

  // Camera + container (zoom/pan/wheel + ResizeObserver)
  const {
    canvasContainerRef,
    containerSize,
    canvasWidth,
    canvasHeight,
    zoom,
    cameraCenter,
    setCameraCenter,
    zoomPercent,
    zoomIn,
    zoomOut,
    fitToView,
    handleWheel,
  } = useCutoutWorkspaceCamera(binWidth, binDepth);
  // Off while a scan dialog is up, so a paste inside it stays its own.
  const photoDrop = usePhotoDropAndPaste(
    onBin && scanDialogSource === null,
    takePhoto,
    canvasContainerRef
  );

  // Ruler sync: scale=1 for WebGL (world units = mm), zoom from camera
  const scale = 1;
  const rulerPanX = -(cameraCenter.x - canvasWidth / (2 * zoom));
  const rulerPanY = cameraCenter.y + canvasHeight / (2 * zoom) - binDepth;

  const [gridSize, setGridSize] = useState(0.5);
  const [fitCue, setFitCue] = useState<FitCue>(null);
  const mergeCutoutsIntoArray = useDesignerStore((s) => s.mergeCutoutsIntoArray);
  const setCutoutSplit = useDesignerStore((s) => s.setCutoutSplit);
  const addToast = useToastStore((s) => s.addToast);
  const { groupContext, handleGroup, handleUngroup } = useGroupLevel({
    cutouts,
    transaction: { start: startTransaction, commit: commitTransaction },
  });

  const makeRepeatRef = useRef<() => void>(() => {});

  const handleSplitLine = useCallback(
    (id: string, line: RulerMeasurement) => {
      const cutout = cutouts.find((c) => c.id === id);
      if (!cutout) return;
      const split = drawnSplit(
        cutout,
        { x: line.startX, y: line.startY },
        { x: line.endX, y: line.endY }
      );
      if (typeof split === 'string') {
        addToast(t(`binDesigner.cutouts.split.problem.${split}`), 'error');
        return;
      }
      setCutoutSplit(id, split);
    },
    [cutouts, addToast, t, setCutoutSplit]
  );

  const handleFlattenGroupArray = useCallback(
    (id: string) => {
      const member = cutouts.find((c) => c.id === id);
      // Read the config off the same unit the flatten will act on. Matching on
      // `groupId` finds the first loose cutout with a repeat ANYWHERE once the
      // member is a container's loose child, whose groupId is null.
      const tag = member ? unitTag(member, groupContext) : null;
      const config =
        tag === null
          ? undefined
          : cutouts.find((c) => unitTag(c, groupContext) === tag && c.array !== undefined)?.array;
      const capacity = remainingCutoutCapacity(cutoutTarget, params);
      const outcome = applyFlattenGroupArray(
        id,
        cutouts,
        updateCutout,
        addCutout,
        capacity,
        { start: startTransaction, commit: commitTransaction },
        groupContext
      );
      if (outcome === 'no-room') {
        addToast(
          cutoutTarget === 'raised'
            ? t('toast.raisedFlattenNoRoom', { max: MAX_RAISED_SHAPES })
            : t('toast.flattenNoRoom', { max: MAX_LID_CUTOUTS }),
          'error'
        );
        return;
      }
      if (outcome === 'flattened' && config) {
        trackEvent('cutout_repeat_flattened', {
          mode: config.mode,
          instances: arrayInstanceCount(config),
        });
      }
    },
    [
      cutouts,
      groupContext,
      updateCutout,
      addCutout,
      cutoutTarget,
      params,
      addToast,
      t,
      startTransaction,
      commitTransaction,
    ]
  );

  const handleFlattenArray = useCallback(
    (id: string) => {
      const master = cutouts.find((c) => c.id === id);
      const capacity = remainingCutoutCapacity(cutoutTarget, params);
      const outcome = applyFlattenArray(id, cutouts, updateCutout, addCutout, capacity, {
        start: startTransaction,
        commit: commitTransaction,
      });
      if (outcome === 'no-room') {
        addToast(
          cutoutTarget === 'raised'
            ? t('toast.raisedFlattenNoRoom', { max: MAX_RAISED_SHAPES })
            : t('toast.flattenNoRoom', { max: MAX_LID_CUTOUTS }),
          'error'
        );
        return;
      }
      // Tracked after the fact: a declined flatten is not a flatten, and the
      // repeat it would have baked is still on the design.
      if (outcome === 'flattened' && master?.array) {
        trackEvent('cutout_repeat_flattened', {
          mode: master.array.mode,
          instances: arrayInstanceCount(master.array),
        });
      }
    },
    [
      cutouts,
      updateCutout,
      addCutout,
      cutoutTarget,
      params,
      addToast,
      t,
      startTransaction,
      commitTransaction,
    ]
  );

  const handleMergeIntoRepeat = useCallback(
    (detection: RepeatDetection) =>
      applyRepeatMerge(detection, { mergeCutoutsIntoArray, addToast, t }, 'context_menu'),
    [mergeCutoutsIntoArray, addToast, t]
  );

  // Grow-to-fit companion to the clamp: a typed W/H past the board is kept
  // rather than truncated, so the warning offers to move the board to
  // the cutouts as well as the cutouts to the board. `null` = growing can't
  // clear the warning, and the action is hidden rather than half-applied.
  // Not offered on the lid: `computeGrowToFit` measures candidates against
  // `cutoutInterior`, which is ~6.7mm per axis wider than the lid's window, so it
  // would either hide a fix that would have worked or resize the bin and leave the
  // warning standing. `undefined` rather than `null` there, because the two say
  // different things to the banner: `null` is "growing was considered and cannot
  // clear this", which prints "the bin can't grow far enough". Growing is not the
  // mechanism at all on a lid — a shape sitting on a magnet boss is not short of
  // room — so the line would be a false explanation.
  const growTarget = useMemo(
    () => (onBin ? computeGrowToFit(params, cutouts, halfGridMode) : undefined),
    [onBin, params, cutouts, halfGridMode]
  );

  const handleGrowToFit = useCallback(() => {
    if (!growTarget) return;
    // One setParams, so growing both axes is a single undo step.
    setParams({ width: growTarget.width, depth: growTarget.depth });
  }, [growTarget, setParams]);

  // Computed once and shared by the button's visibility and its click, so the
  // two can't disagree and the mask scan in the clamp isn't run twice. Hidden
  // rather than inert: when the clamp can fix nothing (an oversized path or
  // mesh, no valid mask/lid placement) a visible button would click without
  // effect and read as broken.
  const offBoardUpdates = useMemo(
    () =>
      offBoardIds.size > 0
        ? clampOffBoardCutouts(cutouts, cutoutBoard, offBoardIds)
        : new Map<string, Partial<Cutout>>(),
    [offBoardIds, cutouts, cutoutBoard]
  );

  const handleClampOffBoard = useCallback(() => {
    if (offBoardUpdates.size > 0) updateCutoutsBatch(offBoardUpdates);
  }, [offBoardUpdates, updateCutoutsBatch]);

  // Same shape of contract as the clamp above: empty means centering cannot
  // clear the warning, and the action is hidden rather than offered inert.
  const centerUpdates = useMemo(
    () =>
      offBoardIds.size > 0
        ? centerOffBoardCutouts(cutouts, cutoutBoard, offBoardIds)
        : new Map<string, Partial<Cutout>>(),
    [offBoardIds, cutouts, cutoutBoard]
  );

  const handleCenterOffBoard = useCallback(() => {
    if (centerUpdates.size > 0) updateCutoutsBatch(centerUpdates);
  }, [centerUpdates, updateCutoutsBatch]);

  const {
    mode,
    setMode,
    selection,
    selectCutout,
    selectIds,
    openCutout,
    deselectAll,
    selectAll,
    deleteSelected,
    canDelete,
    preview,
    drawingPreview,
    pathDrawingPreview,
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
    segmentHover,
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
    rulerMeasurement,
    zoomRef,
    undoWithToast,
    redoWithToast,
  } = useCutoutInteraction({
    cutouts,
    onUpdate: updateCutout,
    onRemove: removeCutout,
    onAdd: addCutout,
    onAddRefused: () => addToast(fullNotice(t, cutoutTarget), 'error'),
    transaction: { start: startTransaction, commit: commitTransaction },
    onGroup: handleGroup,
    onUngroup: handleUngroup,
    // Via a ref because the handler needs `selection`, which this hook returns.
    onMakeRepeat: () => makeRepeatRef.current(),
    onUpdateBatch: updateCutoutsBatch,
    onRemoveBatch: removeCutoutsBatch,
    onUndo: undo,
    onRedo: redo,
    canUndo,
    canRedo,
    onLock: lockCutouts,
    onUnlock: unlockCutouts,
    onSplitLine: handleSplitLine,
    onImportSvg: triggerSvgImport,
    // Matches the toolbar: an STL lands in the bin's array, never the lid's.
    onImportStl: onBin ? stlImport.triggerImport : undefined,
    shapes: isRaised ? RAISED_SHAPE_KINDS : undefined,
    scope: canvasContainerRef,
    binWidth,
    binDepth,
    gridSize,
    cellMask: boardMask,
    maskCellSize,
    meshAssets,
    spacing,
  });

  const splitDrawingId =
    (mode.type === 'ruler-ready' || mode.type === 'measuring') && mode.splitId !== undefined
      ? mode.splitId
      : null;
  // The line is drawn for the pocket the inspector shows; picking another shape
  // in the list must not leave the tool armed for the old one.
  useEffect(() => {
    if (splitDrawingId !== null && !selection.has(splitDrawingId)) setMode({ type: 'idle' });
  }, [splitDrawingId, selection, setMode]);
  const splitTool = useMemo(
    () =>
      onBin
        ? {
            drawingId: splitDrawingId,
            onDraw: (id: string) =>
              setMode(
                splitDrawingId === id ? { type: 'idle' } : { type: 'ruler-ready', splitId: id }
              ),
            onChange: setCutoutSplit,
          }
        : undefined,
    [onBin, splitDrawingId, setMode, setCutoutSplit]
  );

  const pointTool = useMemo((): PointTool => {
    const editing = mode.type === 'vertex-editing' ? mode : null;
    const editCutout = editing ? cutouts.find((c) => c.id === editing.cutoutId) : undefined;
    const length = editing && editCutout ? (ringsOf(editCutout).at(editing.ring)?.length ?? 0) : 0;
    return {
      editingId: editing?.cutoutId ?? null,
      selectedCount: editing ? normalizeSelection(selectedIndices(editing), length).length : 0,
      onEdit: enterVertexEditing,
      onDone: () => setMode({ type: 'idle' }),
      onKind: (kind) => {
        if (!editing || !editCutout) return;
        const update = pointKindUpdate(editing, editCutout, kind);
        if (!update) return;
        updateCutout(editCutout.id, update);
        countPointEdit('kind');
      },
    };
  }, [mode, cutouts, enterVertexEditing, setMode, updateCutout]);

  const handleAddFingerAccess = useAddFingerAccess(cutouts, cutoutBoard, maxCutDepth, selectIds);
  const pocketChecks = usePocketChecks(
    cutouts,
    params,
    cutoutBoard,
    onBin,
    selectIds,
    updateCutout
  );

  /**
   * Select a shape-list row, moving the editor into that row's branch first.
   *
   * Without the context move the list and the canvas disagree: the list shows a
   * nested row selected while every arrange operation still treats its
   * outermost ancestor as the unit, so aligning "these two subgroups" would
   * slide the whole assembly instead.
   */
  const handleSelectRow = useCallback(
    (ids: readonly string[], additive: boolean, context: readonly string[]) => {
      useCutoutSelection.getState().setGroupContext(context);
      selectIds(ids, additive);
    },
    [selectIds]
  );

  // Pointer handlers + marquee + pan + Space-to-pan + cursor world pos
  const {
    marquee,
    spaceHeld,
    cursorWorldPos,
    handleBackgroundPointerDown,
    handleCanvasPointerMove,
    handleCanvasPointerUp,
  } = useCutoutWorkspacePointer({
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
  });

  const groupNames = useMemo(
    () => groupDisplayNames(params.cutoutGroupNames, params.cutoutToolSets, t),
    [params.cutoutGroupNames, params.cutoutToolSets, t]
  );

  const library = useCutoutLibraryWorkspace({
    cutouts,
    selection,
    groupNames,
    meshAssets: params.meshAssets,
    maxCutDepth,
    target: cutoutTarget,
    binWidth,
    binDepth,
    grid: snapEnabled ? gridSize : null,
    selectIds,
    panHeld: spaceHeld,
    onBoardPress: handleBackgroundPointerDown,
  });

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      openContextMenu(e.clientX, e.clientY);
    },
    [openContextMenu]
  );

  // Ctrl+Shift+D. One cutout means "repeat this"; a detected pattern means
  // "these are already a repeat, make it one". Both readings of the same
  // intent, so the binding does not change meaning with the selection.
  const handleMakeRepeat = useCallback(() => {
    const selected = cutouts.filter((c) => selection.has(c.id));
    if (selected.length === 1) {
      const cutout = selected[0];
      if (!canArray(cutout) || cutout.array) return;
      const config = clampedDefaultConfig(cutout, binWidth, binDepth);
      if (!config) return;
      updateCutout(cutout.id, { array: config });
      trackEvent('cutout_repeat_created', {
        source: 'shortcut',
        mode: config.mode,
        instances: arrayInstanceCount(config),
      });
      return;
    }
    const detection = detectRepeatPattern(selected, binWidth, binDepth);
    if (detection) {
      applyRepeatMerge(detection, { mergeCutoutsIntoArray, addToast, t }, 'shortcut');
    }
  }, [cutouts, selection, binWidth, binDepth, updateCutout, mergeCutoutsIntoArray, addToast, t]);

  useEffect(() => {
    makeRepeatRef.current = handleMakeRepeat;
  }, [handleMakeRepeat]);

  // Only enabled while the dock is closed: the inspector carries the row
  // otherwise, and a hidden instance would still record an impression.
  const repeatSuggestion = useRepeatSuggestion(
    cutouts,
    selection,
    binWidth,
    binDepth,
    'canvas',
    dockCollapsed
  );

  const isInteracting =
    mode.type === 'dragging' ||
    mode.type === 'resizing' ||
    mode.type === 'rotating' ||
    mode.type === 'group-rotating' ||
    mode.type === 'group-scaling';

  const { exportCutoutsAsSvg } = useSvgExport();
  const exportSelectedAsSvg = useCallback(() => {
    void exportCutoutsAsSvg(cutouts.filter((c) => selection.has(c.id)));
  }, [exportCutoutsAsSvg, cutouts, selection]);

  const convertToOutline = useConvertMeshToOutline();
  const contextMenuActions = useMemo(
    () =>
      buildCutoutContextActions({
        selection,
        clipboard,
        cutouts,
        binWidth,
        binDepth,
        copySelected,
        duplicateSelected,
        deleteSelected,
        canDelete,
        exportSelectedAsSvg,
        pasteFromClipboard,
        selectAll,
        updateCutout,
        updateCutoutsBatch,
        lockCutouts,
        unlockCutouts,
        onGroup: handleGroup,
        groupContext,
        ungroupCutouts: handleUngroup,
        setGroupOp,
        reorderCutouts,
        flattenArray: handleFlattenArray,
        mergeIntoRepeat: handleMergeIntoRepeat,
        editPoints: enterVertexEditing,
        convertToOutline: (id) => void convertToOutline(id),
        saveToLibrary: library.openSave,
        t,
      }),
    [
      selection,
      clipboard,
      cutouts,
      handleMergeIntoRepeat,
      copySelected,
      duplicateSelected,
      deleteSelected,
      canDelete,
      exportSelectedAsSvg,
      pasteFromClipboard,
      selectAll,
      updateCutout,
      updateCutoutsBatch,
      binWidth,
      binDepth,
      lockCutouts,
      unlockCutouts,
      handleGroup,
      groupContext,
      handleUngroup,
      setGroupOp,
      reorderCutouts,
      handleFlattenArray,
      enterVertexEditing,
      convertToOutline,
      library.openSave,
      t,
    ]
  );

  return (
    <div className="relative flex h-full flex-col bg-surface-secondary select-none">
      <WorkspaceHeader
        zoomPercent={zoomPercent}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onFitToView={fitToView}
        onUndo={undoWithToast}
        onRedo={redoWithToast}
        canUndo={canUndo}
        canRedo={canRedo}
        cursorWorldPos={cursorWorldPos}
        cutouts={cutouts}
        selection={selection}
        binWidth={binWidth}
        binDepth={binDepth}
        onUpdateBatch={updateCutoutsBatch}
        onDelete={canDelete ? deleteSelected : undefined}
        onDuplicate={duplicateSelected}
        onGroup={handleGroup}
        onUngroup={handleUngroup}
        onSetGroupOp={setGroupOp}
        onReorder={reorderCutouts}
        onClearAll={clearCutouts}
        disabled={isInteracting}
        onShowHelp={isRaised ? undefined : handleShowHelp}
        onScanTool={onBin ? () => openScanDialog('header') : undefined}
        title={isRaised ? t('binDesigner.raisedShapes.title') : undefined}
        raised={isRaised}
      />

      <div className="flex flex-1 overflow-hidden">
        {/* Left: Toolbar */}
        <div className="flex w-11 flex-shrink-0 flex-col border-r border-stroke-subtle bg-surface-secondary">
          <div className="p-1.5">
            <CutoutShapeToolbar
              mode={mode}
              onSelectShape={setMode}
              snapEnabled={snapEnabled}
              onSnapToggle={setSnapEnabled}
              gridSize={gridSize}
              onGridSizeChange={setGridSize}
              vertical
              onImportSvg={triggerSvgImport}
              // Both land via `addMeshCutout`, which is pinned to the BIN's array
              // (a lid cutout can never be a mesh imprint). Offered on the lid
              // board they would report success and add the shape to a part the
              // canvas is not showing.
              onImportStl={onBin ? stlImport.triggerImport : undefined}
              onScanTool={onBin ? () => openScanDialog('toolbar') : undefined}
              onToolSet={onBin ? () => openToolSetDialog(null) : undefined}
              shapes={isRaised ? RAISED_SHAPE_KINDS : undefined}
            />
          </div>
        </div>

        <ScanToolDialog
          open={scanDialogSource !== null && onBin}
          source={scanDialogSource ?? 'toolbar'}
          onClose={handleScanDialogClose}
          photo={droppedPhoto}
          onPhotoDone={() => setDroppedPhoto(null)}
        />

        {toolSetDialog && onBin && (
          <ToolSetDialog setId={toolSetDialog.setId} onClose={closeToolSetDialog} />
        )}

        <StlImportDialog
          pending={stlImport.pending}
          importing={stlImport.importing}
          placing={stlImport.placing}
          onRotate={stlImport.setAxisRotation}
          onPlace={stlImport.place}
          onCancel={stlImport.cancel}
        />

        {/* Center: Rulers + Canvas */}
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Top ruler row */}
          <div className="flex flex-shrink-0">
            <RulerCorner onDoubleClick={fitToView} />
            <TopRuler
              extent={binWidth}
              scale={scale}
              zoom={zoom}
              panOffset={rulerPanX}
              length={containerSize.width}
            />
          </div>
          {/* Left ruler + canvas row */}
          <div className="flex flex-1 overflow-hidden">
            <LeftRuler
              extent={binDepth}
              scale={scale}
              zoom={zoom}
              panOffset={rulerPanY}
              length={containerSize.height}
            />
            <div
              ref={canvasContainerRef}
              className={`relative flex-1 overflow-hidden bg-surface ${spaceHeld ? 'cursor-grab' : ''}`}
              onWheel={handleWheel}
              onContextMenu={handleContextMenu}
              {...photoDrop.dropHandlers}
            >
              {photoDrop.dragging && (
                <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-accent/10">
                  <span className="flex items-center gap-2 rounded-md bg-surface px-3 py-2 text-sm font-medium text-content shadow">
                    <ScanToolIcon size="sm" className="text-accent" />
                    {t('binDesigner.cutouts.dropPhoto')}
                  </span>
                </div>
              )}
              {showsEmptyBoardHint(cutouts.length, mode) &&
                !photoDrop.dragging &&
                !library.placing && (
                  <CutoutEmptyState
                    variant="workspace"
                    onScanTool={onBin ? () => openScanDialog('empty_board') : undefined}
                    hint={isRaised ? t('binDesigner.raisedShapes.emptyHint') : undefined}
                  />
                )}
              <ToolThicknessPrompt placement="chip" onFocusTools={(ids) => selectIds(ids, false)} />
              <CutoutCanvas3D
                cutouts={cutouts}
                binWidth={binWidth}
                binDepth={binDepth}
                cellMask={boardMask}
                taperBand={taperBand}
                depthFrame={depthFrame}
                referenceOutline={binInteriorReference}
                lidWindow={lidWindow}
                canvasWidth={canvasWidth}
                canvasHeight={canvasHeight}
                selection={selection}
                offBoardIds={offBoardIds}
                issueInstanceIds={pocketChecks.issueInstanceIds}
                preview={preview}
                fitCue={fitCue}
                mode={mode}
                drawingPreview={drawingPreview}
                pathDrawingPreview={pathDrawingPreview}
                activeGuides={activeGuides}
                marquee={marquee}
                onBackgroundPointerDown={handleBackgroundPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onSelectCutout={selectCutout}
                onDoubleClickCutout={openCutout}
                onDragStart={startDrag}
                onLabelDragStart={startLabelDrag}
                onResizeStart={startResize}
                onRotateStart={startRotation}
                onGroupRotateStart={startGroupRotation}
                onGroupScaleStart={startGroupScale}
                segmentHover={segmentHover}
                onPathDrawingVertexDown={onPathDrawingVertexDown}
                onVertexPointDown={handleVertexPointDown}
                onVertexHandleDown={handleVertexHandleDown}
                onVertexTransformDown={handleVertexTransformDown}
                externalZoom={zoom}
                externalCameraCenter={cameraCenter}
                rulerMeasurement={rulerMeasurement}
                zoomRef={zoomRef}
                sceneOverlay={library.sceneOverlay}
                ghostMarks={ghostMarks}
                board={cutoutTarget}
              />
              {library.hint}
            </div>
          </div>
        </div>

        {/* Right: docked properties inspector */}
        <InspectorDock
          shapeList={
            <ShapeList
              cutouts={cutouts}
              groupNames={groupNames}
              selection={selection}
              onSelect={handleSelectRow}
              onSetProperty={setCutoutProperty}
              onMoveAbove={moveCutoutsAbove}
              onReparent={reparentCutouts}
              onMoveUnits={moveUnitsIntoGroup}
              onRenameGroup={setCutoutGroupName}
            />
          }
          library={library.panel}
          cutouts={cutouts}
          selection={selection}
          preview={preview}
          binWidth={binWidth}
          binDepth={binDepth}
          maxCutDepth={maxCutDepth}
          throughOnly={isLid}
          raised={isRaised}
          onUpdate={updateCutout}
          onUpdateBatch={updateCutoutsBatch}
          disabled={isInteracting}
          onFitCue={setFitCue}
          onFlattenArray={handleFlattenArray}
          onAddFingerAccess={onBin ? handleAddFingerAccess : undefined}
          splitTool={splitTool}
          pointTool={pointTool}
          onFlattenGroupArray={handleFlattenGroupArray}
          offBoardCount={offBoardIds.size}
          onClampOffBoard={offBoardUpdates.size > 0 ? handleClampOffBoard : undefined}
          onCenterOffBoard={centerUpdates.size > 0 ? handleCenterOffBoard : undefined}
          depthShortfallCount={depthShortfallCount}
          pocketChecks={pocketChecks.view}
          growTarget={growTarget}
          onGrowToFit={handleGrowToFit}
          onDuplicate={duplicateSelected}
          onDelete={canDelete ? deleteSelected : undefined}
          onCollapsedChange={setDockCollapsed}
          board={{
            gridSize,
            onGridSizeChange: setGridSize,
            snapEnabled,
            onSnapToggle: setSnapEnabled,
          }}
        />
      </div>

      {/* Only while the dock is closed: the inspector already carries the row,
          and two copies of one offer reads as two offers. */}
      {dockCollapsed && repeatSuggestion && (
        <RepeatSuggestion suggestion={repeatSuggestion} placement="chip" disabled={isInteracting} />
      )}

      {/* The tour teaches pockets, so it waits for the bin's own board. */}
      {showQuickstart && !isRaised && (
        <CutoutQuickstartOverlay onDismiss={handleDismissQuickstart} showScan={onBin} />
      )}

      {library.dialogs}

      {contextMenu && (
        <CutoutContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          actions={contextMenuActions}
          onClose={closeContextMenu}
        />
      )}
    </div>
  );
}
