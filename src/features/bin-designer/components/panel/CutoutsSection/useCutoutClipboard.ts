/**
 * Clipboard sub-hook for cutout copy/paste/duplicate.
 *
 * Owns the clipboard array and paste-counter ref. Exposes copy/paste/duplicate
 * handlers that integrate with the toast system and respect polygon mask
 * constraints.
 */

import { useCallback, useRef, useState } from 'react';
import type { Cutout } from '@/features/bin-designer/types';
import type { CellMask } from '@/shared/utils/cellMask';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import type { MaskCellSize } from './maskFit';
import { useShallow } from 'zustand/react/shallow';
import { clippedNotice, offShapeNotice } from '@/features/bin-designer/utils/clippedNotice';
import { useToastStore } from '@/core/store/toast';
import { useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { remainingCutoutCapacity, useDesignerStore } from '@/features/bin-designer/store';
import { cutoutFitsInMask } from './maskFit';
import {
  addClonedCutouts,
  applyCutoutPreview,
  copyOffset,
  type ClonedCutout,
  type CopyStep,
} from './cutoutHelpers';
import { PASTE_OFFSET } from './cutoutInteractionTypes';
import { trackEvent } from '@/shared/analytics/posthog';

/** Movement below this (mm) is noise, not a deliberate placement. */
const STEP_CHAIN_EPSILON = 0.01;

/** Consecutive duplicates of one shape before the repeat hint is offered. */
const REPEAT_HINT_AFTER = 3;

/** Settings id for the once-per-browser repeat hint. */
const REPEAT_HINT_ID = 'cutout-repeat-duplicating';

/** The live step-and-repeat chain: what was duplicated, and from where. */
interface StepChain {
  readonly anchorId: string;
  readonly anchorOrigin: { readonly x: number; readonly y: number };
  readonly cloneIds: readonly string[];
  /** Consecutive duplicates in this run, however each was placed. */
  readonly runLength: number;
  /** Consecutive duplicates that reused a deliberate offset. */
  readonly stepLength: number;
}

/** True when the selection is exactly the set of clones the chain produced. */
function sameIds(chainIds: readonly string[], selected: readonly Cutout[]): boolean {
  if (chainIds.length !== selected.length) return false;
  const ids = new Set(chainIds);
  return selected.every((c) => ids.has(c.id));
}

interface UseCutoutClipboardOptions {
  readonly cutouts: readonly Cutout[];
  readonly selection: ReadonlySet<string>;
  readonly setSelection: (sel: ReadonlySet<string>) => void;
  readonly onAdd: (cutout: Cutout) => boolean;
  /** Omitted, each copy is its own undo step. */
  readonly transaction?: { readonly start: () => void; readonly commit: () => void };
  readonly binWidth: number;
  readonly binDepth: number;
  readonly cellMask?: CellMask;
  readonly maskCellSize?: MaskCellSize;
  readonly meshAssets?: Readonly<Record<string, MeshAssetEntry>>;
}

export interface CutoutClipboard {
  readonly clipboard: readonly Cutout[];
  readonly copySelected: () => void;
  /** False when nothing is copied, so the caller can leave the browser's paste alone. */
  readonly pasteFromClipboard: () => boolean;
  readonly duplicateSelected: () => void;
}

export function useCutoutClipboard({
  cutouts,
  selection,
  setSelection,
  onAdd,
  transaction,
  binWidth,
  binDepth,
  cellMask,
  maskCellSize,
  meshAssets,
}: UseCutoutClipboardOptions): CutoutClipboard {
  const addToast = useToastStore((s) => s.addToast);
  const copyToolSetsForClones = useDesignerStore((s) => s.copyToolSetsForClones);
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

  const startTransaction = transaction?.start;
  const commitTransaction = transaction?.commit;
  const addClones = useCallback(
    (originals: readonly Cutout[], step: CopyStep): readonly ClonedCutout[] => {
      const report = (message: string): void =>
        addToast({ message, type: 'error', key: 'cutout-copies-no-room' });
      const offset = copyOffset(originals, step, cutouts, binWidth, binDepth);
      if (!offset) {
        report(t('toast.copyNoRoom'));
        return [];
      }
      const place = (original: Cutout): { x: number; y: number } => ({
        x: original.x + offset.dx,
        y: original.y + offset.dy,
      });
      const fitting =
        cellMask && maskCellSize
          ? originals.filter((original) =>
              cutoutFitsInMask(
                // The copy as it lands, a path's points and islands moved with its box.
                applyCutoutPreview(original, place(original)),
                cellMask,
                maskCellSize,
                meshAssets
              )
            )
          : originals;
      const reportOffShape = (): void =>
        report(offShapeNotice(t, fitting.length, originals.length));
      if (fitting.length === 0) {
        reportOffShape();
        return [];
      }

      // A full board stores no copy, and a transaction would still spend an
      // undo step on it and clear redo.
      const { ui, params } = useDesignerStore.getState();
      const hasRoom = remainingCutoutCapacity(ui.cutoutTarget, params) > 0;
      if (hasRoom) startTransaction?.();
      try {
        const clones = addClonedCutouts(fitting, onAdd, setSelection, place, (landed) =>
          reportClipped(landed, originals.length)
        );
        copyToolSetsForClones(clones.map((c) => [c.originalId, c.id] as const));
        // One notice for one command: a full board has already reported its count.
        if (clones.length === fitting.length && fitting.length < originals.length) reportOffShape();
        return clones;
      } finally {
        if (hasRoom) commitTransaction?.();
      }
    },
    [
      onAdd,
      setSelection,
      reportClipped,
      copyToolSetsForClones,
      startTransaction,
      commitTransaction,
      cutouts,
      binWidth,
      binDepth,
      cellMask,
      maskCellSize,
      meshAssets,
      addToast,
      t,
    ]
  );

  const [clipboard, setClipboard] = useState<readonly Cutout[]>([]);
  const pasteCountRef = useRef(0);
  const stepChainRef = useRef<StepChain | undefined>(undefined);
  const { dismissedHints, updateSettings } = useSettingsStore(
    useShallow((s) => ({
      dismissedHints: s.settings.dismissedHints,
      updateSettings: s.updateSettings,
    }))
  );

  const copySelected = useCallback(() => {
    const selected = cutouts.filter((c) => selection.has(c.id));
    if (selected.length > 0) {
      setClipboard(selected);
      pasteCountRef.current = 0;
      addToast({
        message: t('toast.cutoutsCopied', { count: selected.length }),
        type: 'info',
        duration: 2000,
      });
    }
  }, [cutouts, selection, addToast, t]);

  const pasteFromClipboard = useCallback((): boolean => {
    if (clipboard.length === 0) return false;
    pasteCountRef.current += 1;
    const offset = PASTE_OFFSET * pasteCountRef.current;

    addClones(clipboard, { dx: offset, dy: offset });
    return true;
  }, [clipboard, addClones]);

  const duplicateSelected = useCallback(() => {
    const selected = cutouts.filter((c) => selection.has(c.id));
    if (selected.length === 0) return;

    // Step-and-repeat: once a duplicate has been moved somewhere deliberate,
    // repeat that placement instead of the 2mm nudge. The delta is measured
    // from where the source sat when it was cloned to where the clone is now,
    // so moving the newest copy again re-aims the chain rather than locking in
    // a stale offset.
    const chain = stepChainRef.current;
    const chained = chain !== undefined && sameIds(chain.cloneIds, selected);
    let { dx, dy } = { dx: PASTE_OFFSET, dy: PASTE_OFFSET };
    let stepLength = 1;
    if (chained) {
      const anchor = cutouts.find((c) => c.id === chain.anchorId);
      if (anchor) {
        const movedX = anchor.x - chain.anchorOrigin.x;
        const movedY = anchor.y - chain.anchorOrigin.y;
        if (Math.hypot(movedX, movedY) > STEP_CHAIN_EPSILON) {
          dx = movedX;
          dy = movedY;
          stepLength = chain.stepLength + 1;
        }
      }
    }
    const runLength = chained ? chain.runLength + 1 : 1;

    const clones = addClones(selected, { dx, dy });
    const anchorClone = clones.at(0);
    // Nothing landed, so the chain still describes the last copy that did.
    if (!anchorClone) return;

    const anchorSource = selected.find((c) => c.id === anchorClone.originalId);
    stepChainRef.current = anchorSource && {
      anchorId: anchorClone.id,
      anchorOrigin: { x: anchorSource.x, y: anchorSource.y },
      cloneIds: clones.map((c) => c.id),
      runLength,
      stepLength,
    };

    if (stepLength > 1) trackEvent('cutout_step_repeat_used', { chain_length: stepLength });

    // Someone duplicating the same shape three times over is doing by hand
    // what Repeat does parametrically. Purely informational, and once per
    // browser: plain Ctrl+D leaves a 2mm diagonal staircase, which is not a
    // pattern the detector can offer to convert, so an action here would
    // either mislead or have to move the design without being asked.
    if (runLength >= REPEAT_HINT_AFTER && !dismissedHints.includes(REPEAT_HINT_ID)) {
      updateSettings({ dismissedHints: [...dismissedHints, REPEAT_HINT_ID] });
      trackEvent('cutout_repeat_hint_shown', { run_length: runLength });
      addToast({ message: t('binDesigner.cutouts.repeat.hint'), type: 'info', duration: 8000 });
    }
  }, [cutouts, selection, addClones, dismissedHints, updateSettings, addToast, t]);

  return { clipboard, copySelected, pasteFromClipboard, duplicateSelected };
}
