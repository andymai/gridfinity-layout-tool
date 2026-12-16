import { useState } from 'react';
import type { HalfGridConstraintViolation } from '@/shared/utils/halfGridConstraints';
import { useTranslation } from '@/i18n';
import { AlertTriangleIcon, ConfirmDialog } from '@/design-system';

interface HalfGridModeBlockedModalProps {
  isOpen: boolean;
  violation: HalfGridConstraintViolation;
  onClose: () => void;
  onRemediate: () => void | Promise<void>;
}

export function HalfGridModeBlockedModal({
  isOpen,
  violation,
  onClose,
  onRemediate,
}: HalfGridModeBlockedModalProps) {
  const t = useTranslation();
  const [isRemediating, setIsRemediating] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const handleRemediate = async () => {
    setIsRemediating(true);
    setError(undefined);

    try {
      await onRemediate();
      // Success - modal will be closed by parent component
    } catch (err) {
      setError(err instanceof Error ? err.message : t('halfBinBlocked.errorFallback'));
      setIsRemediating(false);
    }
  };

  return (
    <ConfirmDialog
      isOpen={isOpen}
      icon={<AlertTriangleIcon size="md" className="text-warning" />}
      title={t('halfBinBlocked.title')}
      message={t('halfBinBlocked.stashMessage', { count: violation.count })}
      confirmText={isRemediating ? t('common.loading') : t('halfBinBlocked.confirm')}
      cancelText={t('common.cancel')}
      busy={isRemediating}
      error={error}
      onConfirm={() => void handleRemediate()}
      onCancel={onClose}
    />
  );
}
