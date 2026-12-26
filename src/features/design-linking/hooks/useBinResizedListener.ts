/**
 * Listener for bin-resized events -- cascades dimension changes to linked designs and sibling bins.
 *
 * When a layout bin with a linked design is resized, this hook:
 * 1. Updates the design dimensions in IndexedDB + registry. Cutouts keep their
 *    place in mm, as in the designer, and the notice counts those that the new
 *    size cuts off
 * 2. Cascades the new dimensions to all other bins linked to the same design
 *    -- if some can't fit, shows the SyncDimensionsDialog
 *
 * Mount once at app level (in DesignLinkingDialogs).
 */

import { useEffect, useRef } from 'react';
import { useToastStore } from '@/core/store';
import type { ToastType } from '@/core/store/toast';
import { nameAfterResize } from '@/shared/utils/sizeName';
import { batch } from '@/core/cqrs';
import { useMutations } from '@/shared/contexts';
import { useLatestRef, useLayoutRef } from '@/shared/hooks';
import type { BinParams } from '@/features/bin-designer';
import {
  announceSavedDesign,
  countNewlyClipped,
  paramsAtSize,
  registerDesign,
  DESIGNER_CONSTRAINTS,
  useCustomBins,
  useDesignerStore,
  loadDesign,
  saveClosedDesigner,
  writeDesignParams,
} from '@/features/bin-designer';
import { isErr, isOk } from '@/core/result';
import { gridUnits } from '@/core/types';
import { useTranslation } from '@/i18n';
import { getPlacementErrorMessage } from '@/shared/utils/validation';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { emitSyncEvent, onSyncEvent } from '../events';
import type { BinResizedEvent } from '../events';
import { useLinkingStore } from '../store';
import { saveImportedFootprint } from './importedFootprint';
import { useBinLinking } from './useBinLinking';
import {
  getBinsLinkedToDesign,
  compareDimensions,
  extractBinDimensions,
  createBinSyncUpdate,
  planSiblingCascade,
  resizeBlockedBySupport,
  resizeLimitBreached,
  resizeOrder,
} from '../domain';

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
  const noteClippedCutouts = useLinkingStore((s) => s.noteClippedCutouts);
  const { editLinkedDesign } = useBinLinking();
  const registry = useCustomBins();

  const layoutRef = useLayoutRef();
  const tRef = useLatestRef(t);
  const updateBinRef = useLatestRef(updateBin);
  const addToastRef = useLatestRef(addToast);
  const showSyncDialogRef = useLatestRef(showSyncDialog);
  const showDesignerUpdatedDialogRef = useLatestRef(showDesignerUpdatedDialog);
  const noteClippedCutoutsRef = useLatestRef(noteClippedCutouts);
  const editLinkedDesignRef = useLatestRef(editLinkedDesign);
  const registryRef = useLatestRef(registry);

  // Guard against concurrent processing of the same design
  const inFlightDesigns = useRef(new Set<string>());
  const pendingImported = useRef(new Map<string, BinResizedEvent>());

  useEffect(() => {
    return onSyncEvent<BinResizedEvent>('bin-resized', (event) => {
      void handleBinResized(event);
    });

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
      const { binId, linkedDesignId, newDimensions } = event;

      const ref = registryRef.current.find((r) => r.id === linkedDesignId);
      if (ref?.kind === 'importedMesh') {
        await resizeImported(event, ref.name);
        return;
      }

      // Skip if already processing this design (prevents concurrent IDB writes)
      if (inFlightDesigns.current.has(linkedDesignId)) return;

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
        const grown = layoutRef.current.bins.filter(
          (b) =>
            b.id !== binId &&
            b.linkedDesignId === linkedDesignId &&
            sizedByLinkedDesign(b) &&
            b.width === newDimensions.width &&
            b.depth === newDimensions.depth
        );
        batch(() => {
          updateBinRef.current(binId, restore);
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

      // The designer's store keeps its design after the page closes, and opens
      // on it again without a read. So the new size goes into that store, as one
      // step of its undo history, and the save sizes the siblings through
      // `design-saved`.
      if (useDesignerStore.getState().currentDesignId === linkedDesignId) {
        const openName =
          registryRef.current.find((r) => r.id === linkedDesignId)?.name ?? linkedDesignId;
        const { params: before, setParams } = useDesignerStore.getState();
        if (refusedByLimits(before, openName)) return;
        if (refusedBySupport()) return;
        setParams({
          width: newDimensions.width,
          depth: newDimensions.depth,
          height: newDimensions.height,
        });

        const listed = registryRef.current.find((r) => r.id === linkedDesignId);
        const designName = listed
          ? nameAfterResize(listed.name, listed, newDimensions)
          : linkedDesignId;
        showDesignerUpdatedDialogRef.current(binId, linkedDesignId, designName);
        void countNewlyClipped(before, useDesignerStore.getState().params).then((clipped) => {
          if (clipped > 0) noteClippedCutoutsRef.current(linkedDesignId, clipped);
        });
        if (!(await saveClosedDesigner(before))) {
          addToastRef.current({
            message: tRef.current('designLinking.toast.designUpdateFailed'),
            type: 'error',
            duration: 3000,
          });
        }
        return;
      }

      inFlightDesigns.current.add(linkedDesignId);

      try {
        // Load the full design from IndexedDB
        const designResult = await loadDesign(linkedDesignId);
        if (isErr(designResult)) {
          addToastRef.current({
            message: tRef.current('designLinking.toast.failedToLoad'),
            type: 'error',
            duration: 3000,
          });
          return;
        }

        const design = designResult.value;
        // Only bin designs link to layout bins (non-bin items have no `params`).
        if (!design.params) return;
        const designName =
          registryRef.current.find((r) => r.id === linkedDesignId)?.name ?? design.name;

        if (refusedByLimits(design.params, designName)) return;

        // Update design dimensions in IndexedDB.
        // Writes directly to IDB, bypassing the designer store,
        // so useAutoSave won't fire and we avoid a reentrancy loop.
        const newParams = paramsAtSize(design.params, newDimensions);
        const clipped = await countNewlyClipped(design.params, newParams);
        const announceUpdate = (toast: UpdateToast): void => {
          addToastRef.current(
            clipped === 0
              ? toast
              : {
                  message: tRef.current('designLinking.toast.withExceptions', {
                    result: toast.message,
                    exceptions: tRef.current('binDesigner.cutoutEditor.offBoardWarning', {
                      count: clipped,
                    }),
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

        if (refusedBySupport()) return;
        const updateResult = await writeDesignParams(linkedDesignId, newParams);
        if (isErr(updateResult)) {
          addToastRef.current({
            message: tRef.current('designLinking.toast.designUpdateFailed'),
            type: 'error',
            duration: 3000,
          });
          return;
        }

        // Placement reads supports from the registry, which still holds the
        // old size, so the layout may have changed while the design saved.
        // Checked again in the same step as the registry write, nothing can
        // slip between them.
        if (refusedBySupport()) {
          const restored = await writeDesignParams(linkedDesignId, design.params);
          if (isErr(restored)) {
            // The new size is what is stored, so the registry has to say so:
            // the layout then reserves the support the export will print, and
            // flags the bin it now covers.
            registerDesign(updateResult.value.saved);
            for (const variant of updateResult.value.variants) announceSavedDesign(variant);
            addToastRef.current({
              message: tRef.current('designLinking.toast.designUpdateFailed'),
              type: 'error',
              duration: 3000,
            });
          }
          return;
        }
        registerDesign(updateResult.value.saved);
        for (const variant of updateResult.value.variants) announceSavedDesign(variant);

        // Cascade to sibling bins (other bins linked to the same design)
        const layout = layoutRef.current;
        const {
          syncable: siblingBins,
          locked: lockedSiblings,
          eligibility,
          allEligible,
        } = planSiblingCascade(
          getBinsLinkedToDesign(layout.bins, linkedDesignId).filter((b) => b.id !== binId),
          newDimensions,
          layout
        );

        if (siblingBins.length === 0) {
          announceUpdate({
            message:
              lockedSiblings.length > 0
                ? tRef.current('designLinking.toast.syncSkippedLocked', {
                    count: lockedSiblings.length,
                  })
                : tRef.current('designLinking.toast.designUpdated', {
                    name: updateResult.value.saved.name,
                  }),
            type: lockedSiblings.length > 0 ? 'info' : 'success',
            duration: lockedSiblings.length > 0 ? 3000 : 2000,
          });
          return;
        }

        if (allEligible) {
          const syncUpdate = createBinSyncUpdate(newDimensions);
          let refused = 0;
          batch(() => {
            for (const bin of resizeOrder(siblingBins, newDimensions, layout)) {
              if (!isOk(updateBinRef.current(bin.id, syncUpdate))) refused += 1;
            }
          });

          announceUpdate(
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
          if (clipped > 0) {
            announceUpdate({
              message: tRef.current('designLinking.toast.designUpdated', {
                name: updateResult.value.saved.name,
              }),
              type: 'success',
              duration: 2000,
            });
          }
          // Some siblings can't fit -- show sync dialog
          const comparison = compareDimensions(newDimensions, extractBinDimensions(siblingBins[0]));
          const siblingIds = siblingBins.map((b) => b.id);

          showSyncDialogRef.current(
            siblingIds,
            linkedDesignId,
            updateResult.value.saved.name,
            comparison,
            eligibility,
            false
          );
        }
      } finally {
        inFlightDesigns.current.delete(linkedDesignId);
      }
    }
  }, [
    layoutRef,
    tRef,
    updateBinRef,
    addToastRef,
    showSyncDialogRef,
    showDesignerUpdatedDialogRef,
    noteClippedCutoutsRef,
    editLinkedDesignRef,
    registryRef,
  ]);
}
