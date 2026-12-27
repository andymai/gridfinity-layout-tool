import { useSyncExternalStore } from 'react';
import { shallow } from 'zustand/shallow';
import { BREAKPOINTS } from '@/core/constants';
import { onMediaQueryChange } from '@/shared/utils/mediaQueryListener';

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

const subscribers = new Set<() => void>();
let snapshot: ResponsiveState | null = null;
let stopListening: (() => void) | null = null;

function refreshSnapshot(): ResponsiveState {
  const next = getResponsiveState();
  if (snapshot === null || !shallow(snapshot, next)) snapshot = next;
  return snapshot;
}

function publish(): void {
  const previous = snapshot;
  if (refreshSnapshot() === previous) return;
  for (const notify of subscribers) notify();
}

function startListening(): () => void {
  let resizeTimeout: number | undefined;

  const stopQueries = [
    `(max-width: ${BREAKPOINTS.MD - 1}px)`,
    `(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`,
    `(min-width: ${BREAKPOINTS.LG}px)`,
    '(pointer: coarse)',
    '(orientation: landscape)',
  ].map((query) => onMediaQueryChange(window.matchMedia(query), publish));

  const debouncedResizeHandler = () => {
    window.clearTimeout(resizeTimeout);
    resizeTimeout = window.setTimeout(publish, RESIZE_DEBOUNCE_MS);
  };
  window.addEventListener('resize', debouncedResizeHandler);

  return () => {
    for (const stop of stopQueries) stop();
    window.removeEventListener('resize', debouncedResizeHandler);
    window.clearTimeout(resizeTimeout);
  };
}

function subscribe(notify: () => void): () => void {
  subscribers.add(notify);
  if (stopListening === null) {
    stopListening = startListening();
    // The window can change between the first render and this first listener.
    refreshSnapshot();
  }

  return () => {
    subscribers.delete(notify);
    if (subscribers.size > 0) return;
    stopListening?.();
    stopListening = null;
  };
}

function getSnapshot(): ResponsiveState {
  // With no listener attached, nothing keeps the snapshot current.
  if (snapshot === null || stopListening === null) return refreshSnapshot();
  return snapshot;
}

/**
 * Hook for responsive breakpoint detection and touch capability.
 * Every consumer shares one state object and one set of window listeners, which
 * the first one to mount adds and the last one to unmount removes.
 * Breakpoint changes apply at once. During a resize, `viewportWidth` and
 * `viewportHeight` can be `RESIZE_DEBOUNCE_MS` behind the window, also for a
 * component that mounts then.
 */
export function useResponsive(): ResponsiveState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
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
  const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;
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
