import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { ConfirmDialog } from '@/design-system';
import { useTranslation } from '@/i18n';

/** Asks before another layout takes the place of an edited preview (`mayLeavePreview`). */
export function PreviewLeaveDialog() {
  const t = useTranslation();
  const answer = useSharedPreviewStore((state) => state.leaveQuestion);
  const name = useSharedPreviewStore((state) => state.sharedPreview?.originalName ?? '');

  return (
    <ConfirmDialog
      isOpen={answer !== null}
      title={t('share.banner.discardTitle')}
      message={t('share.banner.leaveMessage', { name })}
      confirmText={t('share.banner.discardConfirm')}
      cancelText={t('share.banner.keepViewing')}
      destructive
      onConfirm={() => answer?.(true)}
      onCancel={() => answer?.(false)}
    />
  );
}
