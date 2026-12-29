import { useEffect } from 'react';
import { createLogger } from '@/core/logger';
import { isOk } from '@/core/result';
import { useTranslation } from '@/i18n';
import { useLatestRef } from '@/shared/hooks/useLatestRef';
import { watchLeaving } from '@/shared/pwa/pageLeave';
import { DESIGN_HASH_PREFIX, designExportFormat, designLinkFrom } from '@/shared/plan/designLink';
import { onDesignLeft } from '@/features/bin-designer/utils/designLeft';
import { handleLinkFailure } from '@/features/bin-designer/utils/linkLoadFailure';

const logger = createLogger('DesignLink');

/**
 * Opens a `#design=` link, which an agent tool or a maker wrote: at mount, and
 * when the address gets one while the designer is open. A link that is still
 * opening when the page closes, or when the hash changes again, changes nothing more.
 */
export function useDesignLink(): void {
  const t = useLatestRef(useTranslation());

  useEffect(() => {
    let live = true;
    let latest = 0;
    const open = (): void => {
      const { hash, search, pathname } = window.location;
      // Counted for any address, so a link in work goes stale when the hash moves on.
      latest += 1;
      const mine = latest;
      if (!hash.startsWith(DESIGN_HASH_PREFIX)) return;
      const isCurrent = (): boolean => live && mine === latest;
      const fail = (error: unknown): Promise<void> => {
        logger.warn('Design link did not open', { error: String(error) });
        return handleLinkFailure(error, {
          address: pathname + search + hash,
          message: () => t.current('share.problem.not-loaded'),
          isCurrent,
        });
      };
      // Loaded on demand: design links are rare, and the designer's first paint stays small.
      const opening = import('@/features/bin-designer/utils/openDesignLink').then(
        ({ openDesignLink }) =>
          openDesignLink(
            hash.slice(DESIGN_HASH_PREFIX.length),
            t.current,
            isCurrent,
            designExportFormat(search),
            designLinkFrom(search)
          )
      );
      void watchLeaving(opening).then(
        (opened) => (isOk(opened) ? undefined : fail(opened.error.cause)),
        fail
      );
    };
    open();
    window.addEventListener('hashchange', open);
    const unwatch = onDesignLeft(() => {
      latest += 1;
    });
    return () => {
      live = false;
      unwatch();
      window.removeEventListener('hashchange', open);
    };
  }, [t]);
}
