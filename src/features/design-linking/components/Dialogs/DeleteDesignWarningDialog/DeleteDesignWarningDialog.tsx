/**
 * Warning dialog shown when deleting a design that has linked bins.
 *
 * Informs user that linked bins will be unlinked upon deletion.
 */

import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLinkingStore } from '../../../store';
import { AlertTriangleIcon, ConfirmDialog } from '@/design-system';
import { useTranslation } from '@/i18n';

export function DeleteDesignWarningDialog() {
  const t = useTranslation();
  const { pendingDeleteWarning, hideDeleteWarning } = useLinkingStore(
    useShallow((s) => ({
      pendingDeleteWarning: s.pendingDeleteWarning,
      hideDeleteWarning: s.hideDeleteWarning,
    }))
  );

  const handleCancel = useCallback(() => {
    pendingDeleteWarning?.onCancel();
    hideDeleteWarning();
  }, [pendingDeleteWarning, hideDeleteWarning]);

  const handleConfirm = useCallback(() => {
    pendingDeleteWarning?.onConfirm();
    hideDeleteWarning();
  }, [pendingDeleteWarning, hideDeleteWarning]);

  if (!pendingDeleteWarning) return null;

  const { designName, linkedBinIds } = pendingDeleteWarning;
  const count = linkedBinIds.length;

  return (
    <ConfirmDialog
      isOpen
      destructive
      icon={<AlertTriangleIcon size="md" className="text-error" />}
      title={t('designLinking.deleteWarning.title')}
      message={t('designLinking.deleteWarning.description', { count })}
      confirmText={t('designLinking.deleteWarning.confirm')}
      cancelText={t('common.cancel')}
      onConfirm={handleConfirm}
      onCancel={handleCancel}
    >
      <div className="mt-3 rounded-lg border border-stroke-subtle bg-surface p-2.5">
        <div className="text-sm font-medium text-content">{designName}</div>
        <div className="mt-0.5 text-xs text-content-disabled">
          {t('designLinking.deleteWarning.linkedBinsCount', { count })}
        </div>
      </div>
    </ConfirmDialog>
  );
}
