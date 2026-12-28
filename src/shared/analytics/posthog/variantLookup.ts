import type { PostHog } from 'posthog-js';
import { getPosthogInstance, whenPosthogReady } from '@/shared/analytics/posthog/init';

const FLAG_RESOLVE_TIMEOUT_MS = 2000;

export interface VariantLookup<T extends string> {
  get: () => Promise<'control' | T>;
  reset: () => void;
}

export function createVariantLookup<T extends string>(
  flagKey: string,
  treatment: T
): VariantLookup<T> {
  type Variant = 'control' | T;
  let cached: Promise<Variant> | null = null;

  const lookUp = (): Promise<Variant> =>
    new Promise<Variant>((resolve) => {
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

      const finish = (value: Variant): void => {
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
              finish(posthog.getFeatureFlag(flagKey) === treatment ? treatment : 'control');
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

  return {
    get: () => {
      cached ??= lookUp();
      return cached;
    },
    reset: () => {
      cached = null;
    },
  };
}
