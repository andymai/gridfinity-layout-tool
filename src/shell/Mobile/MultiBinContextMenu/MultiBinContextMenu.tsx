import { useState } from 'react';
import { useLayoutStore, useToastStore } from '@/core/store';
import { batch } from '@/core/cqrs';
import { useSelectionStore } from '@/core/store/selection';
import { useMutations } from '@/shared/contexts';
import {
  ContextMenuContainer,
  ContextMenuItem,
  ContextMenuDivider,
} from '@/shared/components/ContextMenu';
import { useContextMenu } from '@/shared/hooks/useContextMenu';
import { useExpandToFit } from '@/shared/hooks/useExpandToFit';
import { useRestoreFromStash } from '@/shared/hooks/useRestoreFromStash';
import { splitBinsByLocation } from '@/shared/utils';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import { trackEvent } from '@/shared/analytics/posthog';
import { findBinsByIds } from '@/shared/utils/entity';
import { expandPairIds } from '@/shared/utils/binPairs';
import type { BinId, CategoryId, LayerId } from '@/core/types';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { DialogMountBoundary } from '@/shared/components/BackgroundMountBoundary';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { formatHeightUnits } from '@/shared/utils/heightUnits';

const MakeBentoDialog = lazyWithRetry(() =>
  import('@/features/design-linking/components/Dialogs/MakeBentoDialog').then(
    namedExport('MakeBentoDialog')
  )
);

interface MultiBinContextMenuProps {
  binIds: BinId[];
  position: { x: number; y: number };
  onClose: () => void;
  source?: 'grid' | 'staging';
}

/**
 * Context menu for multiple selected bins.
 * Provides bulk operations: Delete All, Move to Layer, Change Category.
 */
export function MultiBinContextMenu({
  binIds,
  position,
  onClose,
  source,
}: MultiBinContextMenuProps) {
  const t = useTranslation();

  // Calculate adjusted position for upward opening
  // For staging bins, position menu above cursor but not too far
  const shouldOpenUpward = source === 'staging';
  const upwardOffset = 140; // Slightly more for taller multi-select menu
  const adjustedPosition = {
    x: position.x,
    y: shouldOpenUpward
      ? Math.max(0, position.y - upwardOffset) // Open upward with moderate offset
      : position.y, // Open downward (normal)
  };

  const { menuRef } = useContextMenu();
  const layout = useLayoutStore((state) => state.layout);
  const { deleteBins, updateBin } = useMutations();
  const setSelectedBins = useSelectionStore((state) => state.setSelectedBins);
  const addToast = useToastStore((state) => state.addToast);
  const { expandBins } = useExpandToFit();
  const restoreFromStash = useRestoreFromStash();
  const [showLayerPicker, setShowLayerPicker] = useState(false);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  const [showMergeDialog, setShowMergeDialog] = useState(false);
  const closeMergeDialog = () => {
    setShowMergeDialog(false);
    onClose();
  };

  // Get bins and categorize them
  const bins = findBinsByIds(layout, binIds);

  const { stagingBins, gridBins } = splitBinsByLocation(bins);

  // Only show layer picker if there are bins that can be moved to a layer
  // (staging bins can be moved to grid)
  const canMoveToLayer = stagingBins.length > 0;
  const canExpandToFit = gridBins.length > 0;

  const handleExpandToFit = () => {
    expandBins(gridBins.map((b) => b.id));
    onClose();
  };

  // Merging reads the live selection rather than `binIds`, so the menu closes
  // only once the dialog is dismissed — closing here would clear the selection
  // the dialog is about to merge.
  const canMerge = gridBins.length > 1;

  const handleDeleteAll = () => {
    const deleteIds = expandPairIds(new Set(bins.map((b) => b.id)), layout.bins);
    // Track deletion BEFORE executing (need bin data)
    mlTracking.trackBinsDeletion(
      layout.bins.filter((b) => deleteIds.has(b.id)),
      'bulk'
    );

    batch(() => {
      deleteBins([...deleteIds]);
    });
    setSelectedBins([]);
    addToast(t('toast.binsDeleted', { count: deleteIds.size }), 'success');
    onClose();
  };

  const handleChangeCategory = (categoryId: CategoryId) => {
    const binsToUpdate = bins.filter((b) => b.category !== categoryId);
    if (binsToUpdate.length === 0) {
      onClose();
      return;
    }

    const batchSize = binsToUpdate.length;
    const category = layout.categories.find((c) => c.id === categoryId);

    batch(() => {
      binsToUpdate.forEach((b) => {
        updateBin(b.id, { category: categoryId });
      });
    });

    // Track once per batch (not per bin)
    if (category && binsToUpdate.length > 0) {
      mlTracking.trackCategory(binsToUpdate[0], category.name, batchSize);
    }

    addToast(t('toast.categoryAssigned', { count: binsToUpdate.length }), 'success');
    onClose();
  };

  const handleMoveToLayer = (targetLayerId: LayerId) => {
    restoreFromStash(
      stagingBins.map((b) => b.id),
      targetLayerId
    );
    onClose();
  };

  return (
    <ContextMenuContainer
      isOpen={true}
      position={adjustedPosition}
      onClose={onClose}
      menuRef={menuRef}
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-stroke-subtle">
        <div className="font-medium text-content">
          {t('inspector.multi.title', { count: bins.length })}
        </div>
        {stagingBins.length > 0 && gridBins.length > 0 && (
          <div className="text-sm text-content-tertiary">
            {t('mobile.contextMenu.stashAndGrid', {
              stash: stagingBins.length,
              grid: gridBins.length,
            })}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="py-1">
        {/* Change Category */}
        <div>
          <Button
            variant="ghost"
            fullWidth
            onClick={() => setShowCategoryPicker(!showCategoryPicker)}
            className="px-4 py-3 flex items-center justify-between rounded-none text-content hover:bg-surface-hover"
          >
            <div className="flex items-center gap-3">
              <svg
                className="w-5 h-5 text-content-tertiary"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"
                />
              </svg>
              {t('common.category')}
            </div>
            <svg
              className={`w-4 h-4 ml-3 transition-transform ${showCategoryPicker ? 'rotate-180' : ''}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </Button>
          {showCategoryPicker && (
            <div className="px-2 py-1 bg-surface-secondary">
              {layout.categories.map((category) => (
                <Button
                  key={category.id}
                  variant="ghost"
                  fullWidth
                  onClick={() => handleChangeCategory(category.id)}
                  className="px-3 py-2 flex items-center justify-start gap-2 rounded hover:bg-surface-hover"
                >
                  <div className="w-4 h-4 rounded-sm" style={{ backgroundColor: category.color }} />
                  <span className="text-sm text-content">{category.name}</span>
                </Button>
              ))}
            </div>
          )}
        </div>

        {canMoveToLayer && (
          <div>
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setShowLayerPicker(!showLayerPicker)}
              className="px-4 py-3 flex items-center justify-between rounded-none text-content hover:bg-surface-hover"
            >
              <div className="flex items-center gap-3">
                <svg
                  className="w-5 h-5 text-content-tertiary"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z"
                  />
                </svg>
                {t('inspector.multi.layer')}
              </div>
              <svg
                className={`w-4 h-4 ml-3 transition-transform ${showLayerPicker ? 'rotate-180' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </Button>
            {showLayerPicker && (
              <div className="px-2 py-1 bg-surface-secondary">
                {layout.layers.map((layer) => (
                  <Button
                    key={layer.id}
                    variant="ghost"
                    fullWidth
                    onClick={() => handleMoveToLayer(layer.id)}
                    className="px-3 py-2 flex-col items-start text-left rounded hover:bg-surface-hover"
                  >
                    <div className="text-sm text-content">{layer.name}</div>
                    <div className="text-xs text-content-tertiary">
                      {t('mobile.contextMenu.minHeight', {
                        height: formatHeightUnits(layer.height),
                      })}
                    </div>
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}

        {canExpandToFit && (
          <ContextMenuItem
            icon={
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 5v14M20 5v14M9 12h6M11 9l-2 3 2 3M13 9l2 3-2 3"
                />
              </svg>
            }
            label={t('mobile.binMenu.expandToFit')}
            onClick={handleExpandToFit}
          />
        )}

        {canMerge && (
          <ContextMenuItem
            icon={
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4h16v16H4zM12 4v16"
                />
              </svg>
            }
            label={t('mobile.binMenu.mergeIntoOne')}
            onClick={() => {
              trackEvent('ui.modalOpen', { modal: 'mergeBins', source: 'mobileMenu' });
              setShowMergeDialog(true);
            }}
          />
        )}

        <ContextMenuDivider />

        {/* Delete All */}
        <ContextMenuItem
          icon={
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
              />
            </svg>
          }
          label={t('inspector.multi.delete')}
          onClick={handleDeleteAll}
          destructive
        />
      </div>
      {showMergeDialog && (
        <DialogMountBoundary mountName="MakeBentoDialog" onClose={closeMergeDialog}>
          <MakeBentoDialog open onClose={closeMergeDialog} />
        </DialogMountBoundary>
      )}
    </ContextMenuContainer>
  );
}
