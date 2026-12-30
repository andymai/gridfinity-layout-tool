import { useState } from 'react';
import { clearCloudShareFromURL } from '@/core/storage';
import { useLayoutStore } from '@/core/store/layout';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog';
import { useCollabMode } from '@/shared/hooks/useCollabMode';
import { reloadApp } from '@/shared/pwa/staleRecovery';
import { reloadDroppingEdits } from '@/shared/utils/previewEdits';
import { closePreviewLink } from '@/features/cloud-share/utils/linkAtStart';

/**
 * Stands in for `SharedLayoutBanner` when its file does not load. Nothing saves
 * a shared preview by itself, so the person has to see that one is open.
 *
 * Import it by its path. In the barrel it could move into the file it replaces.
 */
export function SharedLayoutBannerFallback() {
  const t = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const name = useSharedPreviewStore((state) => state.sharedPreview?.originalName);
  const { isCollaborative } = useCollabMode();
  if (name === undefined || isCollaborative) return null;

  const discard = (): void => {
    const preview = useSharedPreviewStore.getState().sharedPreview;
    const leaveLink = (): void => {
      if (useSharedPreviewStore.getState().sharedPreview !== preview) return;
      clearCloudShareFromURL();
      closePreviewLink(preview);
    };
    const { layout } = useLayoutStore.getState();
    const reload = (): void => {
      void reloadDroppingEdits(
        () =>
          reloadApp('dialog_chunk_load:SharedLayoutBanner', {
            onReload: leaveLink,
            onRetry: reload,
          }),
        layout
      );
    };
    reload();
  };

  return (
    <div
      className="flex items-center justify-between gap-3 px-4 py-2 bg-accent text-on-accent"
      role="alert"
    >
      <span className="min-w-0 truncate text-sm font-medium">
        {t('share.banner.viewingLayout', { name })}
      </span>
      <div className="flex shrink-0 items-center gap-3">
        <span className="text-sm">{t('errorBoundary.heading')}</span>
        <Button
          variant="ghost"
          onClick={() => setConfirming(true)}
          className="shrink-0 whitespace-nowrap px-3 bg-surface text-content hover:bg-surface-hover"
        >
          {t('pwaUpdate.reload')}
        </Button>
      </div>
      <ConfirmDialog
        isOpen={confirming}
        title={t('share.banner.discardTitle')}
        message={t('share.banner.discardMessage')}
        confirmText={t('pwaUpdate.reload')}
        cancelText={t('share.banner.keepViewing')}
        destructive
        onConfirm={discard}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
