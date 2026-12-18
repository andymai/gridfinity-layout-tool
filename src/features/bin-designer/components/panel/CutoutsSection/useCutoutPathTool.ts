/**
 * Path-drawing and vertex-editing handlers for the cutout workspace.
 *
 * The pen tool emits a sequence of clicks that build a path; this hook owns
 * the transitions for "background click", "vertex click during draw", and the
 * vertex-edit follow-up flow (point/handle/background down).
 *
 * Mask + bounds enforcement happens before commit so an invalid path silently
 * resets to idle rather than producing geometry that overhangs the bin.
 */

import { useCallback } from 'react';
import type { Cutout, PathPoint } from '@/features/bin-designer/types';
import type { CellMask } from '@/shared/utils/cellMask';
import {
  handlePathDrawingPointerDown,
  handlePathDrawingVertexDown,
  dragSource,
  handleTransformDown,
  handleVertexDotDown,
  handleVertexEditPointerDown,
  loadFalloffMm,
  nearestPoint,
  vertexEditingMode,
} from './handlers';
import { withSelection } from './handlers/pathEditHandler';
import type { Rect } from './handlers/pointEdits';
import type { TransformHandle } from './handlers/pointTransform';
import type { PathDrawingPreviewState, SegmentHoverInfo } from './handlers';
import {
  CLOSE_SNAP_THRESHOLD,
  MIN_PATH_POINTS,
  clampPathToBounds,
  getPathBounds,
  isSelfIntersecting,
} from './pathGeometry';
import { dropCoincidentPoints } from '@/shared/utils/polyline';
import { cutoutFitsInMask, type MaskCellSize } from './maskFit';
import { createDefaultCutout } from './cutoutHelpers';
import type { InteractionMode, PreviewMap } from './cutoutInteractionTypes';
import { generateUUID } from '@/shared/utils/uuid';

interface UseCutoutPathToolOptions {
  readonly mode: InteractionMode;
  readonly setMode: (mode: InteractionMode) => void;
  readonly cutouts: readonly Cutout[];
  readonly onAdd: (cutout: Cutout) => boolean;
  /** The board refused a drawn shape, so nothing new is selected. */
  readonly onAddRefused?: () => void;
  readonly onUpdate: (id: string, updates: Partial<Cutout>) => void;
  readonly setSelection: (sel: ReadonlySet<string>) => void;
  readonly setPathDrawingPreview: (next: PathDrawingPreviewState | null) => void;
  readonly setPreview: (next: PreviewMap | ((prev: PreviewMap) => PreviewMap)) => void;
  readonly setSegmentHover: (next: SegmentHoverInfo | null) => void;
  readonly snap: (v: number) => number;
  readonly binWidth: number;
  readonly binDepth: number;
  readonly cellMask?: CellMask;
  readonly maskCellSize?: MaskCellSize;
}

export interface CutoutPathTool {
  readonly commitPath: (points: readonly PathPoint[]) => void;
  readonly handlePathBackgroundDown: (mmX: number, mmY: number, shiftKey: boolean) => void;
  readonly onPathDrawingVertexDown: (index: number, mmX: number, mmY: number) => void;
  readonly enterVertexEditing: (cutoutId: string) => void;
  /** `ring` is 0 for the outline, k for island k - 1. */
  readonly handleVertexPointDown: (
    index: number,
    mmX: number,
    mmY: number,
    ring?: number,
    shiftKey?: boolean
  ) => void;
  readonly handleVertexTransformDown: (
    handle: TransformHandle,
    box: Rect,
    mmX: number,
    mmY: number,
    shiftKey: boolean
  ) => void;
  readonly handleVertexHandleDown: (
    index: number,
    handleType: 'in' | 'out',
    mmX: number,
    mmY: number,
    ring?: number
  ) => void;
  readonly handleVertexBackgroundDown: (mmX: number, mmY: number, shiftKey?: boolean) => void;
}

export function useCutoutPathTool({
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
}: UseCutoutPathToolOptions): CutoutPathTool {
  /** Commit a closed path as a new cutout. */
  const commitPath = useCallback(
    (points: readonly PathPoint[]) => {
      // Clamp to bin bounds so cutout never extends outside the bin surface,
      // then drop coincident anchors. Clamping two points onto the same edge
      // (and snap-to-grid) can leave a zero-length edge; storing the deduped
      // path keeps the data canonical rather than relying on render-time dedup.
      const clamped = dropCoincidentPoints(clampPathToBounds(points, binWidth, binDepth));

      // Degenerate after dedup (e.g. all anchors coincident) — nothing to cut.
      if (clamped.length < MIN_PATH_POINTS) {
        setPathDrawingPreview(null);
        setMode({ type: 'idle' });
        return;
      }

      // Reject self-intersecting paths that would produce invalid 3D geometry
      if (isSelfIntersecting(clamped)) {
        setPathDrawingPreview(null);
        setMode({ type: 'idle' });
        return;
      }

      const { minX, minY, maxX, maxY } = getPathBounds(clamped);
      const newId = generateUUID();
      const created: Cutout = {
        ...createDefaultCutout(newId, 'path', minX, minY, maxX - minX, maxY - minY),
        path: clamped,
      };

      // Polygon bins: reject paths that overhang the mask. Tested against the
      // drawn outline, not its bounding box — a concave path can sit entirely
      // inside a concave board whose notch its box would straddle.
      if (cellMask && maskCellSize && !cutoutFitsInMask(created, cellMask, maskCellSize)) {
        setPathDrawingPreview(null);
        setMode({ type: 'idle' });
        return;
      }

      if (onAdd(created)) setSelection(new Set([newId]));
      else onAddRefused?.();
      setMode({ type: 'idle' });
      setPathDrawingPreview(null);
    },
    [
      onAdd,
      onAddRefused,
      setSelection,
      setMode,
      setPathDrawingPreview,
      binWidth,
      binDepth,
      cellMask,
      maskCellSize,
    ]
  );

  /** Handle path background click (first click or subsequent). */
  const handlePathBackgroundDown = useCallback(
    (mmX: number, mmY: number, shiftKey: boolean) => {
      const bounds = { binWidth, binDepth, cellMask, maskCellSize };
      const pathMode = mode.type === 'path-drawing' ? mode : null;
      handlePathDrawingPointerDown(pathMode, mmX, mmY, shiftKey, bounds, snap, {
        setMode,
        setPathDrawingPreview,
        commitPath,
      });
    },
    [
      mode,
      binWidth,
      binDepth,
      cellMask,
      maskCellSize,
      snap,
      commitPath,
      setMode,
      setPathDrawingPreview,
    ]
  );

  /** Handle clicking an existing vertex while drawing (to reposition or close). */
  const onPathDrawingVertexDown = useCallback(
    (index: number, _mmX: number, _mmY: number) => {
      if (mode.type !== 'path-drawing') return;
      handlePathDrawingVertexDown(mode, index, {
        setMode,
        setPathDrawingPreview,
        commitPath,
      });
    },
    [mode, commitPath, setMode, setPathDrawingPreview]
  );

  /** Enter vertex editing mode for a path cutout (on double-click). */
  const enterVertexEditing = useCallback(
    (cutoutId: string) => {
      const cutout = cutouts.find((c) => c.id === cutoutId);
      if (!cutout || cutout.shape !== 'path') return;
      setSelection(new Set([cutoutId]));
      setMode(vertexEditingMode(cutoutId, loadFalloffMm()));
    },
    [cutouts, setSelection, setMode]
  );

  /** Handle vertex point down from PathEditOverlay3D. */
  const handleVertexPointDown = useCallback(
    (hitIndex: number, mmX: number, mmY: number, hitRing = 0, shiftKey = false) => {
      if (mode.type !== 'vertex-editing') return;
      const cutout = cutouts.find((c) => c.id === mode.cutoutId);
      if (!cutout) return;
      const hit = nearestPoint(cutout, mmX, mmY) ?? { ring: hitRing, index: hitIndex };
      handleVertexDotDown(mode, cutout, hit, shiftKey, {
        setMode,
        setPreview,
        onUpdate,
        setSegmentHover,
      });
    },
    [mode, cutouts, setMode, setPreview, onUpdate, setSegmentHover]
  );

  /** Start scaling or turning the selected points by a handle of their box. */
  const handleVertexTransformDown = useCallback(
    (handle: TransformHandle, box: Rect, mmX: number, mmY: number, shiftKey: boolean) => {
      if (mode.type !== 'vertex-editing') return;
      const cutout = cutouts.find((c) => c.id === mode.cutoutId);
      if (cutout) handleTransformDown(mode, cutout, handle, box, { mmX, mmY, shiftKey }, setMode);
    },
    [mode, cutouts, setMode]
  );

  /** Handle vertex handle down from PathEditOverlay3D. */
  const handleVertexHandleDown = useCallback(
    (index: number, handleType: 'in' | 'out', _mmX: number, _mmY: number, ring = 0) => {
      if (mode.type !== 'vertex-editing') return;
      const cutout = cutouts.find((c) => c.id === mode.cutoutId);
      // The handle's anchor becomes the selection, so Delete never takes a
      // point on whichever ring was selected before.
      setMode({
        ...withSelection(mode, ring, [index]),
        dragTarget: { type: 'handle', ring, index, handleType },
        dragFrom: cutout ? dragSource(cutout) : null,
      });
    },
    [mode, cutouts, setMode]
  );

  /** Handle background click during vertex editing (segment insertion or exit). */
  const handleVertexBackgroundDown = useCallback(
    (mmX: number, mmY: number, shiftKey = false) => {
      if (mode.type !== 'vertex-editing') return;
      const cutout = cutouts.find((c) => c.id === mode.cutoutId);
      if (!cutout) {
        setMode({ type: 'idle' });
        return;
      }
      handleVertexEditPointerDown(mode, { mmX, mmY, shiftKey }, cutout, CLOSE_SNAP_THRESHOLD, {
        setMode,
        setPreview,
        onUpdate,
        setSegmentHover,
      });
    },
    [mode, cutouts, onUpdate, setMode, setPreview, setSegmentHover]
  );

  return {
    commitPath,
    handlePathBackgroundDown,
    onPathDrawingVertexDown,
    enterVertexEditing,
    handleVertexPointDown,
    handleVertexHandleDown,
    handleVertexTransformDown,
    handleVertexBackgroundDown,
  };
}
