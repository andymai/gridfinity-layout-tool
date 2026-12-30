/**
 * Overlay components rendered alongside the 3D canvas:
 *   - `TouchHint`: first-visit-only mobile gesture hint, persisted by
 *     `dismissedHints[]` in settings.
 *   - `GeneratingIndicator`: SimCity-style cycling loading messages shown
 *     during mesh regeneration.
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import type { ReactNode } from 'react';
import { useSettingsStore } from '@/core/store/settings';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { useTranslation } from '@/i18n';
import { HintCard } from '@/shared/components/preview/bars/HintCard';

export function TouchHint({
  viewChanged = false,
  next = null,
}: {
  readonly next?: ReactNode;
  /** They found the controls. The way back shows from here on, and the hint would cover it. */
  readonly viewChanged?: boolean;
}) {
  const t = useTranslation();
  const { isTouchDevice, isDesktop } = useResponsive();
  const dismissed = useSettingsStore((s) => s.settings.dismissedHints.includes('designer-touch'));

  const visible = isTouchDevice && !isDesktop && !dismissed;

  const dismiss = useCallback(() => {
    const { settings, updateSetting } = useSettingsStore.getState();
    // Dedupe — multiple tabs / stale local state could otherwise push the
    // same id repeatedly and bloat the persisted list.
    if (settings.dismissedHints.includes('designer-touch')) return;
    updateSetting('dismissedHints', [...settings.dismissedHints, 'designer-touch']);
  }, []);

  // Reset view undoes the change, and the hint must not come back with it.
  useEffect(() => {
    if (viewChanged && visible) dismiss();
  }, [viewChanged, visible, dismiss]);

  if (!visible) return next;
  if (viewChanged) return null;

  const gestures = ['dragToOrbit', 'pinchToZoom', 'doubleTapToReset'] as const;
  return (
    <HintCard
      label={t('binDesigner.touchGestureHints')}
      closeLabel={t('binDesigner.dismissTouchHints')}
      onClose={dismiss}
    >
      <span className="flex flex-wrap gap-x-3">
        {gestures.map((gesture) => (
          <span key={gesture} className="whitespace-nowrap">
            {t(`binDesigner.${gesture}`)}
          </span>
        ))}
      </span>
    </HintCard>
  );
}

/** Number of nostalgic loading messages (SimCity/Maxis-inspired) available in i18n */
const LOADING_MESSAGE_COUNT = 12;

/**
 * Nostalgic loading indicator that cycles through SimCity-style messages.
 * Shows at the bottom left of the 3D preview during mesh regeneration.
 */
export function GeneratingIndicator() {
  const t = useTranslation();
  const prefersReducedMotion = usePrefersReducedMotion();
  const reduceMotionSetting = useSettingsStore((s) => s.settings.reduceMotion);
  const reduceMotion = prefersReducedMotion || reduceMotionSetting;

  const loadingMessages = useMemo(
    () =>
      Array.from({ length: LOADING_MESSAGE_COUNT }, (_, i) => t(`binDesigner.loadingMessage.${i}`)),
    [t]
  );

  const [messageIndex, setMessageIndex] = useState(() =>
    Math.floor(Math.random() * LOADING_MESSAGE_COUNT)
  );

  // Cycle through messages every 1.5 seconds; skip when motion is reduced.
  useEffect(() => {
    if (reduceMotion) return;
    const interval = setInterval(() => {
      setMessageIndex((prev) => (prev + 1) % LOADING_MESSAGE_COUNT);
    }, 1500);
    return () => clearInterval(interval);
  }, [reduceMotion]);

  return (
    <div role="status" aria-live="polite" className="min-w-0">
      <div className="flex items-center gap-2 rounded-md bg-surface-elevated/80 px-2 py-1 text-label">
        <svg
          className="h-3 w-3 shrink-0 animate-spin text-content-secondary motion-reduce:animate-none"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle
            className="opacity-20"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="3"
          />
          <path
            className="opacity-80"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
          />
        </svg>
        <span className="truncate text-content-secondary">{loadingMessages[messageIndex]}</span>
      </div>
    </div>
  );
}
