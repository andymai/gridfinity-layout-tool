/**
 * Listener for design-saved events -- auto-syncs design dimensions to linked bins.
 *
 * When a design is saved (via useAutoSave in bin-designer) with changed dimensions,
 * this hook automatically propagates those dimensions to all linked layout bins.
 * If some bins can't fit the new dimensions (out of bounds or collision),
 * the existing SyncDimensionsDialog is shown for user confirmation.
 *
 * Mount once at app level (in DesignLinkingDialogs).
 *
 * On mount, performs a one-time reconciliation: checks all linked bins against the
 * CustomBinRegistry to catch design changes that occurred while the listener was
 * unmounted (e.g. during navigation to the bin designer route).
 */

import { useEffect } from 'react';
import { useToastStore } from '@/core/store';
import { isOk } from '@/core/result';
import { batch } from '@/core/cqrs';
import { useMutations } from '@/shared/contexts';
import { useLatestRef, useLayoutRef } from '@/shared/hooks';
import { useTranslation } from '@/i18n';
import { useCustomBins } from '@/features/bin-designer';
import type { DesignId } from '@/core/types';
import { sameCellMask } from '@/shared/utils/binShape';
import { linkedCellMask } from '@/shared/utils/linkedDesignFacts';
import { onSyncEvent } from '../events';
import type { DesignSavedEvent } from '../events';
import { useLinkingStore } from '../store';
import {
  getLinkedDesignIds,
  getBinsLinkedToDesign,
  extractBinDimensions,
  compareDimensions,
  createBinSyncUpdate,
  planSiblingCascade,
  resizeOrder,
  syncDeclineKey,
} from '../domain';

export function useDesignSavedListener(): void {
  const t = useTranslation();
  const { updateBin } = useMutations();
  const addToast = useToastStore((s) => s.addToast);
  const showSyncDialog = useLinkingStore((s) => s.showSyncDialog);
  const declinedSyncs = useLinkingStore((s) => s.declinedSyncs);
  const registry = useCustomBins();

  const layoutRef = useLayoutRef();
  const tRef = useLatestRef(t);
  const updateBinRef = useLatestRef(updateBin);
  const addToastRef = useLatestRef(addToast);
  const showSyncDialogRef = useLatestRef(showSyncDialog);
  const declinedSyncsRef = useLatestRef(declinedSyncs);
  const registryRef = useLatestRef(registry);

  useEffect(() => {
    function handleDesignSaved(event: Pick<DesignSavedEvent, 'designId' | 'dimensions'>): void {
      syncSizes(event);
      syncShapes(event.designId);
    }

    // A resize of a linked bin takes the design's shape in updateBin, so this
    // pass reaches only the bins that kept their size.
    function syncShapes(designId: DesignId): void {
      const shape = linkedCellMask(designId);
      if (shape === undefined) return;
      const stale = getBinsLinkedToDesign(layoutRef.current.bins, designId).filter(
        (bin) => !sameCellMask(bin.cellMask, shape)
      );
      if (stale.length === 0) return;
      let refused = 0;
      batch(() => {
        for (const bin of stale) {
          if (!isOk(updateBinRef.current(bin.id, { cellMask: shape }))) refused += 1;
        }
      });
      if (refused === 0) return;
      addToastRef.current({
        message: tRef.current('designLinking.toast.refusedShape', { count: refused }),
        type: 'info',
        duration: 4000,
      });
    }

    function syncSizes(event: Pick<DesignSavedEvent, 'designId' | 'dimensions'>): void {
      const layout = layoutRef.current;
      const linkedBins = getBinsLinkedToDesign(layout.bins, event.designId);
      if (linkedBins.length === 0) return;

      const {
        syncable: binsNeedingSync,
        locked: lockedBins,
        eligibility,
        allEligible,
      } = planSiblingCascade(linkedBins, event.dimensions, layout);
      if (binsNeedingSync.length === 0) {
        if (lockedBins.length > 0) {
          addToastRef.current({
            message: tRef.current('designLinking.toast.syncSkippedLocked', {
              count: lockedBins.length,
            }),
            type: 'info',
            duration: 3000,
          });
        }
        return;
      }

      if (allEligible) {
        const syncUpdate = createBinSyncUpdate(event.dimensions);
        let refused = 0;
        batch(() => {
          for (const bin of resizeOrder(binsNeedingSync, event.dimensions, layout)) {
            if (!isOk(updateBinRef.current(bin.id, syncUpdate))) refused += 1;
          }
        });

        addToastRef.current(
          refused > 0
            ? {
                message: tRef.current('designLinking.toast.withExceptions', {
                  result: tRef.current('designLinking.toast.autoSynced', {
                    count: binsNeedingSync.length - refused,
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
                  lockedBins.length > 0
                    ? tRef.current('designLinking.toast.withExceptions', {
                        result: tRef.current('designLinking.toast.autoSynced', {
                          count: binsNeedingSync.length,
                        }),
                        exceptions: tRef.current('designLinking.toast.syncSkippedLocked', {
                          count: lockedBins.length,
                        }),
                      })
                    : tRef.current('designLinking.toast.autoSynced', {
                        count: binsNeedingSync.length,
                      }),
                type: 'success',
                duration: 2000,
              }
        );
        return;
      }

      // Some bins can't fit -- show the sync dialog, unless the user already
      // declined this exact design + dimensions. Without the guard the
      // mount reconciliation below re-opens it on every return to the layout.
      if (declinedSyncsRef.current[event.designId] === syncDeclineKey(event.dimensions)) return;

      const comparison = compareDimensions(
        event.dimensions,
        extractBinDimensions(binsNeedingSync[0])
      );
      // Scope the prompt to the bins that actually need it. A bin that already
      // fits rotated must not be offered up: syncing rewrites it to the design's
      // axis order, which is a real resize that can fail eligibility and unlink
      // a bin that was fine.
      const binIds = binsNeedingSync.map((b) => b.id);

      const binsHaveVaryingDimensions =
        binsNeedingSync.length > 1 &&
        binsNeedingSync.some((bin) => {
          const dims = extractBinDimensions(bin);
          const first = extractBinDimensions(binsNeedingSync[0]);
          return (
            dims.width !== first.width || dims.depth !== first.depth || dims.height !== first.height
          );
        });

      const designName =
        registryRef.current.find((r) => r.id === event.designId)?.name ?? event.designId;

      showSyncDialogRef.current(
        binIds,
        event.designId,
        designName,
        comparison,
        eligibility,
        binsHaveVaryingDimensions
      );
    }

    // Subscribe first so no events are dropped during reconciliation
    const unsubscribe = onSyncEvent<DesignSavedEvent>('design-saved', handleDesignSaved);

    // Reconcile on mount: catch design changes that happened while the listener was unmounted.
    // Safe to run after subscribing because handleDesignSaved is idempotent (fit guard).
    const layout = layoutRef.current;
    const designIds = getLinkedDesignIds(layout.bins);
    for (const designId of designIds) {
      const ref = registryRef.current.find((r) => r.id === designId);
      if (ref) {
        handleDesignSaved({
          designId,
          dimensions: { width: ref.width, depth: ref.depth, height: ref.height },
        });
      }
    }

    return unsubscribe;
  }, [
    layoutRef,
    tRef,
    updateBinRef,
    addToastRef,
    showSyncDialogRef,
    registryRef,
    declinedSyncsRef,
  ]);
}
