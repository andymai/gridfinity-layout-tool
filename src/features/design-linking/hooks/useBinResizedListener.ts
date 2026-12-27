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
 * Mount once at app level (in DesignLinkingDialogs).
 */

import { useEffect, useRef } from 'react';
import { useToastStore } from '@/core/store';
import type { ToastType } from '@/core/store/toast';
import { batch } from '@/core/cqrs';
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
  DESIGNER_CONSTRAINTS,
  useCustomBins,
  useDesignerStore,
  loadDesign,
  writeDesignParams,
} from '@/features/bin-designer';
import { isErr, isOk } from '@/core/result';
import { gridUnits } from '@/core/types';
import { useTranslation } from '@/i18n';
import { getPlacementErrorMessage } from '@/shared/utils/validation';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { emitSyncEvent, onSyncEvent } from '../events';
import type { BinResizedEvent } from '../events';
import { heldResizes, takeHeldResizes } from '../events/heldResizes';
import { useLinkingStore } from '../store';
import { saveImportedFootprint } from './importedFootprint';
import { resizeWarnings } from '../domain/resizeWarnings';
import { useBinLinking } from './useBinLinking';
import type { SyncableDimensions } from '../types';
import {
  getBinsLinkedToDesign,
  compareDimensions,
  extractBinDimensions,
  createBinSyncUpdate,
  planSiblingCascade,
  resizeBlockedBySupport,
  resizeLimitBreached,
  resizeOrder,
  acrossTurn,
  onTopOf,
  turnedSince,
  turnedSize,
  standsTurned,
} from '../domain';
import type { Footprints } from '../domain/syncOperations';

interface UpdateToast {
  readonly message: string;
  readonly type: ToastType;
  readonly duration: number;
}

/** What a resize has to know about the time that it waited for the write before it. */
interface Waited {
  /** Whether its bin stands turned. Unknown for a design that is not in the registry. */
  readonly turned: boolean | undefined;
  /** The size that another resize gave the design since. */
  readonly now: SyncableDimensions | undefined;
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
  const pendingImported = useRef(new Map<string, BinResizedEvent>());

  useEffect(() => {
    let left = false;
    const lastSizes = new Map<string, SyncableDimensions>();
    const waiting = new Set<BinResizedEvent>();
    // Until a resize is saved, the registry has the size from before it, so the next
    // resize of the same bin takes its turn from here.
    const turns = new Map<BinResizedEvent, boolean | undefined>();
    // The size from before a refused resize, for the next one of the same bin.
    const firstSizes = new WeakMap<BinResizedEvent, SyncableDimensions>();
    let off = (): void => {};
    const start = (): void => {
      if (left) return;
      off = onSyncEvent<BinResizedEvent>('bin-resized', (event) => {
        void handleBinResized(event);
      });
      for (const event of takeHeldResizes()) void handleBinResized(event);
    };
    // An edit that the designer still saves is newer than the held resizes, and only its save
    // shows which of them it replaces. The hold keeps the resizes that come in the meantime.
    if (heldResizes().length === 0) start();
    else void queueDesignWrite(() => Promise.resolve(true)).then(start);
    return () => {
      left = true;
      off();
    };

    // A resize that lands while its design saves is kept, newest only, and
    // saved after it; announcing each save in turn would size the bin back to
    // the older footprint before the newer one lands.
    async function resizeImported(event: BinResizedEvent, name: string): Promise<void> {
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
      try {
        for (let next: BinResizedEvent | undefined = event; next;) {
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
        emitSyncEvent({ type: 'design-saved', designId: id, dimensions: saved.value.footprint });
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

    async function handleBinResized(event: BinResizedEvent): Promise<void> {
      const { linkedDesignId } = event;

      const ref = registryRef.current.find((r) => r.id === linkedDesignId);
      if (ref?.kind === 'importedMesh') {
        await resizeImported(event, ref.name);
        return;
      }
      // Read now, since an edit can come while the write waits for its turn.
      const { params: shownBefore } = useDesignerStore.getState();
      const last = lastSizes.get(linkedDesignId);
      const unsaved = [...turns].findLast(([other]) => other.binId === event.binId);
      const turned = unsaved
        ? unsaved[1] === undefined
          ? undefined
          : turnedSince(unsaved[1], unsaved[0].newDimensions, event.previousDimensions)
        : ref &&
          standsTurned(event.previousDimensions, [ref, ...earlierFootprints(linkedDesignId)]);
      turns.set(event, turned);
      waiting.add(event);
      try {
        await queueDesignWrite(() => {
          waiting.delete(event);
          const now = lastSizes.get(linkedDesignId);
          return resizeDesign(event, shownBefore, { turned, now: now === last ? undefined : now });
        });
      } finally {
        waiting.delete(event);
        turns.delete(event);
      }
    }

    /** False when an edit of the design is still not in storage. */
    async function resizeDesign(
      event: BinResizedEvent,
      shownBefore: BinParams,
      { turned, now }: Waited
    ): Promise<boolean> {
      const { binId, linkedDesignId } = event;
      // The bin has the size of its next resize by now, which decides where it goes.
      const nextOfBin = () => [...waiting].find((other) => other.binId === binId);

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
        const first = firstSizes.get(event) ?? event.previousDimensions;
        const restore = { width: gridUnits(first.width), depth: gridUnits(first.depth) };
        const next = nextOfBin();
        if (next) firstSizes.set(next, first);
        const grown = layoutRef.current.bins.filter(
          (b) =>
            b.id !== binId &&
            b.linkedDesignId === linkedDesignId &&
            sizedByLinkedDesign(b) &&
            b.width === event.newDimensions.width &&
            b.depth === event.newDimensions.depth
        );
        batch(() => {
          if (!next) updateBinRef.current(binId, restore);
          for (const bin of grown) updateBinRef.current(bin.id, restore);
        });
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

      // A turned bin's size goes back across the axes of its design, or the design would turn.
      const footprints = [
        { width: base.width, depth: base.depth },
        ...earlierFootprints(linkedDesignId),
      ];
      const swaps = turned ?? standsTurned(event.previousDimensions, footprints);
      const inAxes = (size: SyncableDimensions): SyncableDimensions =>
        swaps ? turnedSize(size) : size;
      const asked = inAxes(event.newDimensions);
      const newDimensions = now ? onTopOf(now, inAxes(event.previousDimensions), asked) : asked;
      if (
        refusedByLimits(base, designName, newDimensions) ||
        refusedBySupport(newDimensions, footprints)
      ) {
        return keepUnsaved();
      }

      const newParams = paramsAtSize(base, newDimensions);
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
        return keepUnsaved();
      }
      const { saved, variants } = updateResult.value;

      // Placement reads supports from the registry, which still holds the
      // old size, so the layout may have changed while the design saved.
      // Checked again in the same step as the registry write, nothing can
      // slip between them.
      if (refusedBySupport(newDimensions, footprints)) {
        const restored = await writeDesignParams(linkedDesignId, base);
        if (isErr(restored)) {
          // The new size is what is stored, so the registry has to say so:
          // the layout then reserves the support the export will print, and
          // flags the bin it now covers.
          registerDesign(saved);
          for (const variant of variants) announceSavedDesign(variant);
          showInDesigner(saved, shownBefore);
          addToastRef.current({
            message: tRef.current('designLinking.toast.designUpdateFailed'),
            type: 'error',
            duration: 3000,
          });
        }
        return true;
      }
      // No await from here until the other bins have the size: a bin that is not yet on
      // the registry's new footprint does not get the design's new shape.
      registerDesign(saved);
      lastSizes.set(linkedDesignId, newDimensions);
      for (const variant of variants) announceSavedDesign(variant);
      const inDesigner = showInDesigner(saved, shownBefore);

      const announceUpdate = async (toast: UpdateToast | null): Promise<void> => {
        const effects = { clippedCutouts: await counting, compartmentsTooSmall };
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
      const placed = layoutRef.current.bins.find((b) => b.id === binId);
      const turnedNow = placed ? turnedSince(swaps, event.newDimensions, placed) : swaps;
      const size = turnedNow ? turnedSize(newDimensions) : newDimensions;
      const hasSize =
        !now ||
        nextOfBin() !== undefined ||
        isOk(updateBinRef.current(binId, createBinSyncUpdate(size)));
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
          (b) => (b.id !== binId || !hasSize) && ![...waiting].some((other) => other.binId === b.id)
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
        batch(() => {
          for (const bin of resizeOrder(siblingBins, newDimensions, layout, stoodOn)) {
            const size = acrossTurn(newDimensions, bin, stoodOn);
            if (!isOk(updateBinRef.current(bin.id, createBinSyncUpdate(size)))) refused += 1;
          }
        });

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
        if (left) return true;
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
