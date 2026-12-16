import { useCallback } from 'react';
import type { ComponentProps } from 'react';
import { ConfirmDialog as ConfirmDialogBase } from '@/design-system';
import { useTranslation } from '@/i18n';

type BaseProps = ComponentProps<typeof ConfirmDialogBase>;

interface ConfirmDialogProps extends Pick<
  BaseProps,
  'isOpen' | 'title' | 'message' | 'confirmText' | 'destructive' | 'onConfirm' | 'onCancel'
> {
  cancelText?: string;
}

/**
 * A question that closes on either answer. For an answer that takes time or can
 * fail, use the design system's `ConfirmDialog` and its `busy` and `error`.
 */
export function ConfirmDialog({ cancelText, onConfirm, onCancel, ...rest }: ConfirmDialogProps) {
  const t = useTranslation();

  const handleConfirm = useCallback(() => {
    onConfirm();
    onCancel();
  }, [onConfirm, onCancel]);

  return (
    <ConfirmDialogBase
      {...rest}
      cancelText={cancelText ?? t('common.cancel')}
      onConfirm={handleConfirm}
      onCancel={onCancel}
    />
  );
}
