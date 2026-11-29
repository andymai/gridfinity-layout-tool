/**
 * PostHog initialization, opt-in/out, and core capture helper.
 * Lazy-loads posthog-js to avoid impacting initial bundle size.
 */

import type { PostHog } from 'posthog-js';
import { useSettingsStore } from '@/core/store/settings';
import { getDisplayMode } from '@/shared/pwa/displayMode';
import { getStableUserId, syncAnalyticsDataAcrossWindows } from './identity';
import { filterExceptionForPosthog } from './errorFilters';
import { stripUrlFragments, whenLinkContentCleared } from './linkHash';

// INITIALIZATION (LAZY LOADED)

let posthogInstance: PostHog | null = null;
let initPromise: Promise<void> | null = null;
let readyPromise: Promise<PostHog | null> = Promise.resolve(null);
let eventQueue: Array<{ name: string; properties: Record<string, unknown> }> = [];

export interface MetricSample {
  readonly type: 'count' | 'histogram';
  readonly name: string;
  readonly value: number;
  readonly unit?: 'ms' | 'bytes';
  /** PostHog fixes a histogram's buckets from its first sample, so every caller passes the same bounds. */
  readonly bounds?: readonly number[];
  readonly attributes: Readonly<Record<string, string>>;
}

// A cold start can finish several builds before posthog-js has loaded.
const METRIC_QUEUE_LIMIT = 200;
let metricQueue: MetricSample[] = [];
/**
 * Supplies layout context to natively-captured exceptions.
 *
 * Assigned once `./events` has loaded. Held as a reference rather than imported
 * because `eventsErrors` imports `getPosthogInstance` from this module, and a
 * static import back would close that cycle.
 */
let getExceptionContext: (() => Record<string, unknown>) | null = null;

/**
 * Get the PostHog instance (for modules that need direct access).
 * Returns null if not yet initialized or analytics is disabled.
 */
export function getPosthogInstance(): PostHog | null {
  return posthogInstance;
}

/**
 * Resolves with the instance once it is initialized and identified, or with
 * null when analytics is off or posthog-js fails to load.
 */
export function whenPosthogReady(): Promise<PostHog | null> {
  return readyPromise;
}

export function initAnalytics(): void {
  if (initPromise) return;
  if (typeof window === 'undefined') return;
  if (import.meta.env.DEV) return; // Skip in development

  const { analyticsEnabled } = useSettingsStore.getState().settings;
  if (!analyticsEnabled) return;

  const key = import.meta.env.VITE_PUBLIC_POSTHOG_KEY as string | undefined;

  if (!key) {
    if ((import.meta.env.VITE_SELF_HOSTED as string | undefined) !== '1') {
      console.warn('Posthog API key not set, analytics disabled');
    }
    return;
  }

  syncAnalyticsDataAcrossWindows();

  let markReady: (instance: PostHog | null) => void = () => {};
  readyPromise = new Promise((resolve) => {
    markReady = resolve;
  });

  // Lazy load posthog-js, once a share or plan link's content has left the
  // address bar: the first pageview and session replay record the address.
  initPromise = whenLinkContentCleared()
    .then(() => import('posthog-js'))
    .then(async ({ default: posthog }) => {
      // The reader can turn analytics off while the start waits, and an
      // opt-out finds no instance to stop then. A later opt-in starts again.
      if (!useSettingsStore.getState().settings.analyticsEnabled) {
        initPromise = null;
        markReady(null);
        return;
      }
      posthog.init(key, {
        // PostHog's managed proxy: a DNS-only CNAME to PostHog's Cloudflare, so
        // captures never reach Vercel. The zone has a wildcard record to Vercel;
        // if the explicit `f` CNAME goes, every capture bills as a Vercel request.
        api_host: 'https://f.gridfinitylayouttool.com',
        ui_host: 'https://us.posthog.com',
        capture_pageview: false, // Manual pageview - auto mode fires on every replaceState
        capture_pageleave: true,
        persistence: 'localStorage',
        autocapture: false, // We'll track specific events manually

        // Error tracking - auto-capture exceptions
        capture_exceptions: true,

        metrics: { serviceName: 'gridfinity-web' },

        // Performance monitoring. $web_vitals bills four events per sampled
        // pageview and the dashboards read percentiles, which survive
        // sampling; network timing stays on because replay's network tab is
        // per-recording and cannot be sampled independently of it.
        capture_performance: {
          network_timing: true,
          web_vitals: Math.random() < 0.25,
        },

        // The single place exceptions are filtered and enriched. Every capture
        // path passes through here, native or explicit, so nothing needs a
        // second handler to add context. CaptureResult is a structural superset
        // of the shape filterExceptionForPosthog reads.
        before_send: (event) => {
          const kept = filterExceptionForPosthog(stripUrlFragments(event));
          if (!kept) return null;
          if (kept.event === '$exception' && getExceptionContext) {
            // Explicit context wins: `captureException` callers pass details
            // about the specific failure that the ambient layout can't know.
            kept.properties = { ...getExceptionContext(), ...kept.properties };
          }
          // Per event, not `register_for_session`: PostHog clears session
          // properties when its session rotates after 30 idle minutes, and an
          // installed app window often stays open longer. Not `register`
          // either: a tab and the app window share its localStorage. Set last,
          // so it beats a stale value an older build registered in this tab.
          kept.properties = { ...kept.properties, display_mode: getDisplayMode() };
          return kept as typeof event;
        },
      });
      posthogInstance = posthog;

      // Fire a single pageview on app load
      posthog.capture('$pageview');

      // Identify user with stable ID for person properties & cohorts.
      // posthog-js debounces its first flag request by a few milliseconds, so
      // identifying in the same tick as init() sends that request under the
      // stable ID. Experiment bucketing depends on it: no await before this.
      const userId = getStableUserId();
      posthog.identify(userId);
      markReady(posthog);

      // Set person properties (these persist across sessions)
      // Deferred import to avoid circular dependency: events.ts imports capture from init.ts.
      const {
        updatePersonProperties,
        getLayoutContext,
        listenForPwaInstall,
        listenForDisplayModeChanges,
        captureUtmParameters,
      } = await import('./events');
      // Exceptions thrown before this resolves are still captured, just without
      // the layout context `before_send` attaches once this is set.
      getExceptionContext = getLayoutContext;
      updatePersonProperties();
      captureUtmParameters();
      listenForPwaInstall();
      listenForDisplayModeChanges();

      // Flush queued events
      for (const event of eventQueue) {
        posthog.capture(event.name, event.properties);
      }
      eventQueue = [];
      const queuedMetrics = metricQueue;
      metricQueue = [];
      for (const sample of queuedMetrics) {
        recordMetric(sample);
      }
    })
    .catch(() => {
      initPromise = null;
      markReady(null);
    });
}

export function isAnalyticsActive(): boolean {
  return initPromise !== null && useSettingsStore.getState().settings.analyticsEnabled;
}

/**
 * Opt out of analytics tracking.
 * Called when user disables analytics in settings.
 */
export function optOutAnalytics(): void {
  if (posthogInstance) {
    posthogInstance.opt_out_capturing();
  }
}

/**
 * Opt back into analytics tracking.
 * Called when user re-enables analytics in settings.
 */
export function optInAnalytics(): void {
  if (posthogInstance) {
    posthogInstance.opt_in_capturing();
    // A launch from the installed app while analytics was off went unrecorded.
    void import('./events').then(({ noteCurrentDisplayMode }) => noteCurrentDisplayMode());
  } else {
    // Not started yet: a start still waiting goes on and checks the switch
    // again before it initializes, and one that failed or stopped cleared
    // initPromise, so this starts it again.
    initAnalytics();
  }
}

/**
 * Internal capture function that queues events if posthog isn't ready yet.
 */
export function capture(name: string, properties: Record<string, unknown>): void {
  if (posthogInstance) {
    posthogInstance.capture(name, properties);
  } else if (initPromise) {
    // Queue event to be sent when posthog loads
    eventQueue.push({ name, properties });
  }
  // If no initPromise, analytics is disabled (dev mode or missing env vars)
}

function sendMetric(instance: PostHog, sample: MetricSample): void {
  const attributes = { ...sample.attributes };
  if (sample.type === 'count') {
    instance.metrics.count(sample.name, sample.value, { attributes });
  } else {
    instance.metrics.histogram(sample.name, sample.value, {
      unit: sample.unit,
      bounds: sample.bounds ? [...sample.bounds] : undefined,
      attributes,
    });
  }
}

/**
 * Records one metric sample through `posthog.metrics`, queued like events
 * until posthog-js loads. Sends nothing in dev or with analytics turned off.
 */
export function recordMetric(sample: MetricSample): void {
  try {
    if (import.meta.env.DEV) return;
    if (!useSettingsStore.getState().settings.analyticsEnabled) return;
    if (posthogInstance) {
      sendMetric(posthogInstance, sample);
    } else if (initPromise && metricQueue.length < METRIC_QUEUE_LIMIT) {
      metricQueue.push(sample);
    }
  } catch {
    // Analytics never breaks the app.
  }
}
