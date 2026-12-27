import { currentUndoStep } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { Bin } from '@/core/types';
import { cascaded, noteResize } from '../domain';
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

/** The other bins skip a size that a newer resize or an undo replaced, but the history can go back to it. */
export function completeInHistory(
  resize: Resize,
  size: SyncableDimensions,
  before: Footprints
): void {
  const { step, restored, binId, linkedDesignId, newDimensions } = resize;
  if (step === undefined || restored) return;
  const showsIt = (bin: Bin): boolean =>
    bin.id === binId && bin.height === newDimensions.height && standsOn(bin, newDimensions);
  useHistoryStore
    .getState()
    .amendAfter(step, (layout) =>
      layout.bins.some(showsIt) ? cascaded(layout, linkedDesignId, size, before) : layout
    );
}
