import { useState, useEffect, useRef } from 'react';
import { BREAKPOINTS } from '@/core/constants';

export type LayoutMode = 'mobile' | 'tablet' | 'desktop';

export interface ResponsiveState {
  /** Screen width < 768px */
  isMobile: boolean;
  /** Screen width 768-899px */
  isTablet: boolean;
  /** Screen width >= 900px */
  isDesktop: boolean;
  /** Device has touch capability (coarse pointer) */
  isTouchDevice: boolean;
  /** Current layout mode based on viewport */
  layoutMode: LayoutMode;
  /** Viewport width in pixels */
  viewportWidth: number;
  /** Viewport height in pixels */
  viewportHeight: number;
  /** Device is in landscape orientation (width > height) */
  isLandscape: boolean;
}

// Debounce delay for resize events (ms)
// This improves INP by reducing state updates during continuous resize
const RESIZE_DEBOUNCE_MS = 100;

const MEDIA_QUERIES: readonly string[] = [
  `(max-width: ${BREAKPOINTS.MD - 1}px)`,
  `(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`,
  `(min-width: ${BREAKPOINTS.LG}px)`,
  '(pointer: coarse)',
  '(orientation: landscape)',
];

interface MediaQueryLike {
  matches?: unknown;
  addEventListener?: unknown;
  removeEventListener?: unknown;
  addListener?: unknown;
  removeListener?: unknown;
}

function getMediaQueryList(query: string): MediaQueryLike | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  try {
    const mql: unknown = window.matchMedia(query);
    return typeof mql === 'object' && mql !== null ? mql : null;
  } catch (error) {
    console.warn(`matchMedia failed for ${query}:`, error);
    return null;
  }
}

function subscribeMediaQuery(mql: unknown, handler: () => void): () => void {
  if (typeof mql !== 'object' || mql === null) return () => {};
  const query = mql as MediaQueryLike;
  if (typeof query.addEventListener === 'function') {
    query.addEventListener.call(mql, 'change', handler);
    return () => {
      if (typeof query.removeEventListener === 'function') {
        query.removeEventListener.call(mql, 'change', handler);
      }
    };
  }
  if (typeof query.addListener === 'function') {
    query.addListener.call(mql, handler);
    return () => {
      if (typeof query.removeListener === 'function') {
        query.removeListener.call(mql, handler);
      }
    };
  }
  return () => {};
}

/**
 * Hook for responsive breakpoint detection and touch capability.
 * Uses matchMedia for efficient breakpoint updates without resize event spam.
 * Resize events are debounced to improve INP during window resizing.
 */
export function useResponsive(): ResponsiveState {
  const [state, setState] = useState<ResponsiveState>(() => getResponsiveState());
  const resizeTimeoutRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    // Immediate update for breakpoint changes (these are already efficient)
    const updateState = () => {
      setState(getResponsiveState());
    };

    // Debounced update for resize events (only affects viewportWidth/Height)
    // This prevents excessive re-renders during continuous resize dragging
    const debouncedResizeHandler = () => {
      if (resizeTimeoutRef.current) {
        clearTimeout(resizeTimeoutRef.current);
      }
      resizeTimeoutRef.current = window.setTimeout(() => {
        setState(getResponsiveState());
      }, RESIZE_DEBOUNCE_MS);
    };

    const unsubscribers = MEDIA_QUERIES.map((query) =>
      subscribeMediaQuery(getMediaQueryList(query), updateState)
    );

    // Debounce resize events for viewport dimension updates
    window.addEventListener('resize', debouncedResizeHandler);

    updateState();

    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
      window.removeEventListener('resize', debouncedResizeHandler);
      if (resizeTimeoutRef.current) {
        clearTimeout(resizeTimeoutRef.current);
      }
    };
  }, []);

  return state;
}

/**
 * Get current responsive state from window.
 */
function getResponsiveState(): ResponsiveState {
  if (typeof window === 'undefined') {
    // SSR fallback - assume desktop
    return {
      isMobile: false,
      isTablet: false,
      isDesktop: true,
      isTouchDevice: false,
      layoutMode: 'desktop',
      viewportWidth: 1280,
      viewportHeight: 720,
      isLandscape: true,
    };
  }

  const width = window.innerWidth;
  const height = window.innerHeight;
  const isMobile = width < BREAKPOINTS.MD;
  const isTablet = width >= BREAKPOINTS.MD && width < BREAKPOINTS.LG;
  const isDesktop = width >= BREAKPOINTS.LG;
  const isTouchDevice = getMediaQueryList('(pointer: coarse)')?.matches === true;
  const isLandscape = width > height;

  let layoutMode: LayoutMode = 'desktop';
  if (isMobile) {
    layoutMode = 'mobile';
  } else if (isTablet) {
    layoutMode = 'tablet';
  }

  return {
    isMobile,
    isTablet,
    isDesktop,
    isTouchDevice,
    layoutMode,
    viewportWidth: width,
    viewportHeight: height,
    isLandscape,
  };
}
