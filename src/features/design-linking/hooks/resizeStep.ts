import { currentUndoStep, joinUndoStep } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { resizedCopy } from '@/core/cqrs/v2/domain/bin/updateBin';
import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import type { Bin, BinId, DesignId, Layout } from '@/core/types';
import {
  acrossTurn,
  createBinSyncUpdate,
  getBinsLinkedToDesign,
  noteResize,
  planSiblingCascade,
  resizeOrder,
} from '../domain';
import type { Footprints } from '../domain/syncOperations';
import type { BinResizedEvent } from '../events';
import type { SyncableDimensions } from '../types';

/** A resize with the undo step that it belongs to, read when it happens: later edits add steps. */
export type Resize = BinResizedEvent & { readonly step: number | undefined };

export function resizeOf(event: BinResizedEvent): Resize {
  if (event.restored) return { ...event, step: event.restored.step };
  const step = currentUndoStep();
  if (step !== undefined) {
    const { past, future } = useHistoryStore.getState();
    noteResize(
      step,
      event.linkedDesignId,
      { binId: event.binId, previous: event.previousDimensions, next: event.newDimensions },
      new Set([...past, ...future].map((entry) => entry.step))
    );
  }
  return { ...event, step };
}

export const standsOn = (bin: Bin, size: SyncableDimensions): boolean =>
  bin.width === size.width && bin.depth === size.depth;

interface DesignSize {
  readonly id: DesignId;
  readonly size: SyncableDimensions;
  /** The footprints that its bins can stand on until they get the size. */
  readonly before: Footprints;
}

type Placement = Partial<Pick<Bin, 'width' | 'depth' | 'height'>>;

/** The cascade to the bins of a design, one after the other. `update` gives the layout after each. */
function cascade(
  layout: Layout,
  { id, size, before }: DesignSize,
  update: (layout: Layout, bin: Bin, to: Placement) => Layout
): Layout {
  const { syncable, allEligible } = planSiblingCascade(
    getBinsLinkedToDesign(layout.bins, id),
    size,
    layout,
    before
  );
  if (!allEligible) return layout;
  return resizeOrder(syncable, size, layout, before).reduce(
    (now, bin) => update(now, bin, createBinSyncUpdate(acrossTurn(size, bin, before))),
    layout
  );
}

/** With the checks and effects of a real edit: a bin that it refuses keeps its size. */
export function updated(layout: Layout, bin: Bin, set: Placement): Layout {
  const after = resizedCopy(layout, bin.id, set);
  return isOk(after) ? after.value : layout;
}

export const isUndone = (step: number | undefined): boolean =>
  step !== undefined && useHistoryStore.getState().future.some((entry) => entry.step === step);

/**
 * The other bins skip a size that a newer resize or an undo replaced, but the
 * history can go back to it. When the `newest` is a redo, the layout is back at
 * the size too, and its bins still wait for it.
 */
export function completeStep(
  resize: Resize,
  design: DesignSize,
  newest: Resize | undefined,
  updateBin: (id: BinId, to: Placement) => unknown
): void {
  const { step, restored, binId, newDimensions } = resize;
  if (step === undefined || restored) return;
  const showsIt = ({ bins }: Layout): boolean =>
    bins.some(
      (bin) =>
        bin.id === binId && bin.height === newDimensions.height && standsOn(bin, newDimensions)
    );
  useHistoryStore
    .getState()
    .amendAfter(step, (layout) => (showsIt(layout) ? cascade(layout, design, updated) : layout));
  const { layout } = useLayoutStore.getState();
  if (!newest?.restored || !showsIt(layout)) return;
  joinUndoStep(step, () => {
    cascade(layout, design, (now, bin, to) => {
      updateBin(bin.id, to);
      return now;
    });
  });
}
