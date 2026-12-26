import { useState, useEffect } from 'react';
import { onMediaQueryChange } from '@/shared/utils/mediaQueryListener';

const QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Detects the user's OS-level `prefers-reduced-motion` setting.
 * Returns `true` when the user prefers reduced motion.
 * Reacts to runtime changes (e.g., toggling the setting while the app is open).
 */
export function usePrefersReducedMotion(): boolean {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia(QUERY).matches;
  });

  useEffect(() => {
    const mql = window.matchMedia(QUERY);
    const handler = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };
    return onMediaQueryChange(mql, handler);
  }, []);

  return prefersReducedMotion;
}
