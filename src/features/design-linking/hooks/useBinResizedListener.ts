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
import { useMutations } from '@/shared/contexts';
import { useLatestRef, useLayoutRef } from '@/shared/hooks';
import type { BinParams } from '@/features/bin-designer';
import {
  announceSavedDesign,
  countNewlyClipped,
  designItem,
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
import { useTranslation } from '@/i18n';
import { getPlacementErrorMessage } from '@/shared/utils/validation';
import { forgetUnsaved } from '@/shared/pwa/saveBeforeReload';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { isSameValue } from '@/shared/utils/isSameValue';
import { emitSyncEvent } from '../events';
import { useLinkingStore } from '../store';
import { importedResizer } from './importedFootprint';
import { cascadeNotice, limitNotice, resizeWarnings } from '../domain/resizeWarnings';
import type { ResizeNotice } from '../domain/resizeWarnings';
import { putBackRefused, takeBackStored } from './refusedResize';
import { withOwnSizes } from './variantSizes';
import { onResize } from './onResize';
import { completeStep, leftLayout } from './resizeStep';
import type { Resize } from './resizeStep';
import { useBinLinking } from './useBinLinking';
import type { SyncableDimensions } from '../types';
import {
  getBinsLinkedToDesign,
  compareDimensions,
  extractBinDimensions,
  createBinSyncUpdate,
  acrossStored,
  atLeastMinHeight,
  extractDesignDimensions,
  forgetResize,
  holdStep,
  isUndone,
  noteShapedIn,
  noteStored,
  noteVariantStored,
  planSiblingCascade,
  resizeBlockedBySupport,
  resizeLimitBreached,
  resizeOrder,
  resizesIn,
  acrossTurn,
  onTopOf,
  turnedSince,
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

/** A size that the design did not take, and the one that its bin had before. Both in the design's axes. */
interface Refusal {
  readonly size: SyncableDimensions;
  readonly was: SyncableDimensions;
}

const isOfSameBin = (a: Resize, b: Resize): boolean =>
  a.binId === b.binId && a.linkedDesignId === b.linkedDesignId && a.layoutId === b.layoutId;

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

  // A resize that a newer one of its design replaced moves no other bin and shows no notice
  const newestResize = useRef(new Map<string, Resize>());
  const replacedResize = useRef(new Map<string, Replaced>());

  useEffect(() => {
    let left = false;
    const imported = importedResizer({
      t: (...args) => tRef.current(...args),
      addToast: (toast) => addToastRef.current(toast),
      updateBin: (id, to) => updateBinRef.current(id, to),
    });
    const lastSizes = new Map<string, SyncableDimensions>();
    // By the resizes that came before the answer: they start from the refused size.
    const refusals = new WeakMap<Resize, Refusal>();
    // Until a resize is saved, the registry has the size from before it, so the next
    // resize of the same bin takes its turn from here.
    const turns = new Map<Resize, boolean | undefined>();
    const off = onResize(
      (resize) => {
        useLinkingStore.getState().dropSyncDialogs(resize.linkedDesignId);
        const settled = resize.step === undefined ? undefined : holdStep(resize.step);
        void handleBinResized(resize).finally(settled);
      },
      (id) => registryRef.current.find((ref) => ref.id === id)
    );
    return () => {
      left = true;
      off();
    };

    async function handleBinResized(event: Resize, again?: Replaced): Promise<void> {
      const { linkedDesignId } = event;

      const ref = registryRef.current.find((r) => r.id === linkedDesignId);
      if (ref?.kind === 'importedMesh') {
        await imported.resize(event, ref);
        return;
      }
      newestResize.current.set(linkedDesignId, event);
      // Read now, since an edit can come while the write waits for its turn.
      const { params: shownBefore } = useDesignerStore.getState();
      const last = lastSizes.get(linkedDesignId);
      const { previousDimensions: from } = event;
      const unsaved = [...turns].filter(([other]) => isOfSameBin(other, event)).at(-1);
      // The bin can have been turned since then, and none stands turned on a square.
      const standsSince = (was: boolean, then: SyncableDimensions): boolean =>
        from.width !== from.depth && turnedSince(was, then, from);
      const turned = again
        ? again.turned
        : unsaved
          ? unsaved[1] === undefined
            ? undefined
            : standsSince(unsaved[1], unsaved[0].newDimensions)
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
      replacedResize.current.delete(linkedDesignId);
      // An undo or redo has every bin in place, also when it found nothing left to write.
      if (event.restored) return;
      // This size was refused, so the design keeps the one before it, which the other bins still need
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

      const announceSize = (params: BinParams): void =>
        emitSyncEvent({
          type: 'design-saved',
          designId: linkedDesignId,
          dimensions: extractDesignDimensions(params),
          ...(leftLayout(event) ? {} : { fromResize: { step, restored: false } }),
        });
      // Nothing else tells the bins of such a step that they are behind the design.
      const catchUp = (params: BinParams): void => {
        if (event.isHeld && isNewest()) announceSize(params);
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
        if (restored && leftLayout(event)) announceSize(params);
        else putBackRefused(event, isNewest(), updateBinRef.current);
        if (isNewest()) addToastRef.current(limitNotice(limit, name, tRef.current));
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

      if (restored && !undone) {
        catchUp(base);
        return keepUnsaved();
      }
      // A turned bin's size goes back across the axes of its design, or the design would turn.
      const footprints = [
        { width: base.width, depth: base.depth },
        ...earlierFootprints(linkedDesignId),
      ];
      const swaps = turned ?? standsTurned(event.previousDimensions, footprints);
      const inAxes = (size: SyncableDimensions): SyncableDimensions =>
        swaps ? turnedSize(size) : size;
      const asked = again?.size ?? inAxes(event.newDimensions);
      const takenBack =
        undone &&
        ((params: BinParams) => acrossStored(params, undone, restored.direction, design.overrides));
      const before = inAxes(event.previousDimensions);
      const refusal = refusals.get(event);
      const isAfterRefusal = refusal !== undefined && isSameValue(refusal.size, before);
      const was = isAfterRefusal ? refusal.was : before;
      const newDimensions = takenBack
        ? extractDesignDimensions(takenBack(base))
        : atLeastMinHeight(
            base,
            now || event.isHeld || isAfterRefusal
              ? onTopOf(now ?? extractDesignDimensions(base), was, asked)
              : asked
          );
      const refuse = (kept: BinParams): void => {
        forget();
        for (const other of restored ? [] : turns.keys()) {
          if (other !== event && isOfSameBin(other, event)) {
            refusals.set(other, { size: asked, was });
          }
        }
        catchUp(kept);
      };
      // An undo or redo has every bin back in place already, and moves none of them after it.
      if (
        refusedByLimits(base, designName, newDimensions) ||
        (!restored && refusedBySupport(newDimensions, footprints))
      ) {
        refuse(base);
        return keepUnsaved();
      }

      const newParams = takenBack ? takenBack(base) : paramsAtSize(base, newDimensions);
      // The undo of a parent can have brought its variant back already.
      if (restored && isSameValue(newParams, base)) {
        catchUp(base);
        return keepUnsaved();
      }
      // Only the notice waits for it: its code can load slowly.
      const counting = countNewlyClipped(base, newParams);
      const compartmentsTooSmall =
        isErr(validateParamsCompartments(newParams)) && isOk(validateParamsCompartments(base));
      const updateResult = await writeDesignParams(
        linkedDesignId,
        newParams,
        undefined,
        unsaved?.config,
        design
      );
      if (isOk(updateResult) && updateResult.value.isOvertaken) {
        // Another tab stored an edit since the load, and the size goes onto that one.
        keepUnsaved();
        return resizeDesign(event, shownBefore, { turned, now, again });
      }
      if (isErr(updateResult)) {
        addToastRef.current({
          message: tRef.current('designLinking.toast.designUpdateFailed'),
          type: 'error',
          duration: 3000,
        });
        forget();
        return keepUnsaved();
      }
      if (unsaved) forgetUnsaved(designItem(linkedDesignId));
      const { saved, variantsBefore } = updateResult.value;
      const { variants, failed } = restored
        ? await withOwnSizes(updateResult.value, restored)
        : { variants: updateResult.value.variants, failed: [] };
      // The variant's own undo tries again and speaks for itself, when it still waits.
      const waits = [...turns.keys()].map((other) => other.linkedDesignId);
      if (failed.some((id) => !waits.includes(id))) {
        addToastRef.current({
          message: tRef.current('designLinking.toast.designUpdateFailed'),
          type: 'error',
          duration: 3000,
        });
      }
      const keepStored = (): void => {
        if (step === undefined || !saved.params) return;
        if (!restored) {
          noteStored(step, linkedDesignId, base, saved.params, design.overrides);
          // A variant in the same step has its parent's size before its own resize is stored.
          for (const { id, params, overrides } of variants) {
            const before = variantsBefore.get(id);
            if (!params || !before) continue;
            const bin = layoutRef.current.bins.find(
              (b) => b.linkedDesignId === id && sizedByLinkedDesign(b)
            );
            noteVariantStored(step, { id, binId: bin?.id ?? binId }, before, params, overrides);
          }
        }
        for (const { id, params } of [saved, ...variants]) {
          if (params) noteShapedIn(id, step, params);
        }
      };
      const announceVariants = (): void => {
        // The undo has their bins back in place already, so only the redo needs the new size.
        const undoneSince = !restored && isUndone(step);
        for (const variant of variants) {
          const { id, params } = variant;
          const before = variantsBefore.get(id);
          if (params) {
            const size = extractDesignDimensions(params);
            // This moves the variant's bin too, so its own resize still to come has to do so again.
            lastSizes.set(id, size);
            // A resize of the variant that came meanwhile starts from this size, so its undo needs it.
            if (before) {
              completeStep(event, { id, size, before: [before] }, undefined, updateBinRef.current);
            }
          }
          const stored = restored && resizesIn(restored.step).get(id)?.stored;
          showInDesigner(
            variant,
            shownBefore,
            stored &&
              ((edited) => acrossStored(edited, stored, restored.direction, variant.overrides))
          );
          const isBack = restored !== undefined && !event.isHeld && !leftLayout(event);
          announceSavedDesign(variant, { step, restored: isBack || undoneSince });
        }
      };

      // Placement reads supports from the registry, which still holds the
      // old size, so the layout may have changed while the design saved.
      // Checked again in the same step as the registry write, nothing can
      // slip between them.
      if (!restored && refusedBySupport(newDimensions, footprints)) {
        const to = saved.params ?? newParams;
        const claims = design.overrides?.dimensions;
        if (await takeBackStored(linkedDesignId, { from: base, to, claims })) {
          // Another tab can have stored an edit since the load.
          const kept = await loadDesign(linkedDesignId);
          refuse((isOk(kept) && kept.value.params) || base);
        } else {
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
      const inDesigner = showInDesigner(saved, shownBefore, takenBack);
      if (!isNewest()) {
        replacedResize.current.set(linkedDesignId, {
          event,
          turned: swaps,
          size: newDimensions,
        });
        const design = { id: linkedDesignId, size: newDimensions, before: footprints };
        const newest = newestResize.current.get(linkedDesignId);
        completeStep(event, design, newest, updateBinRef.current);
        return true;
      }
      replacedResize.current.delete(linkedDesignId);
      if (restored) {
        // In a layout that opened since, no undo put the bins back either.
        if (event.isHeld || leftLayout(event)) announceSize(saved.params ?? newParams);
        return true;
      }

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

      // After a wait the bin has only its own change: the resize before left it alone,
      // or it was behind its design. With no room for both, it goes with the other bins below.
      const placed = layoutRef.current.bins.find((b) => b.id === binId);
      const isUnlinked = placed !== undefined && placed.linkedDesignId !== linkedDesignId;
      const isTurned = placed ? turnedSince(swaps, event.newDimensions, placed) : swaps;
      const size = isTurned ? turnedSize(newDimensions) : newDimensions;
      const hasSize =
        !isUnlinked &&
        !leftLayout(event) &&
        ((!now && isSameValue(newDimensions, asked)) ||
          joinUndoStep(step, () => isOk(updateBinRef.current(binId, createBinSyncUpdate(size)))));
      // It then stands on a footprint that the design never had, and its turn shows only there.
      if (!hasSize && !isUnlinked) noteFootprint(linkedDesignId, asked, newDimensions);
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
