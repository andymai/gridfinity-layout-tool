/**
 * Warning dialog shown before deleting a baseplate library design.
 *
 * Confirms the destructive delete and, when the current layout links the
 * design (`affectedCount > 0`), notes that it will lose the link. Cross-layout
 * usage isn't enumerated, so the copy avoids asserting a global count.
 */

import { AlertTriangleIcon, ConfirmDialog } from '@/design-system';
import { useTranslation } from '@/i18n';

interface DeleteBaseplateWarningDialogProps {
  isOpen: boolean;
  designName: string;
  affectedCount: number;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DeleteBaseplateWarningDialog({
  isOpen,
  designName,
  affectedCount,
  onConfirm,
  onCancel,
}: DeleteBaseplateWarningDialogProps) {
  const t = useTranslation();

  return (
    <ConfirmDialog
      isOpen={isOpen}
      destructive
      icon={<AlertTriangleIcon size="md" className="text-error" />}
      title={t('baseplate.library.deleteWarning.title')}
      message={t('baseplate.library.deleteWarning.description')}
      confirmText={t('baseplate.library.deleteWarning.confirm')}
      cancelText={t('common.cancel')}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <div className="mt-3 rounded-lg border border-stroke-subtle bg-surface p-2.5">
        <div className="text-sm font-medium text-content">{designName}</div>
        {affectedCount > 0 && (
          <div className="mt-0.5 text-xs text-content-disabled">
            {t('baseplate.library.deleteWarning.usedByCurrent')}
          </div>
        )}
      </div>
    </ConfirmDialog>
  );
}
