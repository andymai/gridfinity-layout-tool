import type { PostHog } from 'posthog-js';
import { getPosthogInstance, whenPosthogReady } from '@/shared/analytics/posthog/init';

export type FirstVisitChooserVariant = 'control' | 'chooser';

const FLAG_KEY = 'first-visit-chooser';
const FLAG_RESOLVE_TIMEOUT_MS = 2000;

let cached: Promise<FirstVisitChooserVariant> | null = null;

export function getFirstVisitChooserVariant(): Promise<FirstVisitChooserVariant> {
  if (cached) return cached;

  cached = new Promise<FirstVisitChooserVariant>((resolve) => {
    let settled = false;
    let unsubscribe: (() => void) | null = null;
    const isSettled = (): boolean => settled;

    const stopListening = (): void => {
      const off = unsubscribe;
      unsubscribe = null;
      if (typeof off !== 'function') return;
      try {
        off();
      } catch {
        unsubscribe = null;
      }
    };

    const finish = (value: FirstVisitChooserVariant): void => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve(value);
      stopListening();
    };

    const timeoutId = window.setTimeout(() => finish('control'), FLAG_RESOLVE_TIMEOUT_MS);

    const listen = (posthog: PostHog | null): void => {
      if (settled) return;
      if (!posthog) {
        finish('control');
        return;
      }
      try {
        unsubscribe = posthog.onFeatureFlags(() => {
          if (isSettled()) return;
          try {
            finish(posthog.getFeatureFlag(FLAG_KEY) === 'chooser' ? 'chooser' : 'control');
          } catch {
            finish('control');
          }
        });
        if (isSettled()) stopListening();
      } catch {
        finish('control');
      }
    };

    const instance = getPosthogInstance();
    if (instance) {
      listen(instance);
    } else {
      whenPosthogReady().then(listen, () => finish('control'));
    }
  });

  return cached;
}

export function _resetFirstVisitChooserFlagCache(): void {
  cached = null;
}
