/**
 * Pointer move/up dispatcher for the cutout interaction state machine.
 *
 * `handlePointerMove` is a single switch over `mode.type` that routes the
 * event to the appropriate domain handler (drag, resize, rotate, draw, path,
 * vertex, ruler). `handlePointerUp` commits whatever transient state the
 * current mode produced — pending place / drag preview / drawing preview /
 * path / vertex edit / measurement.
 */

import { useCallback, useEffect, useRef } from 'react';
import type { Cutout, CutoutShape, PathPoint } from '@/features/bin-designer/types';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import type { CellMask } from '@/shared/utils/cellMask';
import {
  handlePendingPlaceMove,
  handleDragMove,
  handleResizeMove,
  handleRotateMove,
  handleGroupRotateMove,
  handleGroupScaleMove,
  handleDrawMove,
  handlePathDrawingPointerMove,
  handlePathDrawingPointerUp,
  handleVertexEditPointerMove,
  handleVertexEditPointerUp,
} from './handlers';
import type { PathDrawingPreviewState, SegmentHoverInfo } from './handlers';
import type { SpacingDrag, SpacingResize } from './handlers/types';
import { snapToNearestTarget, computeMeasurement } from './handlers/rulerHandler';
import type { RulerMeasurement, SnapModel } from './handlers/rulerHandler';
import { MIN_CUTOUT_SIZE, type AlignmentGuide } from './geometry';
import { cutoutFitsInMask, type MaskCellSize } from './maskFit';
import type { SpacingRule } from './spacingLimit';
import { createDefaultCutout, defaultPlaceSize } from './cutoutHelpers';
import { type InteractionMode, type PreviewMap } from './cutoutInteractionTypes';
import { generateUUID } from '@/shared/utils/uuid';
import { mapPathRings, translatePathPoints } from '@/features/bin-designer/utils/pathTransforms';

interface DrawingPreviewState {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly shape: CutoutShape;
  readonly rotation?: number;
}

interface UseCutoutPointerHandlersOptions {
  readonly mode: InteractionMode;
  readonly setMode: (next: InteractionMode) => void;
  readonly cutouts: readonly Cutout[];
  readonly preview: PreviewMap;
  readonly setPreview: (next: PreviewMap | ((prev: PreviewMap) => PreviewMap)) => void;
  readonly setActiveGuides: React.Dispatch<React.SetStateAction<AlignmentGuide[]>>;
  readonly drawingPreview: DrawingPreviewState | null;
  readonly setDrawingPreview: (next: DrawingPreviewState | null) => void;
  readonly setPathDrawingPreview: (next: PathDrawingPreviewState | null) => void;
  readonly setSegmentHover: (next: SegmentHoverInfo | null) => void;
  readonly setSelection: (next: ReadonlySet<string>) => void;
  readonly setRulerMeasurement: (next: RulerMeasurement | null) => void;
  readonly snap: (v: number) => number;
  /** The editor's snap switch, which also turns snapping onto shapes on and off. */
  readonly snapEnabled: boolean;
  readonly binWidth: number;
  readonly binDepth: number;
  readonly cellMask?: CellMask;
  readonly maskCellSize?: MaskCellSize;
  readonly meshAssets?: Readonly<Record<string, MeshAssetEntry>>;
  readonly spacing?: SpacingRule;
  readonly rulerSnapTargets: SnapModel;
  readonly zoomRef: React.RefObject<number>;
  readonly pastDeadZoneRef: React.RefObject<boolean>;
  readonly commitPath: (points: readonly PathPoint[]) => void;
  readonly onAdd: (cutout: Cutout) => boolean;
  readonly onAddRefused?: () => void;
  readonly onUpdate: (id: string, updates: Partial<Cutout>) => void;
  readonly onUpdateBatch?: (updates: ReadonlyMap<string, Partial<Cutout>>) => void;
  readonly onSplitLine?: (cutoutId: string, line: RulerMeasurement) => void;
}

/** A shorter drag reads as a click, which leaves the split tool waiting (mm). */
const MIN_SPLIT_LINE_MM = 1;

export interface CutoutPointerHandlers {
  readonly handlePointerMove: (
    mmX: number,
    mmY: number,
    shiftKey?: boolean,
    altKey?: boolean,
    noSnap?: boolean
  ) => void;
  readonly handlePointerUp: () => void;
}

export function useCutoutPointerHandlers(
  opts: UseCutoutPointerHandlersOptions
): CutoutPointerHandlers {
  const {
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
    snap: snapToGridSetting,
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
  } = opts;
  const lastLineRef = useRef<RulerMeasurement | null>(null);
  const spacingDragRef = useRef<SpacingDrag | null>(null);
  const spacingResizeRef = useRef<SpacingResize | null>(null);
  // A drag ended any way but pointer up (Escape, blur) must not be the line a
  // later click commits.
  useEffect(() => {
    if (mode.type !== 'measuring') lastLineRef.current = null;
  }, [mode.type]);

  const handlePointerMove = useCallback(
    (mmX: number, mmY: number, shiftKey?: boolean, altKey?: boolean, noSnap?: boolean) => {
      const event = { mmX, mmY, shiftKey, altKey, noSnap };
      const bounds = { binWidth, binDepth, cellMask, maskCellSize, meshAssets, spacing };
      const snap = noSnap === true ? (v: number) => v : snapToGridSetting;

      switch (mode.type) {
        case 'pending-place':
          handlePendingPlaceMove(mode, event, setMode);
          break;

        case 'dragging':
          handleDragMove(
            mode,
            event,
            cutouts,
            bounds,
            snap,
            pastDeadZoneRef,
            { setPreview, setActiveGuides },
            { zoom: zoomRef.current, snapToShapes: snapEnabled },
            spacingDragRef
          );
          break;

        case 'dragging-label': {
          // Free-nudge the label: new offset = start offset + cursor delta,
          // snapped to the grid. Lives in the cutout's `textOffset` preview so
          // the engraved label follows live (CutoutLabel3D reads the override).
          const dx = mmX - mode.startMmX;
          const dy = mmY - mode.startMmY;
          if (dx !== 0 || dy !== 0) pastDeadZoneRef.current = true;
          const x = snap(mode.startOffsetX + dx);
          const y = snap(mode.startOffsetY + dy);
          setPreview((prev) => {
            const next = new Map(prev);
            next.set(mode.cutoutId, { ...next.get(mode.cutoutId), textOffset: { x, y } });
            return next;
          });
          break;
        }

        case 'resizing':
          handleResizeMove(
            mode,
            event,
            cutouts,
            bounds,
            snap,
            pastDeadZoneRef,
            { setPreview, setActiveGuides },
            { zoom: zoomRef.current, snapToShapes: snapEnabled },
            spacingResizeRef
          );
          break;

        case 'rotating':
          handleRotateMove(mode, event, cutouts, bounds, pastDeadZoneRef, {
            setPreview,
          });
          break;

        case 'group-rotating':
          handleGroupRotateMove(mode, event, cutouts, bounds, pastDeadZoneRef, {
            setPreview,
          });
          break;

        case 'group-scaling':
          handleGroupScaleMove(mode, event, cutouts, bounds, pastDeadZoneRef, {
            setPreview,
          });
          break;

        case 'drawing':
          handleDrawMove(mode, event, bounds, snap, {
            setDrawingPreview,
          });
          break;

        case 'path-drawing':
          handlePathDrawingPointerMove(mode, event, bounds, snap, {
            setMode,
            setPathDrawingPreview,
            commitPath,
          });
          break;

        case 'vertex-editing': {
          const editCutout = cutouts.find((c) => c.id === mode.cutoutId);
          if (editCutout) {
            handleVertexEditPointerMove(mode, event, editCutout, bounds, snap, {
              setPreview,
              setSegmentHover,
              setMode,
            });
          }
          break;
        }

        case 'measuring': {
          const snapped = snapToNearestTarget(mmX, mmY, rulerSnapTargets, zoomRef.current);
          const line = computeMeasurement(mode.startX, mode.startY, snapped.x, snapped.y);
          lastLineRef.current = line;
          setRulerMeasurement(line);
          break;
        }

        case 'idle':
        case 'marquee':
        case 'placing':
        case 'ruler-ready':
          break;
      }
    },
    [
      mode,
      cutouts,
      binWidth,
      binDepth,
      cellMask,
      maskCellSize,
      meshAssets,
      spacing,
      snapToGridSetting,
      snapEnabled,
      commitPath,
      rulerSnapTargets,
      zoomRef,
      pastDeadZoneRef,
      setMode,
      setPreview,
      setActiveGuides,
      setDrawingPreview,
      setPathDrawingPreview,
      setSegmentHover,
      setRulerMeasurement,
    ]
  );

  /** Click-to-place: create a default-sized shape centered at the click position. */
  const commitPendingPlace = useCallback(
    (placeMode: Extract<InteractionMode, { type: 'pending-place' }>) => {
      const { width: defaultW, depth: defaultD } = defaultPlaceSize(placeMode.shape);
      const x = Math.max(
        0,
        Math.min(snapToGridSetting(placeMode.startMmX - defaultW / 2), binWidth - defaultW)
      );
      const y = Math.max(
        0,
        Math.min(snapToGridSetting(placeMode.startMmY - defaultD / 2), binDepth - defaultD)
      );

      const newId = generateUUID();
      const created = createDefaultCutout(newId, placeMode.shape, x, y, defaultW, defaultD);

      // Polygon mask: reject click-to-place inside an unfilled notch, testing
      // the shape's outline rather than its bounding box.
      if (
        cellMask &&
        maskCellSize &&
        !cutoutFitsInMask(created, cellMask, maskCellSize, meshAssets)
      ) {
        setMode({ type: 'idle' });
        return;
      }

      if (onAdd(created)) setSelection(new Set([newId]));
      else onAddRefused?.();
      setMode({ type: 'idle' });
    },
    [
      snapToGridSetting,
      binWidth,
      binDepth,
      cellMask,
      maskCellSize,
      meshAssets,
      onAdd,
      onAddRefused,
      setSelection,
      setMode,
    ]
  );

  /**
   * Augment drag preview with translated path coordinates, then commit all
   * preview updates to the store.
   */
  const commitTransformPreview = useCallback(
    (isDrag: boolean) => {
      if (!pastDeadZoneRef.current || preview.size === 0) return;

      // For path cutouts during drag, translate absolute path point coordinates
      // to match the new x/y bounding box position.
      const augmented = new Map(preview);
      if (isDrag) {
        for (const [id, updates] of augmented) {
          const cutout = cutouts.find((c) => c.id === id);
          if (
            cutout?.shape === 'path' &&
            cutout.path &&
            updates.x !== undefined &&
            updates.y !== undefined
          ) {
            const dx = updates.x - cutout.x;
            const dy = updates.y - cutout.y;
            if (dx !== 0 || dy !== 0) {
              augmented.set(id, {
                ...updates,
                ...mapPathRings(cutout, (ring) => translatePathPoints(ring, dx, dy)),
              });
            }
          }
        }
      }
      if (onUpdateBatch && augmented.size > 1) {
        onUpdateBatch(augmented);
      } else {
        for (const [id, updates] of augmented) {
          onUpdate(id, updates);
        }
      }
    },
    [preview, cutouts, onUpdate, onUpdateBatch, pastDeadZoneRef]
  );

  /** Commit the draw-to-place preview as a new cutout. */
  const commitDrawing = useCallback(() => {
    if (
      drawingPreview &&
      drawingPreview.width >= MIN_CUTOUT_SIZE &&
      drawingPreview.depth >= MIN_CUTOUT_SIZE
    ) {
      const newId = generateUUID();
      const created = createDefaultCutout(
        newId,
        drawingPreview.shape,
        drawingPreview.x,
        drawingPreview.y,
        drawingPreview.width,
        drawingPreview.depth
      );
      const added = onAdd(
        drawingPreview.rotation === undefined
          ? created
          : { ...created, rotation: drawingPreview.rotation }
      );
      if (added) setSelection(new Set([newId]));
      else onAddRefused?.();
    }
    setDrawingPreview(null);
    setMode({ type: 'idle' });
  }, [drawingPreview, onAdd, onAddRefused, setSelection, setDrawingPreview, setMode]);

  const handlePointerUp = useCallback(() => {
    switch (mode.type) {
      case 'pending-place':
        commitPendingPlace(mode);
        return;

      case 'dragging':
      case 'dragging-label':
      case 'resizing':
      case 'rotating':
      case 'group-rotating':
      case 'group-scaling':
        commitTransformPreview(mode.type === 'dragging');
        setPreview(new Map());
        setActiveGuides([]);
        setMode({ type: 'idle' });
        return;

      case 'drawing':
        commitDrawing();
        return;

      case 'path-drawing':
        handlePathDrawingPointerUp(mode, { setMode });
        return;

      case 'vertex-editing': {
        const editCutout = cutouts.find((c) => c.id === mode.cutoutId);
        if (editCutout) {
          handleVertexEditPointerUp(mode, editCutout, preview, {
            setMode,
            setPreview,
            onUpdate,
            setSegmentHover,
          });
        }
        return;
      }

      case 'measuring': {
        const line = lastLineRef.current;
        lastLineRef.current = null;
        if (mode.splitId !== undefined) {
          if (line && line.distance >= MIN_SPLIT_LINE_MM) {
            onSplitLine?.(mode.splitId, line);
            setMode({ type: 'idle' });
          } else {
            setMode({ type: 'ruler-ready', splitId: mode.splitId });
          }
          return;
        }
        // Sticky mode (toolbar): stay in ruler-ready for repeated measurements
        // One-off (Shift+drag): return to idle
        setMode({ type: mode.sticky ? 'ruler-ready' : 'idle' });
        return;
      }

      case 'idle':
      case 'marquee':
      case 'placing':
      case 'ruler-ready':
        return;
    }
  }, [
    mode,
    preview,
    cutouts,
    onUpdate,
    commitPendingPlace,
    commitTransformPreview,
    commitDrawing,
    onSplitLine,
    setMode,
    setPreview,
    setActiveGuides,
    setSegmentHover,
  ]);

  return { handlePointerMove, handlePointerUp };
}
