import { currentUndoStep, joinUndoStep } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { resizedCopy } from '@/core/cqrs/v2/domain/bin/updateBin';
import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import type { Bin, BinId, DesignId, Layout, LayoutId } from '@/core/types';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import {
  acrossTurn,
  createBinSyncUpdate,
  getBinsLinkedToDesign,
  noteResize,
  noteRestored,
  planSiblingCascade,
  resizeOrder,
  resizesIn,
} from '../domain';
import type { Footprints } from '../domain/syncOperations';
import { emitSyncEvent } from '../events';
import type { BinResizedEvent } from '../events';
import type { SyncableDimensions } from '../types';

export interface SizeChange {
  readonly from: SyncableDimensions;
  readonly to: SyncableDimensions;
}

/** A resize with what only the moment tells of it: later edits add steps and move bins. */
export type Resize = BinResizedEvent & {
  readonly step: number | undefined;
  readonly layoutId: LayoutId | null;
  /**
   * The step is from before the listener. Its bins can have been behind their
   * design, so only the sides that it changed are the user's.
   */
  readonly isHeld: boolean;
  /** What an undo or redo did to the bins of the design. Each can have had a size of its own. */
  readonly moved?: ReadonlyMap<BinId, SizeChange>;
};

/** Another layout is open since. A copy has bins of the same ids, but steps of its own. */
export const leftLayout = ({ layoutId }: Resize): boolean =>
  useLayoutStore.getState().activeLayoutId !== layoutId;

export const hasSize = (bin: Bin, size: SyncableDimensions): boolean =>
  standsOn(bin, size) && bin.height === size.height;

function movedBy(
  { direction, step }: NonNullable<BinResizedEvent['restored']>,
  id: DesignId
): Resize['moved'] {
  const { past, future } = useHistoryStore.getState();
  const replaced = (direction === 'undo' ? future : past).find((entry) => entry.step === step);
  const before = new Map(replaced?.layout.bins.map((bin) => [bin.id, bin]));
  return new Map(
    useLayoutStore.getState().layout.bins.flatMap((to) => {
      const from = before.get(to.id);
      return !from || to.linkedDesignId !== id || !sizedByLinkedDesign(to) || hasSize(to, from)
        ? []
        : [[to.id, { from, to }] as const];
    })
  );
}

/** `at` is the moment of a resize that waited for the listener. */
export function resizeOf(event: BinResizedEvent, at?: Pick<Resize, 'step' | 'layoutId'>): Resize {
  const { restored } = event;
  const { layoutId } = at ?? { layoutId: useLayoutStore.getState().activeLayoutId };
  if (restored) {
    noteRestored(restored.step, restored.direction);
    const moved = movedBy(restored, event.linkedDesignId);
    const isHeld = resizesIn(restored.step).get(event.linkedDesignId)?.isHeld ?? false;
    return { ...event, layoutId, step: restored.step, isHeld, moved };
  }
  const isHeld = at !== undefined;
  const step = at ? at.step : currentUndoStep();
  if (step !== undefined) {
    const { past, future } = useHistoryStore.getState();
    noteResize(
      step,
      event.linkedDesignId,
      {
        binId: event.binId,
        previous: event.previousDimensions,
        next: event.newDimensions,
        isHeld,
      },
      new Set([...past, ...future].map((entry) => entry.step))
    );
  }
  return { ...event, layoutId, step, isHeld };
}

export const standsOn = (bin: Bin, size: SyncableDimensions): boolean =>
  bin.width === size.width && bin.depth === size.depth;

interface DesignSize {
  readonly id: DesignId;
  readonly size: SyncableDimensions;
  /** The footprints that its bins can stand on until they get the size. */
  readonly before: Footprints;
}

export type Placement = Partial<Pick<Bin, 'width' | 'depth' | 'height'>>;

function cascade(
  layout: Layout,
  { id, size, before }: DesignSize,
  waits: (bin: Bin) => boolean,
  update: (layout: Layout, bin: Bin, to: Placement) => Layout
): Layout {
  const { syncable, allEligible } = planSiblingCascade(
    getBinsLinkedToDesign(layout.bins, id).filter(waits),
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

export function updated(layout: Layout, bin: Bin, set: Placement): Layout {
  const after = resizedCopy(layout, bin.id, set);
  return isOk(after) ? after.value : layout;
}

/** The layout that an undo of the step goes back to. Unknown once the limit trimmed the step. */
function layoutBefore(step: number): Layout | undefined {
  const { past, future } = useHistoryStore.getState();
  const done = past.find((entry) => entry.step === step);
  if (done) return done.layout;
  const undone = future.findIndex((entry) => entry.step === step);
  if (undone < 0) return undefined;
  return undone > 0 ? future[undone - 1].layout : useLayoutStore.getState().layout;
}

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
    bins.some((bin) => bin.id === binId && hasSize(bin, newDimensions));
  const start = new Map(layoutBefore(step)?.bins.map((bin) => [bin.id, bin]));
  // A later step can have given a bin a size of its own.
  const waitsIn =
    (layout: Layout) =>
    (bin: Bin): boolean => {
      const was = bin.id === binId ? newDimensions : start.get(bin.id);
      return was ? hasSize(bin, was) : showsIt(layout);
    };
  useHistoryStore
    .getState()
    .amendAfter(step, (layout) => cascade(layout, design, waitsIn(layout), updated));
  const { layout } = useLayoutStore.getState();
  if (!newest?.restored || leftLayout(resize) || !showsIt(layout)) return;
  joinUndoStep(step, () => {
    cascade(layout, design, waitsIn(layout), (now, bin, to) => {
      updateBin(bin.id, to);
      return now;
    });
  });
}

/** Tells the resize listener that undo or redo took the designs of a step the other way. */
export function restoreSizes(step: number, direction: 'undo' | 'redo'): void {
  for (const [linkedDesignId, { binId, previous, next }] of [...resizesIn(step)]) {
    const [newDimensions, previousDimensions] =
      direction === 'undo' ? [previous, next] : [next, previous];
    emitSyncEvent({
      type: 'bin-resized',
      binId,
      linkedDesignId,
      newDimensions,
      previousDimensions,
      restored: { direction, step },
    });
  }
}
