import { useEffect, useRef } from 'react';
import { useTranslation } from '@/i18n';
import { DESIGN_HASH_PREFIX } from '@/shared/plan/designLink';

/** Opens a `#design=` link, which an agent tool or a maker wrote, one time. */
export function useDesignLink(): void {
  const handled = useRef(false);
  const t = useTranslation();

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const { hash } = window.location;
    if (!hash.startsWith(DESIGN_HASH_PREFIX)) return;
    // Loaded on demand: design links are rare, and the designer's first paint stays small.
    void import('../utils/openDesignLink').then(({ openDesignLink }) =>
      openDesignLink(hash.slice(DESIGN_HASH_PREFIX.length), t)
    );
  }, [t]);
}
