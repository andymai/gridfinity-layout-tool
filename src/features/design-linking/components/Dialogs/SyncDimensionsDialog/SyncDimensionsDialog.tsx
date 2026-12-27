/**
 * Dialog for confirming dimension sync from design to bins.
 *
 * Shows which bins can be updated and which will be unlinked.
 */

import { useCallback, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLinkingStore } from '../../../store';
import { useBinLinking } from '../../../hooks';
import { formatDimensions } from '../../../domain';
import { Button, Dialog } from '@/design-system';
import { useTranslation } from '@/i18n';

export function SyncDimensionsDialog() {
  const t = useTranslation();
  const { pendingSync, noticeOpen, hideSyncDialog, declineSyncDialog } = useLinkingStore(
    useShallow((s) => ({
      pendingSync: s.pendingSync,
      noticeOpen: s.pendingDesignerUpdated !== null,
      hideSyncDialog: s.hideSyncDialog,
      declineSyncDialog: s.declineSyncDialog,
    }))
  );
  const { executeSyncFromDesign } = useBinLinking();
  const [syncing, setSyncing] = useState(false);

  // Declining is remembered for this design at these dimensions, so the
  // mount reconciliation stops re-opening the prompt on every return to the
  // layout editor.
  const handleCancel = useCallback(() => {
    if (syncing || !pendingSync) return;
    declineSyncDialog(pendingSync);
  }, [syncing, pendingSync, declineSyncDialog]);

  const handleSync = useCallback(async () => {
    if (syncing || !pendingSync) return;
    setSyncing(true);
    try {
      await executeSyncFromDesign(
        pendingSync.binIds,
        pendingSync.designId,
        pendingSync.designBefore
      );
    } finally {
      setSyncing(false);
    }
    hideSyncDialog(pendingSync);
  }, [syncing, pendingSync, executeSyncFromDesign, hideSyncDialog]);

  // One resize can open both: the notice about the design, then this for its other bins.
  if (!pendingSync || noticeOpen) return null;

  const { designName, comparison, eligibility, binsHaveVaryingDimensions } = pendingSync;
  const canSyncCount = eligibility.filter((e) => e.canSync).length;
  const willUnlinkCount = eligibility.filter((e) => !e.canSync).length;

  return (
    <Dialog.Root open onClose={handleCancel}>
      <Dialog.Header
        title={t('designLinking.syncDialog.title')}
        closeAriaLabel={t('common.closeDialog')}
      />
      <Dialog.Body>
        <p className="mb-3 text-sm text-content-secondary">
          {t('designLinking.syncDialog.description', { name: designName })}
        </p>

        {/* Dimension comparison */}
        <div className="mb-3 p-2.5 bg-surface rounded-lg border border-stroke-subtle space-y-1.5">
          <div className="flex justify-between text-sm">
            <span className="text-content-secondary">
              {t('designLinking.syncDialog.designDimensions', {
                dimensions: formatDimensions(comparison.design),
              })}
            </span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-content-secondary">
              {t('designLinking.syncDialog.binDimensions', {
                dimensions: formatDimensions(comparison.bin),
              })}
            </span>
          </div>
          {binsHaveVaryingDimensions && (
            <div className="text-xs text-warning mt-0.5">
              {t('designLinking.syncDialog.binsVary')}
            </div>
          )}
        </div>

        {/* Sync results preview */}
        <div className="space-y-1.5">
          {canSyncCount > 0 && (
            <div className="flex items-center gap-2 text-sm text-success">
              <svg
                className="w-4 h-4 flex-shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 13l4 4L19 7"
                />
              </svg>
              {t('designLinking.syncDialog.binsToUpdate', { count: canSyncCount })}
            </div>
          )}
          {willUnlinkCount > 0 && (
            <div className="flex items-center gap-2 text-sm text-warning">
              <svg
                className="w-4 h-4 flex-shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
              {t('designLinking.syncDialog.binsToUnlink', { count: willUnlinkCount })}
            </div>
          )}
        </div>
      </Dialog.Body>
      <Dialog.Footer>
        <Button variant="secondary" disabled={syncing} onClick={handleCancel}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" loading={syncing} onClick={() => void handleSync()}>
          {t('designLinking.syncDialog.sync')}
        </Button>
      </Dialog.Footer>
    </Dialog.Root>
  );
}
