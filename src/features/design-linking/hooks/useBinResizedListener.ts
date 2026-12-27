/**
 * Listener for bin-resized events -- cascades dimension changes to linked designs and sibling bins.
 *
 * When a layout bin with a linked design is resized, this hook:
 * 1. Updates the design dimensions in IndexedDB + registry, then in the designer
 *    if it holds the design. Cutouts keep their place in mm, as in the designer,
 *    and the notice counts those that the new size cuts off
 * 2. Cascades the new dimensions to all other bins linked to the same design
 *    -- if some can't fit, shows the SyncDimensionsDialog
 *
 * An undo or redo of a resize takes steps 1 and 2 the other way, with no notice.
 *
 * Mount once at app level (in DesignLinkingDialogs).
 */

import { useEffect, useRef } from 'react';
import { useToastStore } from '@/core/store';
import { joinUndoStep } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useMutations } from '@/shared/contexts';
import { useLatestRef, useLayoutRef } from '@/shared/hooks';
import type { BinParams } from '@/features/bin-designer';
import {
  announceSavedDesign,
  countNewlyClipped,
  earlierFootprints,
  holdUnsavedEdit,
  noteFootprint,
  paramsAtSize,
  queueDesignWrite,
  showInDesigner,
  takeUnsavedEditOf,
  validateParamsCompartments,
  registerDesign,
  useCustomBins,
  useDesignerStore,
  loadDesign,
  writeDesignParams,
} from '@/features/bin-designer';
import { isErr, isOk } from '@/core/result';
import { gridUnits } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { useTranslation } from '@/i18n';
import { getPlacementErrorMessage } from '@/shared/utils/validation';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { emitSyncEvent, onSyncEvent } from '../events';
import type { BinResizedEvent } from '../events';
import { useLinkingStore } from '../store';
import { saveImportedFootprint } from './importedFootprint';
import { cascadeNotice, limitNotice, resizeWarnings } from '../domain/resizeWarnings';
import type { ResizeNotice } from '../domain/resizeWarnings';
import { completeInHistory, resizeOf, standsOn } from './resizeStep';
import type { Resize } from './resizeStep';
import { useBinLinking } from './useBinLinking';
import type { SyncableDimensions } from '../types';
import {
  getBinsLinkedToDesign,
  compareDimensions,
  extractBinDimensions,
  createBinSyncUpdate,
  acrossResize,
  dimensionsFitAllowingRotation,
  extractDesignDimensions,
  forgetResize,
  noteImportedStored,
  noteShapedIn,
  noteStored,
  planSiblingCascade,
  resizeBlockedBySupport,
  resizeLimitBreached,
  resizeOrder,
  resizesIn,
  acrossTurn,
  onTopOf,
  turnedSize,
  standsTurned,
} from '../domain';
import type { Footprints } from '../domain/syncOperations';

/** What a resize has to know about the time that it waited for the write before it. */
interface Waited {
  /** Whether its bin stands turned. Unknown for a design that is not in the registry. */
  readonly turned: boolean | undefined;
  /** The size that another resize gave the design since. */
  readonly now: SyncableDimensions | undefined;
  /** What it did itself, when it runs again. */
  readonly again: Replaced | undefined;
}

/** A resize that is stored, but moved no other bin because a newer one of its design came. */
interface Replaced {
  readonly event: Resize;
  readonly turned: boolean;
  readonly size: SyncableDimensions;
}

export function useBinResizedListener(): void {
  const t = useTranslation();
  const { updateBin } = useMutations();
  const addToast = useToastStore((s) => s.addToast);
  const showSyncDialog = useLinkingStore((s) => s.showSyncDialog);
  const showDesignerUpdatedDialog = useLinkingStore((s) => s.showDesignerUpdatedDialog);
  const { editLinkedDesign } = useBinLinking();
  const registry = useCustomBins();

  const layoutRef = useLayoutRef();
  const tRef = useLatestRef(t);
  const updateBinRef = useLatestRef(updateBin);
  const addToastRef = useLatestRef(addToast);
  const showSyncDialogRef = useLatestRef(showSyncDialog);
  const showDesignerUpdatedDialogRef = useLatestRef(showDesignerUpdatedDialog);
  const editLinkedDesignRef = useLatestRef(editLinkedDesign);
  const registryRef = useLatestRef(registry);

  // For imported models, whose newest resize wins
  const inFlightDesigns = useRef(new Set<string>());
  const pendingImported = useRef(new Map<string, Resize>());

  // A resize that a newer one of its design replaced moves no other bin and shows no notice
  const newestResize = useRef(new Map<string, Resize>());
  const replacedResize = useRef(new Map<string, Replaced>());

  useEffect(() => {
    let left = false;
    const lastSizes = new Map<string, SyncableDimensions>();
    // Until a resize is saved, the registry has the size from before it, so the next
    // resize of the same bin takes its turn from here.
    const turns = new Map<BinResizedEvent, boolean | undefined>();
    const off = onSyncEvent<BinResizedEvent>('bin-resized', (event) => {
      useLinkingStore.getState().dropSyncDialogs(event.linkedDesignId);
      void handleBinResized(resizeOf(event));
    });
    return () => {
      left = true;
      off();
    };

    // A resize that lands while its design saves is kept, newest only, and
    // saved after it; announcing each save in turn would size the bin back to
    // the older footprint before the newer one lands.
    async function resizeImported(event: Resize, name: string): Promise<void> {
      const id = event.linkedDesignId;
      if (inFlightDesigns.current.has(id)) {
        pendingImported.current.set(id, event);
        return;
      }
      inFlightDesigns.current.add(id);
      let saved: Awaited<ReturnType<typeof saveImportedFootprint>> | undefined;
      // Each bin's turn is decided once per run, against the design as the
      // run found it: siblings move only when the run ends, so their previous
      // sizes still match it, and a bin's own later sizes were never stored.
      const turns = new Map<string, boolean>();
      let designBefore: { width: number; depth: number } | undefined;
      let last = event;
      try {
        for (let next: Resize | undefined = event; next;) {
          last = next;
          pendingImported.current.delete(id);
          const turned = turns.get(next.binId);
          saved = await saveImportedFootprint(
            id,
            next.newDimensions,
            turned === undefined ? { previous: next.previousDimensions, designBefore } : { turned }
          );
          if (isOk(saved)) {
            turns.set(next.binId, saved.value.turned);
            designBefore ??= saved.value.before;
            if (pendingImported.current.has(id)) {
              completeInHistory(next, saved.value.footprint, [saved.value.before]);
            }
          }
          if (next.step !== undefined && !next.restored) {
            (isOk(saved) ? noteImportedStored : forgetResize)(next.step, id);
          }
          next = pendingImported.current.get(id);
        }
      } finally {
        inFlightDesigns.current.delete(id);
        pendingImported.current.delete(id);
      }
      if (saved && isOk(saved)) {
        emitSyncEvent({
          type: 'design-saved',
          designId: id,
          dimensions: saved.value.footprint,
          fromResize: { step: last.step, restored: last.restored !== undefined },
        });
        if (last.restored) return;
        addToastRef.current({
          message: tRef.current('designLinking.toast.designUpdated', { name }),
          type: 'success',
          duration: 2000,
        });
        return;
      }
      addToastRef.current({
        message: tRef.current('designLinking.toast.designUpdateFailed'),
        type: 'error',
        duration: 3000,
      });
    }

    async function handleBinResized(event: Resize, again?: Replaced): Promise<void> {
      const { linkedDesignId } = event;

      const ref = registryRef.current.find((r) => r.id === linkedDesignId);
      if (ref?.kind === 'importedMesh') {
        const settled = !inFlightDesigns.current.has(linkedDesignId);
        if (event.restored && settled && dimensionsFitAllowingRotation(ref, event.newDimensions))
          return;
        await resizeImported(event, ref.name);
        return;
      }
      newestResize.current.set(linkedDesignId, event);
      // Read now, since an edit can come while the write waits for its turn.
      const { params: shownBefore } = useDesignerStore.getState();
      const last = lastSizes.get(linkedDesignId);
      const unsaved = [...turns].find(([other]) => other.binId === event.binId);
      const turned = again
        ? again.turned
        : unsaved
          ? unsaved[1]
          : ref &&
            standsTurned(event.previousDimensions, [ref, ...earlierFootprints(linkedDesignId)]);
      turns.set(event, turned);
      try {
        await queueDesignWrite(() => {
          const now = lastSizes.get(linkedDesignId);
          const waited = { turned, now: now === last ? undefined : now, again };
          return resizeDesign(event, shownBefore, waited);
        });
      } finally {
        turns.delete(event);
      }
      const replaced = replacedResize.current.get(linkedDesignId);
      if (!replaced || newestResize.current.get(linkedDesignId) !== event) return;
      // This size was refused, so the design keeps the one before it, which the other bins still need
      replacedResize.current.delete(linkedDesignId);
      await handleBinResized(replaced.event, replaced);
    }

    /** False when an edit of the design is still not in storage. */
    async function resizeDesign(
      event: Resize,
      shownBefore: BinParams,
      { turned, now, again }: Waited
    ): Promise<boolean> {
      const { binId, linkedDesignId, step, restored } = event;
      // Asked again after each wait: a newer resize or an undo speaks for the design then.
      const isNewest = (): boolean => newestResize.current.get(linkedDesignId) === event;
      const undone = restored && resizesIn(restored.step).get(linkedDesignId)?.stored;
      const forget = (): void => {
        if (!restored && step !== undefined) forgetResize(step, linkedDesignId);
      };

      const refusedBySupport = (size: SyncableDimensions, designBefore: Footprints): boolean => {
        const blocker = resizeBlockedBySupport(
          layoutRef.current,
          linkedDesignId,
          size,
          designBefore
        );
        if (!blocker) return false;
        addToastRef.current({
          message: getPlacementErrorMessage(
            tRef.current,
            blocker.result.reason,
            blocker.result.blockingInfo
          ),
          type: 'info',
          duration: 3000,
        });
        return true;
      };

      // The layout grid holds bins the designer cannot, and sync refuses such a
      // design, so the bin goes back to the size its design still has.
      const refusedByLimits = (
        params: BinParams,
        name: string,
        size: SyncableDimensions
      ): boolean => {
        const limit = resizeLimitBreached(params, size);
        if (!limit) return false;
        // A multi-select resize emits one event per design, so every bin of the
        // design that the drag took to the new size has to go back with it.
        // A drag never changes height, and each bin of a multi-select keeps its
        // own, so only the footprint goes back.
        const restore = {
          width: gridUnits(event.previousDimensions.width),
          depth: gridUnits(event.previousDimensions.depth),
        };
        // The others only from this size: a newer resize can have moved them on already.
        const taken = (b: Bin): boolean =>
          b.linkedDesignId === linkedDesignId &&
          sizedByLinkedDesign(b) &&
          standsOn(b, event.newDimensions);
        joinUndoStep(step, () => {
          const back = new Set(layoutRef.current.bins.filter(taken).map((bin) => bin.id));
          if (isNewest()) back.add(binId);
          for (const id of back) updateBinRef.current(id, restore);
        });
        const putBack = (layout: Layout): Layout =>
          layout.bins.some(taken)
            ? { ...layout, bins: layout.bins.map((b) => (taken(b) ? { ...b, ...restore } : b)) }
            : layout;
        const { amendAfter, amendPast } = useHistoryStore.getState();
        // An undo came back to the size that is refused, and the steps before it have it too.
        if (restored?.direction === 'undo') amendPast(putBack);
        else if (step !== undefined) amendAfter(step, putBack);
        if (!isNewest()) return true;
        addToastRef.current(limitNotice(limit, name, tRef.current));
        return true;
      };

      // An edit that storage refused when the designer closed is newer than the
      // stored design, so the size goes onto it, as in the designer's own retry.
      const unsaved = takeUnsavedEditOf(linkedDesignId);
      const keepUnsaved = (): boolean => {
        if (unsaved) holdUnsavedEdit(unsaved);
        return unsaved === null;
      };

      // Load the full design from IndexedDB
      const designResult = await loadDesign(linkedDesignId);
      if (isErr(designResult)) {
        addToastRef.current({
          message: tRef.current('designLinking.toast.failedToLoad'),
          type: 'error',
          duration: 3000,
        });
        // An edit of a deleted design has nowhere to go.
        return designResult.error.code === 'STORAGE_NOT_FOUND' || keepUnsaved();
      }

      const design = designResult.value;
      // Only bin designs link to layout bins (non-bin items have no `params`).
      if (!design.params) return keepUnsaved();
      const base = unsaved?.params ?? design.params;
      const designName =
        registryRef.current.find((r) => r.id === linkedDesignId)?.name ?? design.name;

      if (restored && !undone) return keepUnsaved();
      // A turned bin's size goes back across the axes of its design, or the design would turn.
      const footprints = [
        { width: base.width, depth: base.depth },
        ...earlierFootprints(linkedDesignId),
      ];
      const swaps = turned ?? standsTurned(event.previousDimensions, footprints);
      const inAxes = (size: SyncableDimensions): SyncableDimensions =>
        swaps ? turnedSize(size) : size;
      const asked = again?.size ?? inAxes(event.newDimensions);
      const newDimensions = undone
        ? extractDesignDimensions(restored.direction === 'undo' ? undone.from : undone.to)
        : now
          ? onTopOf(now, inAxes(event.previousDimensions), asked)
          : asked;
      // An undo or redo has every bin back in place already, and moves none of them after it.
      if (
        refusedByLimits(base, designName, newDimensions) ||
        (!restored && refusedBySupport(newDimensions, footprints))
      ) {
        forget();
        return keepUnsaved();
      }

      const newParams = !undone
        ? paramsAtSize(base, newDimensions)
        : restored.direction === 'undo'
          ? acrossResize(base, undone.to, undone.from)
          : acrossResize(base, undone.from, undone.to);
      // Only the notice waits for it: its code can load slowly.
      const counting = countNewlyClipped(base, newParams);
      const compartmentsTooSmall =
        isErr(validateParamsCompartments(newParams)) && isOk(validateParamsCompartments(base));
      const updateResult = await writeDesignParams(
        linkedDesignId,
        newParams,
        undefined,
        unsaved?.config
      );
      if (isErr(updateResult)) {
        addToastRef.current({
          message: tRef.current('designLinking.toast.designUpdateFailed'),
          type: 'error',
          duration: 3000,
        });
        forget();
        return keepUnsaved();
      }
      const { saved, variants, variantsBefore } = updateResult.value;
      const keepStored = (): void => {
        if (step === undefined || !saved.params) return;
        if (!restored) {
          noteStored(step, linkedDesignId, base, saved.params);
          // A variant in the same step has its parent's size before its own resize is stored.
          for (const { id, params } of variants) {
            const before = variantsBefore.get(id);
            if (params && before) noteStored(step, id, before, params);
          }
        }
        for (const { id, params } of [saved, ...variants]) {
          if (params) noteShapedIn(id, step, params);
        }
      };
      const announceVariants = (): void => {
        for (const variant of variants) {
          // This moves the variant's bin too, so its own resize still to come has to do so again.
          if (variant.params) lastSizes.set(variant.id, extractDesignDimensions(variant.params));
          announceSavedDesign(variant, { step, restored: restored !== undefined });
        }
      };

      // Placement reads supports from the registry, which still holds the
      // old size, so the layout may have changed while the design saved.
      // Checked again in the same step as the registry write, nothing can
      // slip between them.
      if (!restored && refusedBySupport(newDimensions, footprints)) {
        const putBack = await writeDesignParams(linkedDesignId, base);
        if (isOk(putBack)) forget();
        else {
          // The new size is what is stored, so the registry has to say so:
          // the layout then reserves the support the export will print, and
          // flags the bin it now covers.
          keepStored();
          registerDesign(saved);
          announceVariants();
          showInDesigner(saved, shownBefore);
          addToastRef.current({
            message: tRef.current('designLinking.toast.designUpdateFailed'),
            type: 'error',
            duration: 3000,
          });
        }
        return true;
      }
      keepStored();
      // No await from here until the other bins have the size: a bin that is not yet on
      // the registry's new footprint does not get the design's new shape.
      registerDesign(saved);
      lastSizes.set(linkedDesignId, newDimensions);
      announceVariants();
      const inDesigner = showInDesigner(saved, shownBefore);
      if (!isNewest()) {
        replacedResize.current.set(linkedDesignId, {
          event,
          turned: swaps,
          size: newDimensions,
        });
        completeInHistory(event, newDimensions, footprints);
        return true;
      }
      replacedResize.current.delete(linkedDesignId);
      if (restored) return true;

      const announceUpdate = async (toast: ResizeNotice | null): Promise<void> => {
        const effects = { clippedCutouts: await counting, compartmentsTooSmall };
        if (!isNewest()) return;
        if (inDesigner && !left) {
          showDesignerUpdatedDialogRef.current(binId, linkedDesignId, saved.name, effects);
        }
        if (toast === null) return;
        const warnings = resizeWarnings(effects, tRef.current);
        addToastRef.current(
          warnings.length === 0 || inDesigner
            ? toast
            : {
                message: tRef.current('designLinking.toast.withExceptions', {
                  result: toast.message,
                  exceptions: warnings.join('. '),
                }),
                type: 'info',
                duration: 8000,
                action: {
                  label: tRef.current('designLinking.inspector.editDesign'),
                  onClick: () => editLinkedDesignRef.current(linkedDesignId, binId),
                },
              }
        );
      };

      // After a wait the bin has only its own change: the resize before left it
      // alone. With no room for both, it goes with the other bins below.
      const hasSize =
        !now ||
        joinUndoStep(step, () =>
          isOk(updateBinRef.current(binId, createBinSyncUpdate(inAxes(newDimensions))))
        );
      // It then stands on a footprint that the design never had, and its turn shows only there.
      if (!hasSize) noteFootprint(linkedDesignId, asked, newDimensions);
      const stoodOn = hasSize ? footprints : [asked, ...footprints];

      // Cascade to sibling bins (other bins linked to the same design)
      const layout = layoutRef.current;
      const {
        syncable: siblingBins,
        locked: lockedSiblings,
        eligibility,
        allEligible,
      } = planSiblingCascade(
        getBinsLinkedToDesign(layout.bins, linkedDesignId).filter(
          (b) => b.id !== binId || !hasSize
        ),
        newDimensions,
        layout,
        stoodOn
      );

      if (siblingBins.length === 0) {
        if (inDesigner && lockedSiblings.length === 0) {
          await announceUpdate(null);
          return true;
        }
        await announceUpdate({
          message:
            lockedSiblings.length > 0
              ? tRef.current('designLinking.toast.syncSkippedLocked', {
                  count: lockedSiblings.length,
                })
              : tRef.current('designLinking.toast.designUpdated', {
                  name: saved.name,
                }),
          type: lockedSiblings.length > 0 ? 'info' : 'success',
          duration: lockedSiblings.length > 0 ? 3000 : 2000,
        });
        return true;
      }

      if (allEligible) {
        let refused = 0;
        joinUndoStep(step, () => {
          for (const bin of resizeOrder(siblingBins, newDimensions, layout, stoodOn)) {
            const size = acrossTurn(newDimensions, bin, stoodOn);
            if (!isOk(updateBinRef.current(bin.id, createBinSyncUpdate(size)))) refused += 1;
          }
        });
        await announceUpdate(
          cascadeNotice(
            { resized: siblingBins.length - refused, refused, locked: lockedSiblings.length },
            tRef.current
          )
        );
      } else {
        const tells = !inDesigner && (compartmentsTooSmall || (await counting) > 0);
        await announceUpdate(
          tells
            ? {
                message: tRef.current('designLinking.toast.designUpdated', { name: saved.name }),
                type: 'success',
                duration: 2000,
              }
            : null
        );
        // The layout asks again when it opens.
        if (left || !isNewest()) return true;
        const comparison = compareDimensions(newDimensions, extractBinDimensions(siblingBins[0]));
        const siblingIds = siblingBins.map((b) => b.id);

        showSyncDialogRef.current(
          siblingIds,
          linkedDesignId,
          saved.name,
          comparison,
          eligibility,
          false
        );
      }
      return true;
    }
  }, [
    layoutRef,
    tRef,
    updateBinRef,
    addToastRef,
    showSyncDialogRef,
    showDesignerUpdatedDialogRef,
    editLinkedDesignRef,
    registryRef,
  ]);
}
