/**
 * Overlay components rendered alongside the 3D canvas:
 *   - `TouchHint`: first-visit-only mobile gesture hint, persisted by
 *     `dismissedHints[]` in settings.
 *   - `GeneratingIndicator`: SimCity-style cycling loading messages shown
 *     during mesh regeneration.
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import type { ReactNode } from 'react';
import { IconButton } from '@/design-system';
import { cn } from '@/design-system/cn';
import { useSettingsStore } from '@/core/store/settings';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { useTranslation } from '@/i18n';
import { HintCard } from '@/shared/components/preview/bars/HintCard';

export function TouchHint({
  docked = false,
  viewChanged = false,
  next = null,
}: {
  readonly docked?: boolean;
  /** Takes the place of this hint once it is over. */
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

  if (docked) {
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

  return (
    <div
      className="absolute inset-x-0 bottom-3 flex justify-center"
      role="status"
      aria-label={t('binDesigner.touchGestureHints')}
    >
      <div
        data-dark-surface=""
        className="flex items-center gap-3 rounded-full bg-black/70 px-4 py-2 text-label text-white shadow-lg backdrop-blur-sm"
      >
        <span>{t('binDesigner.dragToOrbit')}</span>
        <span className="h-3 w-px bg-white/30" />
        <span>{t('binDesigner.pinchToZoom')}</span>
        <span className="h-3 w-px bg-white/30" />
        <span>{t('binDesigner.doubleTapToReset')}</span>
        <IconButton
          variant="ghost"
          touchTarget={false}
          onClick={dismiss}
          className="ml-1 rounded-full p-2 hover:bg-white/20 min-w-[36px] min-h-[36px]"
          aria-label={t('binDesigner.dismissTouchHints')}
        >
          <svg
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 12 12"
            aria-hidden="true"
          >
            <path d="M3 3l6 6M9 3l-6 6" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </IconButton>
      </div>
    </div>
  );
}

/** Number of nostalgic loading messages (SimCity/Maxis-inspired) available in i18n */
const LOADING_MESSAGE_COUNT = 12;

/**
 * Nostalgic loading indicator that cycles through SimCity-style messages.
 * Shows at the bottom center of the 3D preview during mesh regeneration.
 */
export function GeneratingIndicator({ docked = false }: { readonly docked?: boolean }) {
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
    <div
      className={docked ? undefined : 'absolute inset-x-0 bottom-4 flex justify-center'}
      role="status"
      aria-live="polite"
    >
      <div
        className={
          docked
            ? 'flex items-center gap-2 rounded-md bg-surface-elevated/80 px-2 py-1 text-label'
            : 'flex items-center gap-2.5 rounded-lg border border-stroke-subtle bg-surface-elevated/95 px-4 py-2 font-mono text-xs shadow-lg backdrop-blur-sm'
        }
      >
        <svg
          className={cn(
            'shrink-0 animate-spin motion-reduce:animate-none',
            docked ? 'h-3 w-3 text-content-secondary' : 'h-4 w-4 text-accent'
          )}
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
        <span className="text-content-secondary">{loadingMessages[messageIndex]}</span>
      </div>
    </div>
  );
}
