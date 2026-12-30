import { usePWAUpdateStore } from '@/core/store/pwaUpdate';
import { useToastStore } from '@/core/store/toast';
import type { TFunction } from '@/i18n';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { RELOAD_TOAST, reloadPastPreview } from '@/shared/utils/previewEdits';

// With no update ready, a plain reload would serve the same old version from the
// service worker's cache.
function updateApp(t: TFunction): void {
  const { applyUpdate } = usePWAUpdateStore.getState();
  if (applyUpdate !== null) applyUpdate();
  else reloadPastPreview(t, () => recoverStaleBundle('ask_ai_outdated', { force: true }));
}

/** Offers the reload that brings a tab from before a release up to the server's version. */
export function offerUpdate(t: TFunction): void {
  useToastStore.getState().addToast({
    key: RELOAD_TOAST,
    type: 'info',
    message: t('askAi.update.needed'),
    duration: 0,
    action: { label: t('pwaUpdate.reload'), onClick: () => updateApp(t) },
  });
}
