/**
 * Hook that handles `?share=<id>` URL parameter on mount.
 *
 * Opens the shared design as a new saved design, cleans the URL, and exposes a
 * loading flag for the banner.
 */

import { useState, useEffect, useRef } from 'react';
import { createLogger } from '@/core/logger';
import { useTranslation } from '@/i18n';
import { onDesignLeft } from '@/features/bin-designer/utils/designLeft';
import { handleLinkFailure } from '@/features/bin-designer/utils/linkLoadFailure';
import { useLatestRef } from '@/shared/hooks/useLatestRef';
import { watchLeaving } from '@/shared/pwa/pageLeave';

const logger = createLogger('DesignShare');

export function useShareLoading(): boolean {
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
    const unwatch = onDesignLeft(stop);
    return () => {
      stop();
      unwatch();
    };
  }, []);

  useEffect(() => {
    if (shareHandled.current) return;
    shareHandled.current = true;

    const urlParams = new URLSearchParams(window.location.search);
    const shareId = urlParams.get('share');
    if (!shareId) return;

    const url = new URL(window.location.href);
    const address = url.pathname + url.search + url.hash;
    url.searchParams.delete('share');
    window.history.replaceState({}, '', url.pathname + url.search);

    const opening = import('@/features/bin-designer/utils/openDesignLink').then(
      ({ openSharedDesign }) => openSharedDesign(shareId, t.current, () => isWanted.current)
    );
    void watchLeaving(opening)
      .catch((error: unknown) => {
        logger.warn('Shared design did not open', { error: String(error) });
        return handleLinkFailure(error, {
          address,
          message: () => t.current('binDesigner.toast.sharedDesignLoadFailed'),
          isCurrent: () => isWanted.current,
        });
      })
      .finally(() => setShareLoading(false));
  }, [t]);

  return shareLoading;
}
