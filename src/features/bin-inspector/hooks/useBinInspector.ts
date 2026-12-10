/**
 * Shared hook for bin inspector logic.
 *
 * Extracts all common state and handlers used by RightPanel and
 * MobileInspector. Multi-selection callbacks live in
 * `useBinInspectorMultiActions`; type definitions and the linked-bin
 * sync helper live in `binInspectorTypes` (no `use` prefix — those
 * are pure types and a plain helper, not a hook).
 */

import { useState, useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore, useToastStore } from '@/core/store';
import { batch } from '@/core/cqrs';
import { useSelectionStore } from '@/core/store/selection';
import { useMobileStore } from '@/core/store/mobile';
import { useMutations } from '@/shared/contexts';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { useBinBedCapacity } from '@/shared/hooks/useBinBedCapacity';
import { useBinOverhangSpan } from '@/shared/hooks/useBinOverhangSpan';
import { maxClearanceHeight } from '@/shared/utils/restingStack';
import { maxPlaceableHeight } from '@/shared/utils/validationPlacement';
import { useRestingStack } from '@/shared/hooks/useRestingStack';
import { isErr, isOk, getUserMessage } from '@/core/result';
import { canPlaceBin, validateCustomProperties } from '@/shared/utils/validation';
import { clamp } from '@/shared/utils/math';
import { isBinLocked, planBinRotation } from '@/shared/utils/binLocation';
import { expandPairIds } from '@/shared/utils/binPairs';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import type { GridUnits, HeightUnits, BinItem, LayerId } from '@/core/types';
import {
  layerId as toLayerId,
  categoryId as toCategoryId,
  roundHeightUnits,
  HEIGHT_UNIT_STEP,
} from '@/core/types';
import { useTranslation } from '@/i18n';
import {
  emitLinkedBinResize,
  type BinConstraints,
  type BinField,
  type ConfirmDeleteState,
  type UseBinInspectorReturn,
} from './binInspectorTypes';
import { useBinInspectorMultiActions } from './useBinInspectorMultiActions';

export type {
  BinConstraints,
  BinField,
  ConfirmDeleteState,
  MaxHeightReason,
  UseBinInspectorReturn,
} from './binInspectorTypes';

/**
 * Shared hook for bin inspector logic.
 * Extracts all common state and handlers used by RightPanel and MobileInspector.
 */
export function useBinInspector(): UseBinInspectorReturn {
  const t = useTranslation();
  const [deleteConfirmState, setDeleteConfirmState] = useState<ConfirmDeleteState | null>(null);

  const { selectedBinIds, setSelectedBins } = useSelectionStore(
    useShallow((state) => ({
      selectedBinIds: state.selectedBinIds,
      setSelectedBins: state.setSelectedBins,
    }))
  );

  const closeMobilePanel = useMobileStore((state) => state.closeMobilePanel);

  const layout = useLayoutStore((state) => state.layout);
  const bedCapacityFor = useBinBedCapacity();
  const overhangSpanFor = useBinOverhangSpan();
  const { updateBin, deleteBins, moveBinsToStaging } = useMutations();

  const selectedBins = useMemo(
    () => layout.bins.filter((b) => selectedBinIds.includes(b.id)),
    [layout.bins, selectedBinIds]
  );
  const isMultiSelect = selectedBins.length > 1;
  const bin = selectedBins.length === 1 ? selectedBins[0] : null;
  const category = bin ? (layout.categories.find((c) => c.id === bin.category) ?? null) : null;
  const layer = bin ? (layout.layers.find((l) => l.id === bin.layerId) ?? null) : null;

  const restingStack = useRestingStack(layout.bins, layout.layers);
  const constraints = useMemo<BinConstraints>(() => {
    if (!bin) {
      return {
        minHeight: CONSTRAINTS.MIN_BIN_HEIGHT,
        maxHeight: CONSTRAINTS.MIN_BIN_HEIGHT,
        maxClearance: 0,
        maxGridUnits: { width: 5, depth: 5 },
        overhangMm: { width: 0, depth: 0 },
        needsSplit: false,
        heightRange: `${CONSTRAINTS.MIN_BIN_HEIGHT}u`,
        maxHeightReason: 'drawer_height',
      };
    }

    const maxGrid = bedCapacityFor(bin);
    const overhangMm = overhangSpanFor(bin);
    const needsSplit = bin.width > maxGrid.width || bin.depth > maxGrid.depth;

    // For bins in staging, use full drawer height range
    // They're not on a layer yet, so no layer-based constraints apply
    if (bin.layerId === STAGING_ID || !layer) {
      const minHeight = CONSTRAINTS.MIN_BIN_HEIGHT;
      const maxHeight = layout.drawer.height;
      const maxClearance = maxHeight - bin.height;
      return {
        minHeight,
        maxHeight,
        maxClearance,
        maxGridUnits: maxGrid,
        overhangMm,
        needsSplit,
        heightRange: `${minHeight}u – ${maxHeight}u`,
        maxHeightReason: 'drawer_height',
      };
    }

    const minHeight = CONSTRAINTS.MIN_BIN_HEIGHT;
    // The height field keeps height plus clearance fixed, so clearance gives way.
    const stackLimit = maxPlaceableHeight(bin, layout, {
      clearanceGivesWay: true,
      stack: restingStack,
    });
    // Floored to the input's precision: the height field rounds what it
    // writes, and rounding up past the limit would be refused. Never below
    // the bin's own height, so a bin in a stack that is already over the
    // drawer can come down a step at a time.
    const steps = Math.round(1 / HEIGHT_UNIT_STEP);
    const maxHeight = Math.max(
      minHeight,
      bin.height,
      Math.floor(stackLimit * steps + 1e-6) / steps
    );
    const maxClearance = maxClearanceHeight(
      bin,
      layout.bins,
      layout.layers,
      layout.drawer.height,
      restingStack
    );
    const limitedByStack = stackLimit < layout.drawer.height - 1e-9;

    return {
      minHeight,
      maxHeight,
      maxClearance,
      maxGridUnits: maxGrid,
      overhangMm,
      needsSplit,
      heightRange: `${minHeight}u – ${maxHeight}u`,
      maxHeightReason: limitedByStack ? 'remaining_space' : 'drawer_height',
    };
  }, [bin, layer, layout, restingStack, bedCapacityFor, overhangSpanFor]);

  // Collect all unique custom property keys from all bins in the layout (for suggestions)
  const existingPropertyKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const b of layout.bins) {
      if (b.customProperties) {
        for (const key of Object.keys(b.customProperties)) {
          keys.add(key);
        }
      }
    }
    return Array.from(keys).sort();
  }, [layout.bins]);

  const addToast = useToastStore((state) => state.addToast);

  const updateField = useCallback(
    (field: BinField, value: string | number) => {
      if (!bin) return;

      // The controls are disabled while locked, so reaching here means a
      // keyboard commit raced the flag. Fail quietly rather than through the
      // command's error path.
      if (isBinLocked(bin) && (field === 'width' || field === 'depth' || field === 'height')) {
        return;
      }

      batch(() => {
        if (field === 'width' || field === 'depth') {
          // Support fractional values for half-bin mode
          const numValue = typeof value === 'number' ? value : parseFloat(value) || 0.5;
          const clampedValue = Math.max(0.5, numValue);
          if (isErr(updateBin(bin.id, { [field]: clampedValue }))) return;

          // Sync dimension change to linked design and sibling bins
          emitLinkedBinResize(bin, {
            width: field === 'width' ? clampedValue : bin.width,
            depth: field === 'depth' ? clampedValue : bin.depth,
            height: bin.height,
          });
        } else if (field === 'height') {
          const newHeight = roundHeightUnits(
            clamp(
              typeof value === 'number' ? value : parseFloat(value) || constraints.minHeight,
              constraints.minHeight,
              constraints.maxHeight
            )
          );

          // Preserve clearance total if bin has clearance
          let heightUpdateFailed = false;
          if (bin.clearanceHeight && bin.clearanceHeight > 0) {
            const currentTotal = bin.height + bin.clearanceHeight;
            const newClearance = Math.max(0, currentTotal - newHeight) as HeightUnits;
            if (isErr(updateBin(bin.id, { height: newHeight, clearanceHeight: newClearance }))) {
              heightUpdateFailed = true;
            }
          } else {
            if (isErr(updateBin(bin.id, { height: newHeight }))) {
              heightUpdateFailed = true;
            }
          }

          // Sync height change to linked design and sibling bins
          if (!heightUpdateFailed) {
            emitLinkedBinResize(bin, { width: bin.width, depth: bin.depth, height: newHeight });
          }
        } else if (field === 'clearanceHeight') {
          const newClearance = clamp(
            typeof value === 'number' ? value : parseFloat(value) || 0,
            0,
            constraints.maxClearance
          ) as HeightUnits;
          updateBin(bin.id, { clearanceHeight: newClearance });
        } else if (field === 'label') {
          const oldLabel = bin.label;
          updateBin(bin.id, { label: value as string });
          mlTracking.trackLabel(bin, oldLabel, value as string);
        } else if (field === 'category') {
          const newCategoryId = toCategoryId(value as string);
          // Skip no-op updates
          if (bin.category === newCategoryId) return;
          updateBin(bin.id, { category: newCategoryId });
          // Track category change with the category name (not ID)
          const newCategory = layout.categories.find((c) => c.id === newCategoryId);
          if (newCategory) {
            mlTracking.trackCategory(bin, newCategory.name);
          }
        } else {
          updateBin(bin.id, { notes: value as string });
        }
      });
    },
    [
      bin,
      constraints.minHeight,
      constraints.maxHeight,
      constraints.maxClearance,
      updateBin,
      layout.categories,
    ]
  );

  const updateCustomProperties = useCallback(
    (properties: Record<string, string>) => {
      if (!bin) return;

      const validation = validateCustomProperties(properties);
      if (isErr(validation)) {
        addToast(validation.error.message, 'error');
        return;
      }

      batch(() => {
        updateBin(bin.id, { customProperties: properties });
      });
    },
    [bin, updateBin, addToast]
  );

  const updateItems = useCallback(
    (items: BinItem[]) => {
      if (!bin) return;
      batch(() => {
        updateBin(bin.id, { items });
      });
    },
    [bin, updateBin]
  );

  const {
    updateMultiCategory,
    updateMultiCustomProperty,
    updateMultiHeight,
    setMultiHeightTo,
    updateMultiClearance,
    updateMultiLayer,
  } = useBinInspectorMultiActions({ selectedBins, layout, updateBin, addToast, t });

  const moveToLayer = useCallback(
    (rawTargetLayerId: string) => {
      const targetLayerId: LayerId = toLayerId(rawTargetLayerId);
      if (!bin || bin.layerId === targetLayerId) return;
      if (bin.layerId === STAGING_ID) {
        addToast(t('toast.dragFromStash'), 'info');
        return;
      }

      const targetLayer = layout.layers.find((l) => l.id === targetLayerId);
      if (!targetLayer) return;

      // Validate placement on target layer using bin's actual height (no auto-adjustment)
      const result = canPlaceBin(
        {
          x: bin.x,
          y: bin.y,
          width: bin.width,
          depth: bin.depth,
          height: bin.height,
          linkedDesignId: bin.linkedDesignId,
        },
        targetLayerId,
        layout,
        bin.id
      );

      if (!result.valid) {
        const reasons: Record<string, string> = {
          collision: t('toast.binBlocked.collision'),
          blocked_zone: t('toast.binBlocked.clearance'),
          exceeds_height: t('toast.binBlocked.exceedsHeight'),
        };
        addToast(reasons[result.reason] || t('toast.binBlocked.default'), 'error');
        return;
      }

      // Track layer move BEFORE executing (capture original layer)
      const fromLayerId = bin.layerId;

      batch(() => {
        updateBin(bin.id, {
          layerId: targetLayerId,
          // Keep bin's original height - don't auto-adjust to layer minimum
        });
      });

      // Track layer movement after execution
      mlTracking.trackLayerMove(bin, fromLayerId, targetLayerId, 'inspector', 1);

      addToast(t('toast.movedToLayer', { name: targetLayer.name }), 'success');
    },
    [bin, layout, updateBin, addToast, t]
  );

  const requestDelete = useCallback(() => {
    if (selectedBins.length === 0) return;

    const [first] = selectedBins;
    const deleteCount = expandPairIds(
      new Set(selectedBins.map((b) => b.id)),
      useLayoutStore.getState().layout.bins
    ).size;
    setDeleteConfirmState(
      deleteCount > 1
        ? {
            title: t('inspector.confirmDelete.titleMulti'),
            message: t('inspector.confirmDelete.messageMulti', { count: deleteCount }),
          }
        : {
            title: t('inspector.confirmDelete.title'),
            message: t('inspector.confirmDelete.message', {
              width: first.width,
              depth: first.depth,
            }),
          }
    );
  }, [selectedBins, t]);

  const confirmDeleteAction = useCallback(() => {
    if (selectedBins.length === 0) return;

    const allBins = useLayoutStore.getState().layout.bins;
    const deleteIds = expandPairIds(new Set(selectedBins.map((b) => b.id)), allBins);
    // Track deletion BEFORE executing (need bin data)
    mlTracking.trackBinsDeletion(
      allBins.filter((b) => deleteIds.has(b.id)),
      'inspector'
    );

    batch(() => {
      deleteBins([...deleteIds]);
    });

    // Selection cleanup handled by CQRS selectionPruning subscriber
    setDeleteConfirmState(null);
    closeMobilePanel();
  }, [selectedBins, deleteBins, closeMobilePanel]);

  const cancelDelete = useCallback(() => {
    setDeleteConfirmState(null);
  }, []);

  const moveToStaging = useCallback(() => {
    if (selectedBins.length === 0) return;

    const stashIds = [
      ...expandPairIds(
        new Set(selectedBins.map((b) => b.id)),
        useLayoutStore.getState().layout.bins
      ),
    ];
    batch(() => {
      moveBinsToStaging(stashIds);
    });
    // Pruning drops only the bins the batch moved; a selected bin already in
    // the stash would stay selected.
    setSelectedBins([]);

    closeMobilePanel();
  }, [selectedBins, moveBinsToStaging, setSelectedBins, closeMobilePanel]);

  const clearSelection = useCallback(() => {
    setSelectedBins([]);
  }, [setSelectedBins]);

  // Rotate bin (swap width and depth)
  // Smart rotation: if rotation doesn't fit in place, finds nearby valid position
  // Returns true if rotation succeeded, false if blocked by collision
  const rotateBin = useCallback(() => {
    if (!bin) return false;

    if (isBinLocked(bin)) {
      addToast(t('toast.binSizeLocked'), 'info');
      return false;
    }

    const plan = planBinRotation(bin, layout);
    if (!plan.valid) {
      addToast(t(plan.messageKey), 'error');
      return false;
    }

    // Track rotation BEFORE executing (capture original dimensions)
    mlTracking.trackRotation(bin, 1);

    if (!batch(() => isOk(updateBin(bin.id, plan.updates)))) return false;

    if (plan.movedTo) {
      addToast(t('toast.rotateRepositioned', { count: plan.movedTo.distance }), 'info');
    } else if (plan.halfTurnedInPlace) {
      addToast(t('toast.binHalfTurned'), 'info');
    }

    return true;
  }, [bin, layout, updateBin, addToast, t]);

  const toggleLock = useCallback(() => {
    if (!bin) return;
    batch(() => {
      const result = updateBin(bin.id, { locked: !isBinLocked(bin) });
      if (isErr(result)) {
        addToast(getUserMessage(result.error), 'error');
      }
    });
  }, [bin, updateBin, addToast]);

  const setMultiLock = useCallback(
    (locked: boolean) => {
      const changing = selectedBins.filter((b) => isBinLocked(b) !== locked);
      if (changing.length === 0) return;
      batch(() => {
        for (const b of changing) {
          // Flipping the flag can only fail if the bin is already gone; stop
          // rather than write half a selection under one undo entry.
          if (isErr(updateBin(b.id, { locked }))) break;
        }
      });
    },
    [selectedBins, updateBin]
  );

  // Resolve the exact rect a suggested size would apply. Shared by the fit
  // check and the apply so they can never disagree — clearance is reduced to
  // preserve the bin's total vertical footprint, so the fit check must see the
  // same adjusted clearance, not the original.
  const resolveSuggestedRect = useCallback(
    (size: { width: number; depth: number; height: number }) => {
      const currentClearance = (bin?.clearanceHeight ?? 0) as HeightUnits;
      const currentHeight = (bin?.height ?? 0) as HeightUnits;
      const width = clamp(size.width, 0.5, layout.drawer.width) as GridUnits;
      const depth = clamp(size.depth, 0.5, layout.drawer.depth) as GridUnits;
      const height = roundHeightUnits(
        clamp(size.height, constraints.minHeight, constraints.maxHeight)
      );
      const clearanceHeight =
        currentClearance > 0
          ? (Math.max(0, currentHeight + currentClearance - height) as HeightUnits)
          : currentClearance;
      return { width, depth, height, clearanceHeight };
    },
    [bin, layout.drawer.width, layout.drawer.depth, constraints.minHeight, constraints.maxHeight]
  );

  // Whether a suggested size can be placed at the bin's current position, using
  // the exact rect `applySuggestedSize` would write (so the "Won't fit here"
  // gate matches the actual mutation).
  const canApplySuggestedSize = useCallback(
    (size: { width: number; depth: number; height: number }): boolean => {
      if (!bin || isBinLocked(bin)) return false;
      const rect = resolveSuggestedRect(size);
      return canPlaceBin(
        { x: bin.x, y: bin.y, linkedDesignId: bin.linkedDesignId, ...rect },
        bin.layerId,
        layout,
        bin.id
      ).valid;
    },
    [bin, layout, resolveSuggestedRect]
  );

  // Apply a recommended size (from the bin-size suggestion) as a single
  // undoable action — one updateBin call, not three field edits.
  const applySuggestedSize = useCallback(
    (size: { width: number; depth: number; height: number }): boolean => {
      if (!bin || isBinLocked(bin)) return false;
      const { width, depth, height, clearanceHeight } = resolveSuggestedRect(size);
      const applied = !isErr(
        batch(() => updateBin(bin.id, { width, depth, height, clearanceHeight }))
      );
      if (applied) {
        emitLinkedBinResize(bin, { width, depth, height });
      }
      return applied;
    },
    [bin, resolveSuggestedRect, updateBin]
  );

  return {
    selectedBins,
    isMultiSelect,
    bin,
    category,
    layer,

    constraints,

    updateField,
    updateCustomProperties,
    updateItems,
    updateMultiCustomProperty,
    updateMultiCategory,
    updateMultiHeight,
    setMultiHeightTo,
    updateMultiClearance,

    moveToLayer,
    updateMultiLayer,

    requestDelete,
    confirmDelete: confirmDeleteAction,
    cancelDelete,
    moveToStaging,
    clearSelection,
    rotateBin,
    applySuggestedSize,
    canApplySuggestedSize,
    toggleLock,
    setMultiLock,

    deleteConfirmState,

    layout,
    categories: layout.categories,
    existingPropertyKeys,
  };
}
