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

/**
 * Hook for responsive breakpoint detection and touch capability.
 * Uses matchMedia for efficient breakpoint updates without resize event spam.
 * Resize events are debounced to improve INP during window resizing.
 */
export function useResponsive(): ResponsiveState {
  const [state, setState] = useState<ResponsiveState>(() => getResponsiveState());
  const resizeTimeoutRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const queries = [
      `(max-width: ${BREAKPOINTS.MD - 1}px)`,
      `(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`,
      `(min-width: ${BREAKPOINTS.LG}px)`,
      '(pointer: coarse)',
      '(orientation: landscape)',
    ];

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

    const unsubscribers = queries.map((query) => subscribeToQuery(query, updateState));

    window.addEventListener('resize', debouncedResizeHandler);

    updateState();

    return () => {
      for (const unsubscribe of unsubscribers) {
        unsubscribe();
      }
      window.removeEventListener('resize', debouncedResizeHandler);
      if (resizeTimeoutRef.current) {
        clearTimeout(resizeTimeoutRef.current);
      }
    };
  }, []);

  return state;
}

type LegacyMediaQueryList = {
  matches?: unknown;
  addEventListener?: unknown;
  removeEventListener?: unknown;
  addListener?: unknown;
  removeListener?: unknown;
};

function safeMatchMedia(query: string): LegacyMediaQueryList | null {
  try {
    if (typeof window.matchMedia !== 'function') {
      return null;
    }
    const result: unknown = window.matchMedia(query);
    return typeof result === 'object' && result !== null ? result : null;
  } catch {
    // A replaced matchMedia may throw; the caller falls back to innerWidth.
    return null;
  }
}

function callSafely(fn: unknown, target: object, args: unknown[]): boolean {
  if (typeof fn !== 'function') {
    return false;
  }
  try {
    (fn as (...fnArgs: unknown[]) => unknown).apply(target, args);
    return true;
  } catch {
    // A broken listener method on a replaced MediaQueryList must not crash the shell.
    return false;
  }
}

function subscribeToQuery(query: string, listener: () => void): () => void {
  const list = safeMatchMedia(query);
  if (!list) {
    return () => {};
  }
  if (
    typeof list.removeEventListener === 'function' &&
    callSafely(list.addEventListener, list, ['change', listener])
  ) {
    return () => {
      callSafely(list.removeEventListener, list, ['change', listener]);
    };
  }
  if (typeof list.removeListener === 'function' && callSafely(list.addListener, list, [listener])) {
    return () => {
      callSafely(list.removeListener, list, [listener]);
    };
  }
  return () => {};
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
  const isTouchDevice = safeMatchMedia('(pointer: coarse)')?.matches === true;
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
