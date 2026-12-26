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
import type { ToastType } from '@/core/store/toast';
import { currentUndoStep, joinUndoStep } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useMutations } from '@/shared/contexts';
import { useLatestRef, useLayoutRef } from '@/shared/hooks';
import type { BinParams } from '@/features/bin-designer';
import {
  announceSavedDesign,
  countNewlyClipped,
  holdUnsavedEdit,
  paramsAtSize,
  queueDesignWrite,
  showInDesigner,
  takeUnsavedEditOf,
  validateParamsCompartments,
  registerDesign,
  DESIGNER_CONSTRAINTS,
  useCustomBins,
  useDesignerStore,
  loadDesign,
  writeDesignParams,
} from '@/features/bin-designer';
import { isErr, isOk } from '@/core/result';
import { gridUnits } from '@/core/types';
import type { Bin } from '@/core/types';
import { useTranslation } from '@/i18n';
import { getPlacementErrorMessage } from '@/shared/utils/validation';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { emitSyncEvent, onSyncEvent } from '../events';
import type { BinResizedEvent } from '../events';
import { useLinkingStore } from '../store';
import { saveImportedFootprint } from './importedFootprint';
import { resizeWarnings } from '../domain/resizeWarnings';
import { useBinLinking } from './useBinLinking';
import {
  getBinsLinkedToDesign,
  compareDimensions,
  extractBinDimensions,
  createBinSyncUpdate,
  acrossResize,
  dimensionsFitAllowingRotation,
  extractDesignDimensions,
  forgetResize,
  noteResize,
  noteSizedIn,
  noteStored,
  planSiblingCascade,
  resizeBlockedBySupport,
  resizeLimitBreached,
  resizeOrder,
  resizesIn,
} from '../domain';

/** A resize with the undo step that it belongs to, read when it happens: later edits add steps. */
type Resize = BinResizedEvent & { readonly step: number | undefined };

function resizeOf(event: BinResizedEvent): Resize {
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

interface UpdateToast {
  readonly message: string;
  readonly type: ToastType;
  readonly duration: number;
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
  const replacedResize = useRef(new Map<string, Resize>());

  useEffect(() => {
    let left = false;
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
          fromResize: {
            step: last.step,
            ...(last.restored && designBefore
              ? { restoredFrom: { ...designBefore, height: event.previousDimensions.height } }
              : {}),
          },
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

    async function handleBinResized(event: Resize): Promise<void> {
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
      await queueDesignWrite(() => resizeDesign(event, shownBefore));
      const replaced = replacedResize.current.get(linkedDesignId);
      if (!replaced || newestResize.current.get(linkedDesignId) !== event) return;
      // This size was refused, so the design keeps the one before it, which the other bins still need
      replacedResize.current.delete(linkedDesignId);
      await handleBinResized(replaced);
    }

    /** False when an edit of the design is still not in storage. */
    async function resizeDesign(event: Resize, shownBefore: BinParams): Promise<boolean> {
      const { binId, linkedDesignId, step, restored } = event;
      // Asked again after each wait: a newer resize or an undo speaks for the design then.
      const isNewest = (): boolean => newestResize.current.get(linkedDesignId) === event;
      const undone = restored && resizesIn(restored.step).get(linkedDesignId)?.stored;
      // A bin can stand turned to its design, so undo takes the size of the design itself.
      const newDimensions = undone
        ? extractDesignDimensions(restored.direction === 'undo' ? undone.from : undone.to)
        : event.newDimensions;
      const forget = (): void => {
        if (!restored && step !== undefined) forgetResize(step, linkedDesignId);
      };

      const refusedBySupport = (): boolean => {
        const blocker = resizeBlockedBySupport(layoutRef.current, linkedDesignId, newDimensions);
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
      const refusedByLimits = (params: BinParams, name: string): boolean => {
        const limit = resizeLimitBreached(params, newDimensions);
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
          b.width === event.newDimensions.width &&
          b.depth === event.newDimensions.depth;
        joinUndoStep(step, () => {
          const back = new Set(layoutRef.current.bins.filter(taken).map((bin) => bin.id));
          if (isNewest()) back.add(binId);
          for (const id of back) updateBinRef.current(id, restore);
        });
        if (step !== undefined) {
          useHistoryStore.getState().amendAfter(step, (layout) =>
            layout.bins.some(taken)
              ? {
                  ...layout,
                  bins: layout.bins.map((b) => (taken(b) ? { ...b, ...restore } : b)),
                }
              : layout
          );
        }
        if (!isNewest()) return true;
        const { MAX_DIMENSION, MAX_FOOTPRINT, MAX_PATTERN_DIMENSION } = DESIGNER_CONSTRAINTS;
        addToastRef.current({
          message:
            limit === 'pattern'
              ? tRef.current('designLinking.toast.resizePastPatternLimit', {
                  name,
                  max: MAX_PATTERN_DIMENSION,
                })
              : tRef.current('designLinking.toast.resizePastSizeLimit', {
                  name,
                  max: MAX_DIMENSION,
                  area: MAX_FOOTPRINT,
                }),
          type: 'info',
          duration: 4000,
        });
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
      if (refusedByLimits(base, designName) || refusedBySupport()) {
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
      const { saved, variants } = updateResult.value;
      const keepStored = (): void => {
        if (step === undefined || !saved.params) return;
        if (!restored) noteStored(step, linkedDesignId, base, saved.params);
        noteSizedIn(linkedDesignId, step, saved.params);
      };
      const announceVariants = (): void => {
        for (const variant of variants) {
          const old = registryRef.current.find((r) => r.id === variant.id);
          announceSavedDesign(variant, {
            step,
            ...(restored && old
              ? { restoredFrom: { width: old.width, depth: old.depth, height: old.height } }
              : {}),
          });
        }
      };

      // Placement reads supports from the registry, which still holds the
      // old size, so the layout may have changed while the design saved.
      // Checked again in the same step as the registry write, nothing can
      // slip between them.
      if (refusedBySupport()) {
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
      announceVariants();
      const inDesigner = showInDesigner(saved, shownBefore);
      if (!isNewest()) {
        replacedResize.current.set(linkedDesignId, event);
        return true;
      }
      replacedResize.current.delete(linkedDesignId);

      const announceUpdate = async (toast: UpdateToast | null): Promise<void> => {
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

      // Cascade to sibling bins (other bins linked to the same design)
      const layout = layoutRef.current;
      const {
        syncable: siblingBins,
        locked: lockedSiblings,
        eligibility,
        allEligible,
      } = planSiblingCascade(
        getBinsLinkedToDesign(layout.bins, linkedDesignId).filter(
          (b) =>
            b.id !== binId &&
            // The undo step moved the others itself, but for a size that they took after it.
            (!restored || dimensionsFitAllowingRotation(extractBinDimensions(b), base))
        ),
        newDimensions,
        layout
      );

      const resizeSiblings = (): number => {
        const syncUpdate = createBinSyncUpdate(newDimensions);
        let refused = 0;
        joinUndoStep(step, () => {
          for (const bin of resizeOrder(siblingBins, newDimensions, layout)) {
            if (!isOk(updateBinRef.current(bin.id, syncUpdate))) refused += 1;
          }
        });
        return refused;
      };

      if (restored) {
        if (allEligible) resizeSiblings();
        return true;
      }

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
        const refused = resizeSiblings();
        await announceUpdate(
          refused > 0
            ? {
                message: tRef.current('designLinking.toast.withExceptions', {
                  result: tRef.current('designLinking.toast.cascadedResize', {
                    count: siblingBins.length - refused,
                  }),
                  exceptions: tRef.current('designLinking.toast.refusedNoRoom', {
                    count: refused,
                  }),
                }),
                type: 'info',
                duration: 4000,
              }
            : {
                message:
                  lockedSiblings.length > 0
                    ? tRef.current('designLinking.toast.withExceptions', {
                        result: tRef.current('designLinking.toast.cascadedResize', {
                          count: siblingBins.length,
                        }),
                        exceptions: tRef.current('designLinking.toast.syncSkippedLocked', {
                          count: lockedSiblings.length,
                        }),
                      })
                    : tRef.current('designLinking.toast.cascadedResize', {
                        count: siblingBins.length,
                      }),
                type: 'success',
                duration: 2000,
              }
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
