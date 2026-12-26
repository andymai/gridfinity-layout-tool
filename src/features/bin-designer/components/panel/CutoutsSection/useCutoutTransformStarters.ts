/**
 * Transform-lifecycle starters for the cutout workspace.
 *
 * Each `start*` callback transitions `mode` from idle/selected into a
 * dragging/resizing/rotating state, capturing the initial geometry needed
 * to compute deltas during pointer-move.
 *
 * Locked-cutout guards live here so a stray click on a locked shape can't
 * begin a transform; group-aware drag selection handles the React-batching
 * staleness that would otherwise leave a single-id selection at drag start.
 */

import { useCallback } from 'react';
import type { Cutout } from '@/features/bin-designer/types';
import { clippedNotice } from '@/features/bin-designer/utils/clippedNotice';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { selectionVisualBounds } from './cutoutGroups';
import { useCutoutSelection } from '@/features/bin-designer/store';
import { unitSelectionIds } from '@/features/bin-designer/utils/cutoutHierarchy';
import { addClonedCutouts } from './cutoutHelpers';
import type { InteractionMode, ResizeHandle } from './cutoutInteractionTypes';

interface UseCutoutTransformStartersOptions {
  readonly cutouts: readonly Cutout[];
  readonly selection: ReadonlySet<string>;
  readonly setSelection: (sel: ReadonlySet<string>) => void;
  readonly selectCopies: (ids: ReadonlySet<string>) => void;
  readonly onAdd: (cutout: Cutout) => boolean;
  readonly setMode: (mode: InteractionMode) => void;
  readonly pastDeadZoneRef: React.RefObject<boolean>;
}

export interface CutoutTransformStarters {
  readonly startDrag: (id: string, mmX: number, mmY: number, altKey?: boolean) => void;
  readonly startLabelDrag: (id: string, mmX: number, mmY: number) => void;
  readonly startResize: (id: string, handle: ResizeHandle, mmX: number, mmY: number) => void;
  readonly startRotation: (id: string, startAngle: number) => void;
  readonly startGroupRotation: (startAngle: number) => void;
  readonly startGroupScale: (mmX: number, mmY: number) => void;
}

export function useCutoutTransformStarters({
  cutouts,
  selection,
  setSelection,
  selectCopies,
  onAdd,
  setMode,
  pastDeadZoneRef,
}: UseCutoutTransformStartersOptions): CutoutTransformStarters {
  const addToast = useToastStore((s) => s.addToast);
  const t = useTranslation();
  const reportClipped = useCallback(
    (landed: number, requested: number) => {
      addToast({
        message: clippedNotice(t, useDesignerStore.getState().ui.cutoutTarget, landed, requested),
        type: 'error',
      });
    },
    [addToast, t]
  );

  const startDrag = useCallback(
    (id: string, mmX: number, mmY: number, altKey?: boolean) => {
      // Locked cutouts cannot be dragged
      const target = cutouts.find((c) => c.id === id);
      if (target?.locked) return;

      // Determine effective selection, handling stale closure for grouped cutouts.
      // When clicking a grouped cutout, selectCutout runs first and sets selection
      // to the whole group, but React batches updates so `selection` here may still
      // be the old value. Compute the correct set eagerly.
      let effectiveSelection: ReadonlySet<string>;
      if (selection.has(id)) {
        effectiveSelection = selection;
      } else {
        // Resolve the same UNIT `selectCutout` would, at the same drill-in
        // level. Expanding to the boolean group instead drags an assembly's
        // subgroup out from under the rest of it on the very first press.
        const context = useCutoutSelection.getState().groupContext;
        effectiveSelection = target ? unitSelectionIds(cutouts, target, context) : new Set([id]);
        setSelection(effectiveSelection);
      }

      // Block drag if any member of the effective selection is locked
      const anyLocked = cutouts.some((c) => effectiveSelection.has(c.id) && c.locked);
      if (anyLocked) return;

      // Alt+drag: duplicate selected cutouts in-place, then drag the clones
      let dragSelection = effectiveSelection;
      let cloneOriginMap: ReadonlyMap<string, string> | null = null;
      if (altKey) {
        const selected = cutouts.filter((c) => effectiveSelection.has(c.id));
        const clones = addClonedCutouts(selected, onAdd, selectCopies, undefined, reportClipped);
        cloneOriginMap = new Map(clones.map((c) => [c.id, c.originalId]));
        dragSelection = new Set(clones.map((c) => c.id));
      }

      // Store offset from cursor to each selected cutout's origin
      const offsets = new Map<string, { dx: number; dy: number }>();
      for (const selectedId of dragSelection) {
        const lookupId = cloneOriginMap?.get(selectedId) ?? selectedId;
        const cutout = cutouts.find((c) => c.id === lookupId);
        if (cutout) {
          offsets.set(selectedId, { dx: cutout.x - mmX, dy: cutout.y - mmY });
        }
      }

      let anchorId = id;
      for (const [cloneId, originId] of cloneOriginMap ?? []) {
        if (originId === id) anchorId = cloneId;
      }
      // A lid at its cap can refuse the pressed cutout's copy and keep others.
      if (!offsets.has(anchorId)) anchorId = offsets.keys().next().value ?? id;

      pastDeadZoneRef.current = false;
      setMode({ type: 'dragging', startX: mmX, startY: mmY, anchorId, offsets });
    },
    [selection, cutouts, onAdd, setSelection, selectCopies, setMode, pastDeadZoneRef, reportClipped]
  );

  const startLabelDrag = useCallback(
    (id: string, mmX: number, mmY: number) => {
      // Locked cutouts can't have their label moved either.
      const target = cutouts.find((c) => c.id === id);
      if (!target || target.locked) return;
      setSelection(new Set([id]));
      const offset = target.textOffset ?? { x: 0, y: 0 };
      pastDeadZoneRef.current = false;
      setMode({
        type: 'dragging-label',
        cutoutId: id,
        startMmX: mmX,
        startMmY: mmY,
        startOffsetX: offset.x,
        startOffsetY: offset.y,
      });
    },
    [cutouts, setSelection, setMode, pastDeadZoneRef]
  );

  const startResize = useCallback(
    (id: string, handle: ResizeHandle, _mmX: number, _mmY: number) => {
      const cutout = cutouts.find((c) => c.id === id);
      if (!cutout) return;
      if (cutout.locked) return;

      pastDeadZoneRef.current = false;
      setMode({
        type: 'resizing',
        cutoutId: id,
        handle,
        startRect: { x: cutout.x, y: cutout.y, width: cutout.width, depth: cutout.depth },
      });
    },
    [cutouts, setMode, pastDeadZoneRef]
  );

  const startRotation = useCallback(
    (id: string, startAngle: number) => {
      const cutout = cutouts.find((c) => c.id === id);
      if (!cutout) return;
      if (cutout.locked) return;

      pastDeadZoneRef.current = false;
      setMode({
        type: 'rotating',
        cutoutId: id,
        startAngle,
        initialRotation: cutout.rotation,
      });
    },
    [cutouts, setMode, pastDeadZoneRef]
  );

  const startGroupRotation = useCallback(
    (startAngle: number) => {
      const selectedCutouts = cutouts.filter((c) => selection.has(c.id));
      if (selectedCutouts.length < 2) return;
      const bounds = selectionVisualBounds(selectedCutouts);
      const center = {
        x: (bounds.minX + bounds.maxX) / 2,
        y: (bounds.minY + bounds.maxY) / 2,
      };
      const initialStates = new Map<string, { x: number; y: number; rotation: number }>();
      for (const c of selectedCutouts) {
        initialStates.set(c.id, { x: c.x, y: c.y, rotation: c.rotation });
      }
      pastDeadZoneRef.current = false;
      setMode({ type: 'group-rotating', startAngle, center, initialStates });
    },
    [cutouts, selection, setMode, pastDeadZoneRef]
  );

  const startGroupScale = useCallback(
    (mmX: number, mmY: number) => {
      const selectedCutouts = cutouts.filter((c) => selection.has(c.id));
      if (selectedCutouts.length < 2) return;
      const bounds = selectionVisualBounds(selectedCutouts);
      const center = {
        x: (bounds.minX + bounds.maxX) / 2,
        y: (bounds.minY + bounds.maxY) / 2,
      };
      const startDist = Math.sqrt((mmX - center.x) ** 2 + (mmY - center.y) ** 2);
      const initialStates = new Map<
        string,
        { x: number; y: number; width: number; depth: number }
      >();
      for (const c of selectedCutouts) {
        initialStates.set(c.id, { x: c.x, y: c.y, width: c.width, depth: c.depth });
      }
      pastDeadZoneRef.current = false;
      setMode({ type: 'group-scaling', startDist, center, initialStates });
    },
    [cutouts, selection, setMode, pastDeadZoneRef]
  );

  return {
    startDrag,
    startLabelDrag,
    startResize,
    startRotation,
    startGroupRotation,
    startGroupScale,
  };
}
