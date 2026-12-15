import { getPosthogInstance } from '@/shared/analytics/posthog/init';

export type FirstVisitChooserVariant = 'control' | 'chooser';

const FLAG_KEY = 'first-visit-chooser';
const FLAG_RESOLVE_TIMEOUT_MS = 2000;

let cached: Promise<FirstVisitChooserVariant> | null = null;

export function getFirstVisitChooserVariant(): Promise<FirstVisitChooserVariant> {
  if (cached) return cached;

  cached = new Promise<FirstVisitChooserVariant>((resolve) => {
    const posthog = getPosthogInstance();
    if (!posthog) {
      resolve('control');
      return;
    }

    let settled = false;
    const finish = (value: FirstVisitChooserVariant): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const timeoutId = window.setTimeout(() => finish('control'), FLAG_RESOLVE_TIMEOUT_MS);

    try {
      posthog.onFeatureFlags(() => {
        window.clearTimeout(timeoutId);
        try {
          finish(posthog.getFeatureFlag(FLAG_KEY) === 'chooser' ? 'chooser' : 'control');
        } catch {
          finish('control');
        }
      });
    } catch {
      window.clearTimeout(timeoutId);
      finish('control');
    }
  });

  return cached;
}

export function _resetFirstVisitChooserFlagCache(): void {
  cached = null;
}
