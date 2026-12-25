import { usePWAUpdateStore } from '@/core/store/pwaUpdate';
import { useToastStore } from '@/core/store/toast';
import type { TFunction } from '@/i18n';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { previewEdited } from './previewEdits';

// With no update ready, a plain reload would serve the same old version from the
// service worker's cache.
function updateApp(): void {
  const { applyUpdate } = usePWAUpdateStore.getState();
  if (applyUpdate !== null) applyUpdate();
  else void recoverStaleBundle('ask_ai_outdated', { force: true });
}

function offerReload(t: TFunction, message: string, onClick: () => void): void {
  useToastStore.getState().addToast({
    key: 'ask-ai-update',
    type: 'info',
    message,
    duration: 0,
    action: { label: t('pwaUpdate.reload'), onClick },
  });
}

/** Offers the reload that brings a tab from before a release up to the server's version. */
export function offerUpdate(t: TFunction): void {
  offerReload(t, t('askAi.update.needed'), () => {
    if (previewEdited()) offerReload(t, t('askAi.update.unsaved'), updateApp);
    else updateApp();
  });
}
