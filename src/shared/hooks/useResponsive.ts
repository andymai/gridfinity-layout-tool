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

    const unsubscribes = [
      `(max-width: ${BREAKPOINTS.MD - 1}px)`,
      `(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`,
      `(min-width: ${BREAKPOINTS.LG}px)`,
      '(pointer: coarse)',
      '(orientation: landscape)',
    ].map((query) => subscribeToMediaQuery(query, updateState));

    // Debounce resize events for viewport dimension updates
    window.addEventListener('resize', debouncedResizeHandler);

    updateState();

    return () => {
      unsubscribes.forEach((unsubscribe) => unsubscribe());
      window.removeEventListener('resize', debouncedResizeHandler);
      if (resizeTimeoutRef.current) {
        clearTimeout(resizeTimeoutRef.current);
      }
    };
  }, []);

  return state;
}

interface MediaQueryLike {
  matches?: boolean;
  addEventListener?: (type: 'change', listener: () => void) => void;
  removeEventListener?: (type: 'change', listener: () => void) => void;
  addListener?: (listener: () => void) => void;
  removeListener?: (listener: () => void) => void;
}

function isMediaQueryLike(value: unknown): value is MediaQueryLike {
  return typeof value === 'object' && value !== null;
}

function queryMedia(query: string): MediaQueryLike | undefined {
  if (typeof window.matchMedia !== 'function') return undefined;
  try {
    const result: unknown = window.matchMedia(query);
    return isMediaQueryLike(result) ? result : undefined;
  } catch {
    return undefined;
  }
}

function subscribeToMediaQuery(query: string, onChange: () => void): () => void {
  const mql = queryMedia(query);
  if (!mql) return noop;
  try {
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', onChange);
        }
      };
    }
    if (typeof mql.addListener === 'function') {
      mql.addListener(onChange);
      return () => {
        if (typeof mql.removeListener === 'function') {
          mql.removeListener(onChange);
        }
      };
    }
  } catch {
    return noop;
  }
  return noop;
}

function noop(): void {}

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
  const isTouchDevice = queryMedia('(pointer: coarse)')?.matches === true;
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
