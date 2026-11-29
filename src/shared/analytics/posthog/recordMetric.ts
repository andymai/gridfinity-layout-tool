/**
 * Leaf-level `posthog.metrics` access, like `trackEvent.ts`: it imports only
 * `./init`, so the generation bridge and the mesh cache can reach it without
 * the #1466 import cycle through `./metrics`.
 */

import type { PostHog } from 'posthog-js';
import { isAnalyticsActive, whenPosthogReady } from './init';

export interface MetricSample {
  readonly type: 'count' | 'histogram';
  readonly name: string;
  readonly value: number;
  readonly unit?: 'ms' | 'bytes';
  /** PostHog keeps one set of bounds per histogram, so every caller passes the same bounds. */
  readonly bounds?: readonly number[];
  readonly attributes: Readonly<Record<string, string>>;
}

function send(posthog: PostHog, sample: MetricSample): void {
  const attributes = { ...sample.attributes };
  if (sample.type === 'count') {
    posthog.metrics.count(sample.name, sample.value, { attributes });
  } else {
    posthog.metrics.histogram(sample.name, sample.value, {
      unit: sample.unit,
      bounds: sample.bounds ? [...sample.bounds] : undefined,
      attributes,
    });
  }
}

/**
 * Records one sample once posthog-js has loaded. Sends nothing in dev or with
 * analytics turned off, where PostHog never starts.
 */
export function recordMetric(sample: MetricSample): void {
  try {
    if (!isAnalyticsActive()) return;
    void whenPosthogReady()
      .then((posthog) => {
        if (posthog && isAnalyticsActive()) send(posthog, sample);
      })
      .catch(() => {});
  } catch {
    // Analytics never breaks the app.
  }
}
