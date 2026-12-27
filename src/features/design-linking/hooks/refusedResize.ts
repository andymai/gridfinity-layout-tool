import { currentUndoStep, joinUndoStep } from '@/core/cqrs';
import { isInHistory, useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { isErr, isOk } from '@/core/result';
import type { Result } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import { gridUnits, heightUnits } from '@/core/types';
import type { Bin, BinId, DesignId, Layout } from '@/core/types';
import { loadDesign, writeDesignParams } from '@/features/bin-designer';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { hasDesignFootprint, isTurnedPlacement } from '@/shared/utils/placementTurn';
import { acrossStored, acrossTurn } from '../domain';
import { hasSize, leftLayout, standsOn, updated } from './resizeStep';
import type { Placement, Resize, SizeChange } from './resizeStep';
import type { SyncableDimensions } from '../types';

type UpdateBin = (id: BinId, to: Placement) => Result<unknown, unknown>;

/** The size from before `change`, for a bin that stands on the one after it, turned or not. */
function sizeBefore(bin: SyncableDimensions, { from, to }: SizeChange): Placement {
  const { width, depth } = acrossTurn(from, bin, [to]);
  return {
    width: gridUnits(width),
    depth: gridUnits(depth),
    // A later step can have changed the height alone.
    ...(bin.height === to.height && from.height !== to.height
      ? { height: heightUnits(from.height) }
      : {}),
  };
}

/**
 * Takes a stored resize out of its design again. An edit that another tab saved
 * since stays, so this starts from the stored design and not from `from`.
 */
export async function takeBackStored(
  id: DesignId,
  resize: Parameters<typeof acrossStored>[1]
): Promise<boolean> {
  const loaded = await loadDesign(id);
  if (isErr(loaded) || !loaded.value.params) return false;
  const { params, overrides } = loaded.value;
  const back = acrossStored(params, resize, 'undo', overrides);
  const written = await writeDesignParams(id, back, undefined, undefined, { params, overrides });
  if (isErr(written)) return false;
  return written.value.isOvertaken ? takeBackStored(id, resize) : true;
}

/** The layout that a step started from, as a refusal before it left it. */
function layoutBefore(step: number): Layout | undefined {
  const { past, future } = useHistoryStore.getState();
  const done = past.find((entry) => entry.step === step);
  if (done) return done.layout;
  const undone = future.findIndex((entry) => entry.step === step);
  return undone === 0 ? useLayoutStore.getState().layout : future[undone - 1]?.layout;
}

/**
 * Takes the bins back to the size that their design keeps, live and in the
 * steps that hold the refused one.
 */
export function putBackRefused(event: Resize, isNewest: boolean, updateBin: UpdateBin): void {
  if (event.restored) putBackRestored(event, event.restored, updateBin);
  else putBackResized(event, isNewest, updateBin);
}

function putBackResized(event: Resize, isNewest: boolean, updateBin: UpdateBin): void {
  const { binId, linkedDesignId, step } = event;
  const { previousDimensions: from, newDimensions: to } = event;
  // A multi-select resize emits one event per design, so every bin of the design
  // that the drag took to the size has to go back with it. A newer resize can
  // have moved them on already.
  // The resized bin itself can have been turned since.
  const turned = (bin: Bin): boolean => bin.id === binId && isTurnedPlacement(bin, to);
  const taken = (bin: Bin): boolean =>
    bin.linkedDesignId === linkedDesignId &&
    sizedByLinkedDesign(bin) &&
    (standsOn(bin, to) || turned(bin));
  const start = new Map(
    (step === undefined ? undefined : layoutBefore(step))?.bins.map((bin) => [bin.id, bin])
  );
  // The other bins of a multi-select keep a height of their own.
  const before = (bin: Bin): Placement => {
    const was = start.get(bin.id) ?? from;
    return sizeBefore(bin, { from: bin.id === binId ? was : { ...was, height: to.height }, to });
  };
  const refused = new Set<BinId>();
  joinUndoStep(step, () => {
    const { bins } = useLayoutStore.getState().layout;
    const back = new Map(bins.filter(taken).map((bin) => [bin.id, before(bin)]));
    const resized = bins.find((bin) => bin.id === binId);
    const isUnlinked = resized !== undefined && resized.linkedDesignId !== linkedDesignId;
    if (isNewest && !isUnlinked && !leftLayout(event) && !back.has(binId)) {
      back.set(binId, sizeBefore(to, { from: start.get(binId) ?? from, to }));
    }
    for (const [id, size] of back) {
      if (!isOk(updateBin(id, size))) refused.add(id);
    }
  });
  if (step === undefined) return;
  useHistoryStore
    .getState()
    .amendAfter(step, (layout) =>
      layout.bins
        .filter((bin) => taken(bin) && !refused.has(bin.id))
        .reduce((now, bin) => updated(now, bin, before(bin)), layout)
    );
}

function putBackRestored(
  { linkedDesignId, previousDimensions, newDimensions, moved }: Resize,
  { direction, step }: NonNullable<Resize['restored']>,
  updateBin: UpdateBin
): void {
  const { bins } = useLayoutStore.getState().layout;
  const kept = new Map<BinId, SizeChange | null>(bins.map((bin) => [bin.id, null]));
  // An edit since the undo took its step out of the history, and holds the state after it.
  joinUndoStep(isInHistory(step) ? step : currentUndoStep(), () => {
    for (const bin of bins) {
      const change = moved?.get(bin.id);
      if (!change) continue;
      // A bin that was resized since keeps that size, but its steps come back to the refused one.
      const isBack = !hasSize(bin, change.to) || isOk(updateBin(bin.id, sizeBefore(bin, change)));
      if (isBack) kept.set(bin.id, change);
    }
  });
  // A bin that a step since then deleted has only the size of the design to go by.
  const deleted = { from: previousDimensions, to: newDimensions };
  const putBack = (layout: Layout): Layout =>
    layout.bins.reduce((now, bin) => {
      const known = kept.get(bin.id);
      const change = known === undefined ? deleted : known;
      return change &&
        bin.linkedDesignId === linkedDesignId &&
        sizedByLinkedDesign(bin) &&
        hasDesignFootprint(bin, change.to)
        ? updated(now, bin, sizeBefore(bin, change))
        : now;
    }, layout);
  const { amendAfter, amendPast } = useHistoryStore.getState();
  // An undo came back to the size that is refused, and the steps before it have it too.
  if (direction === 'undo') amendPast(putBack);
  else amendAfter(step, putBack);
}
