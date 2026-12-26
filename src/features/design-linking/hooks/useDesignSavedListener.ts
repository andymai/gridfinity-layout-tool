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
import { batch, currentUndoStep, joinUndoStep } from '@/core/cqrs';
import { useMutations } from '@/shared/contexts';
import { useLatestRef, useLayoutRef } from '@/shared/hooks';
import { useTranslation } from '@/i18n';
import { useCustomBins } from '@/features/bin-designer';
import type { BinCellMask, BinId, LayoutId } from '@/core/types';
import { sameCellMask, wellFormedCellMask } from '@/shared/utils/binShape';
import { hasDesignFootprint } from '@/shared/utils/placementTurn';
import { asAutomatic } from '../domain/automaticEdit';
import { onSyncEvent } from '../events';
import type { DesignSavedEvent } from '../events';
import { useLinkingStore } from '../store';
import {
  getLinkedDesignIds,
  getBinsLinkedToDesign,
  extractBinDimensions,
  compareDimensions,
  createBinSyncUpdate,
  dimensionsFitAllowingRotation,
  planSiblingCascade,
  resizeOrder,
  stepOfSize,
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
      const resized = old !== undefined && old.size !== now?.size;
      const step = resized
        ? (stepOfSize(ref.id, ref.width, ref.depth) ?? currentUndoStep())
        : undefined;
      return [{ id: bin.id, shape, resized, step }];
    });
    if (stale.length === 0) return;
    const updated: BinId[] = [];
    const reshape = (bins: typeof stale): void => {
      for (const { id, shape } of bins) {
        if (isOk(updateBinRef.current(id, { cellMask: shape }))) updated.push(id);
      }
    };
    asAutomatic(() => {
      // The bins just took the new size, and that step is not complete without the shape.
      const resized = stale.filter((bin) => bin.resized);
      for (const step of new Set(resized.map((bin) => bin.step))) {
        joinUndoStep(step, () => reshape(resized.filter((bin) => bin.step === step)));
      }
      batch(() => reshape(stale.filter(({ resized }) => !resized)));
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
      const layout = layoutRef.current;
      const { fromResize } = event;
      const restoredFrom = fromResize?.restoredFrom;
      const linkedBins = getBinsLinkedToDesign(layout.bins, event.designId).filter(
        (bin) =>
          !restoredFrom || dimensionsFitAllowingRotation(extractBinDimensions(bin), restoredFrom)
      );
      if (linkedBins.length === 0) return;

      const {
        syncable: binsNeedingSync,
        locked: lockedBins,
        eligibility,
        allEligible,
      } = planSiblingCascade(linkedBins, event.dimensions, layout);
      if (binsNeedingSync.length === 0) {
        if (lockedBins.length > 0 && !restoredFrom) {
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
        const updated: BinId[] = [];
        const resizeAll = (): void => {
          for (const bin of resizeOrder(binsNeedingSync, event.dimensions, layout)) {
            if (isOk(updateBinRef.current(bin.id, syncUpdate))) updated.push(bin.id);
          }
        };
        if (fromResize) joinUndoStep(fromResize.step, resizeAll);
        else batch(resizeAll);
        if (restoredFrom) return;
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

      if (restoredFrom) return;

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
