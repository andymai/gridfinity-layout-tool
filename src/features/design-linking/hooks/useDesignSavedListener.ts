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

import { useEffect, useRef } from 'react';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore, useToastStore } from '@/core/store';
import { pulseBins } from '@/core/store/binPulse';
import { isOk } from '@/core/result';
import { batch, joinUndoStep } from '@/core/cqrs';
import { useMutations } from '@/shared/contexts';
import { useLatestRef, useLayoutRef } from '@/shared/hooks';
import { useTranslation } from '@/i18n';
import { earlierFootprints, useCustomBins } from '@/features/bin-designer';
import type { BinCellMask, BinId, LayoutId } from '@/core/types';
import { sameCellMask, wellFormedCellMask } from '@/shared/utils/binShape';
import { hasDesignFootprint } from '@/shared/utils/placementTurn';
import { asAutomatic } from '../domain/automaticEdit';
import { onSyncEvent } from '../events';
import type { DesignSavedEvent } from '../events';
import { heldDesigns } from '../events/heldResizes';
import { useLinkingStore } from '../store';
import {
  getLinkedDesignIds,
  getBinsLinkedToDesign,
  extractBinDimensions,
  compareDimensions,
  createBinSyncUpdate,
  planSiblingCascade,
  resizeOrder,
  acrossTurn,
  forgetShapedIn,
  resizesIn,
  stepOfShape,
  syncDeclineKey,
} from '../domain';

interface ShapesSeen {
  readonly layoutId: LayoutId | null;
  readonly shapes: ReadonlyMap<string, ShapeSeen>;
}

interface ShapeSeen {
  readonly mask: string;
  readonly size: string;
}

const maskKey = (mask: BinCellMask | undefined): string =>
  mask === undefined ? '' : `${mask.cols}x${mask.rows}:${mask.cells.join('')}`;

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
  const activeLayoutId = useLayoutStore((s) => s.activeLayoutId);
  const shapesSeen = useRef<ShapesSeen | null>(null);

  // The shapes follow the registry, not the design-saved event: the startup
  // refresh fills in masks and sends no event. A bin that is not on the
  // design's footprint keeps its shape, since the new mask would not apply to it.
  useEffect(() => {
    const shapes = new Map(
      registry.map((ref) => [
        ref.id,
        { mask: maskKey(ref.cellMask), size: `${ref.width}x${ref.depth}` },
      ])
    );
    const seen = shapesSeen.current;
    shapesSeen.current = { layoutId: activeLayoutId, shapes };
    if (activeLayoutId === SHARED_PREVIEW_ID) return;
    const opened = seen === null || seen.layoutId !== activeLayoutId;
    const refs = new Map(registry.map((ref) => [ref.id, ref]));
    const stale = layoutRef.current.bins.flatMap((bin) => {
      const ref = bin.linkedDesignId === undefined ? undefined : refs.get(bin.linkedDesignId);
      if (ref === undefined || !hasDesignFootprint(bin, ref)) return [];
      const old = opened ? undefined : seen.shapes.get(ref.id);
      const now = shapes.get(ref.id);
      if (!opened && old?.mask === now?.mask) return [];
      const shape = wellFormedCellMask(ref.cellMask) ?? null;
      if (sameCellMask(wellFormedCellMask(bin.cellMask), shape)) return [];
      const step = old && stepOfShape(ref.id, ref);
      return [{ id: bin.id, shape, step }];
    });
    for (const [id, now] of shapes) {
      const old = seen?.shapes.get(id);
      if (old?.size !== now.size || old.mask !== now.mask) forgetShapedIn(id);
    }
    if (stale.length === 0) return;
    const updated: BinId[] = [];
    const reshape = (bins: typeof stale): void => {
      for (const { id, shape } of bins) {
        if (isOk(updateBinRef.current(id, { cellMask: shape }))) updated.push(id);
      }
    };
    asAutomatic(() => {
      // A bin that just took the new size has a step that is not complete without the shape.
      for (const step of new Set(stale.map((bin) => bin.step))) {
        joinUndoStep(step, () => reshape(stale.filter((bin) => bin.step === step)));
      }
    });
    // No toast: this pass also runs when the startup refresh fills in masks.
    pulseBins(updated);
    const refused = stale.length - updated.length;
    if (refused === 0) return;
    addToastRef.current({
      message: tRef.current('designLinking.toast.refusedShape', { count: refused }),
      type: 'info',
      duration: 4000,
    });
  }, [registry, activeLayoutId, layoutRef, updateBinRef, addToastRef, tRef]);

  useEffect(() => {
    function handleDesignSaved(event: Omit<DesignSavedEvent, 'type'>): void {
      // useBinResizedListener is about to give the design the size of its bin.
      if (heldDesigns().has(event.designId)) return;
      const layout = layoutRef.current;
      const { fromResize } = event;
      if (fromResize?.restored) return;
      const linkedBins = getBinsLinkedToDesign(layout.bins, event.designId);
      if (linkedBins.length === 0) return;
      const footprints = [event.dimensions, ...earlierFootprints(event.designId)];

      const {
        syncable: binsNeedingSync,
        locked: lockedBins,
        eligibility,
        allEligible,
      } = planSiblingCascade(linkedBins, event.dimensions, layout, footprints);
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
        const updated: BinId[] = [];
        const resizeAll = (): void => {
          for (const bin of resizeOrder(binsNeedingSync, event.dimensions, layout, footprints)) {
            const size = acrossTurn(event.dimensions, bin, footprints);
            if (isOk(updateBinRef.current(bin.id, createBinSyncUpdate(size)))) updated.push(bin.id);
          }
        };
        // A step that stored a size of its own has given it to the bins already.
        const hasOwnSize = (step: number): boolean => {
          const resize = resizesIn(step).get(event.designId);
          return (resize?.stored ?? resize?.importedStored) !== undefined;
        };
        if (fromResize) joinUndoStep(fromResize.step, resizeAll, hasOwnSize);
        else batch(resizeAll);
        pulseBins(updated);
        const refused = binsNeedingSync.length - updated.length;
        const name =
          registryRef.current.find((r) => r.id === event.designId)?.name ??
          tRef.current('designLinking.toast.unknownDesign');

        addToastRef.current(
          refused > 0
            ? {
                message: tRef.current('designLinking.toast.withExceptions', {
                  result: tRef.current('designLinking.toast.updatedFrom', {
                    count: updated.length,
                    name,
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
                        result: tRef.current('designLinking.toast.updatedFrom', {
                          count: updated.length,
                          name,
                        }),
                        exceptions: tRef.current('designLinking.toast.syncSkippedLocked', {
                          count: lockedBins.length,
                        }),
                      })
                    : tRef.current('designLinking.toast.updatedFrom', {
                        count: updated.length,
                        name,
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
      // fits rotated must not be offered up: the check can then fail and unlink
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
