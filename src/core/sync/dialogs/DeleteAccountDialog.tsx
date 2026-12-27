import { useEffect, useRef } from 'react';
import { Button, Dialog } from '@/design-system';
import { useTranslation } from '@/i18n';

export interface DeleteAccountDialogProps {
  isOpen: boolean;
  /**
   * Local item count, surfaced in the body so the user knows what's NOT being
   * deleted. Null when some of it could not be read.
   */
  localCount: number | null;
  /** The deletion runs: the dialog says so, and stays until the caller closes it. */
  isDeleting?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Confirmation dialog for the irreversible Delete Account flow. Cancel is
 * the primary visual action — destructive defaults shouldn't be one
 * stray Enter press away.
 */
export function DeleteAccountDialog({
  isOpen,
  localCount,
  isDeleting = false,
  onConfirm,
  onCancel,
}: DeleteAccountDialogProps) {
  const t = useTranslation();
  const progressRef = useRef<HTMLParagraphElement>(null);

  // The pressed button is disabled now, so it cannot keep the focus.
  useEffect(() => {
    if (isDeleting) progressRef.current?.focus();
  }, [isDeleting]);

  return (
    <Dialog.Root open={isOpen} onClose={onCancel} size="md" dismissable={!isDeleting}>
      <Dialog.Header
        title={t('syncDialog.deleteAccount.title')}
        closeAriaLabel={t('common.closeDialog')}
      />
      <Dialog.Body>
        {isDeleting ? (
          <p ref={progressRef} tabIndex={-1} className="text-sm text-content outline-none!">
            {t('syncDialog.deleteAccount.deleting')}
          </p>
        ) : (
          <p className="text-sm text-content-secondary">{t('syncDialog.deleteAccount.message')}</p>
        )}
        <p className="text-sm text-content-secondary mt-3">
          {localCount === null
            ? t('syncDialog.deleteAccount.localNoteUncounted')
            : t('syncDialog.deleteAccount.localNote', { count: localCount })}
        </p>
      </Dialog.Body>
      <Dialog.Footer>
        <Button variant="primary" onClick={onCancel} disabled={isDeleting}>
          {t('common.cancel')}
        </Button>
        <Button variant="danger" onClick={onConfirm} loading={isDeleting}>
          {t('syncDialog.deleteAccount.confirm')}
        </Button>
      </Dialog.Footer>
    </Dialog.Root>
  );
}
