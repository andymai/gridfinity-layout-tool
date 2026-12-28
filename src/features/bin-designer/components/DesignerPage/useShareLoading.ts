/**
 * Hook that handles `?share=<id>` URL parameter on mount.
 *
 * Opens the shared design as a new saved design, cleans the URL, and exposes a
 * loading flag for the banner.
 */

import { useState, useEffect, useRef } from 'react';
import { createLogger } from '@/core/logger';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useLatestRef } from '@/shared/hooks/useLatestRef';

const logger = createLogger('DesignShare');

export function useShareLoading(): boolean {
  const addToast = useToastStore((s) => s.addToast);
  const t = useLatestRef(useTranslation());

  const shareHandled = useRef(false);
  const isWanted = useRef(true);
  const [shareLoading, setShareLoading] = useState(() => {
    const id = new URLSearchParams(window.location.search).get('share');
    return Boolean(id);
  });

  // The share stops when the person goes to another design. The startup load does not
  // stop it: it opens a design where none was open, and sends no popstate.
  useEffect(() => {
    isWanted.current = true;
    const stop = (): void => {
      isWanted.current = false;
    };
    const unsubscribe = useDesignerStore.subscribe((now, before) => {
      if (before.currentDesignId && now.currentDesignId !== before.currentDesignId) stop();
    });
    const onAddress = (): void => {
      const id = new URLSearchParams(window.location.search).get('id');
      if (id && id !== useDesignerStore.getState().currentDesignId) stop();
    };
    window.addEventListener('popstate', onAddress);
    return () => {
      stop();
      unsubscribe();
      window.removeEventListener('popstate', onAddress);
    };
  }, []);

  useEffect(() => {
    if (shareHandled.current) return;
    shareHandled.current = true;

    const urlParams = new URLSearchParams(window.location.search);
    const shareId = urlParams.get('share');
    if (!shareId) return;

    // Clean URL immediately (remove ?share= param)
    const url = new URL(window.location.href);
    url.searchParams.delete('share');
    window.history.replaceState({}, '', url.pathname + url.search);

    void import('@/features/bin-designer/utils/openDesignLink')
      .then(({ openSharedDesign }) => openSharedDesign(shareId, t.current, () => isWanted.current))
      .catch((error: unknown) => {
        logger.warn('Shared design did not open', { error: String(error) });
        if (!isWanted.current) return;
        addToast({
          message: t.current('binDesigner.toast.sharedDesignLoadFailed'),
          type: 'error',
          duration: 5000,
        });
      })
      .finally(() => setShareLoading(false));
  }, [addToast, t]);

  return shareLoading;
}
