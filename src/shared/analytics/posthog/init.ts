/**
 * PostHog initialization, opt-in/out, and core capture helper.
 * Lazy-loads posthog-js to avoid impacting initial bundle size.
 */

import type { PostHog } from 'posthog-js';
import { useSettingsStore } from '@/core/store/settings';
import { getDisplayMode } from '@/shared/pwa/displayMode';
import { readCampaignParams, showCampaignParams } from './campaignParams';
import {
  loadAnalyticsData,
  saveAnalyticsData,
  syncAnalyticsDataAcrossWindows,
} from '@/shared/analytics/posthog/identity';
import { filterExceptionForPosthog } from './errorFilters';
import { stripUrlFragments, whenLinkContentCleared } from './linkHash';
import { initWithVisitorId, optInWithNewVisitorId } from './visitorId';

// INITIALIZATION (LAZY LOADED)

let posthogInstance: PostHog | null = null;
let initPromise: Promise<void> | null = null;
let readyPromise: Promise<PostHog | null> = Promise.resolve(null);
let eventQueue: Array<{ name: string; properties: Record<string, unknown> }> = [];

/**
 * Get the PostHog instance (for modules that need direct access).
 * Returns null if not yet initialized or analytics is disabled.
 */
export function getPosthogInstance(): PostHog | null {
  return posthogInstance;
}

/**
 * Resolves with the instance once it is initialized and holds the visitor's ID,
 * or with null when analytics is off or posthog-js fails to load.
 */
export function whenPosthogReady(): Promise<PostHog | null> {
  return readyPromise;
}

const UPDATE_RELOAD_KEY = 'gridfinity-update-reload';
const UPDATE_RELOAD_MAX_GAP_MS = 5000;
let hasLookedForMark = false;

export function markUpdateReload(): void {
  try {
    sessionStorage.setItem(UPDATE_RELOAD_KEY, String(Date.now()));
  } catch {
    // Without the mark, the next pageview only counts as a normal visit.
  }
}

function takeUpdateReloadMark(): boolean {
  const isPageStart = !hasLookedForMark;
  hasLookedForMark = true;
  try {
    const markedAt = Number(sessionStorage.getItem(UPDATE_RELOAD_KEY) ?? NaN);
    sessionStorage.removeItem(UPDATE_RELOAD_KEY);
    const pageStartedAt = Date.now() - performance.now();
    return isPageStart && Math.abs(pageStartedAt - markedAt) < UPDATE_RELOAD_MAX_GAP_MS;
  } catch {
    // Without the mark, this pageview only counts as a normal visit.
    return false;
  }
}

export function initAnalytics(): void {
  if (initPromise) return;
  if (typeof window === 'undefined') return;
  if (import.meta.env.DEV) return; // Skip in development

  const isAfterUpdate = takeUpdateReloadMark();

  syncAnalyticsDataAcrossWindows();

  const { analyticsEnabled } = useSettingsStore.getState().settings;
  if (!analyticsEnabled) return;

  const key = import.meta.env.VITE_PUBLIC_POSTHOG_KEY as string | undefined;

  if (!key) {
    if ((import.meta.env.VITE_SELF_HOSTED as string | undefined) !== '1') {
      console.warn('Posthog API key not set, analytics disabled');
    }
    return;
  }

  // Before the routes replace the landing address.
  const campaign = readCampaignParams();
  let restoreAddress: () => void = () => {};

  let markReady: (instance: PostHog | null) => void = () => {};
  readyPromise = new Promise((resolve) => {
    markReady = resolve;
  });

  // Lazy load posthog-js, once a share or plan link's content has left the
  // address bar: the first pageview and session replay record the address.
  // `./events` imports this module, so a static import of it would close a cycle.
  initPromise = whenLinkContentCleared()
    .then(() => Promise.all([import('posthog-js'), import('./events')]))
    .then(([{ default: posthog }, events]) => {
      // The reader can turn analytics off while the start waits, and an
      // opt-out finds no instance to stop then. A later opt-in starts again.
      if (!useSettingsStore.getState().settings.analyticsEnabled) {
        initPromise = null;
        markReady(null);
        return;
      }
      restoreAddress = showCampaignParams(campaign);
      initWithVisitorId(posthog, key, {
        // PostHog's managed proxy: a DNS-only CNAME to PostHog's Cloudflare, so
        // captures never reach Vercel. The zone has a wildcard record to Vercel;
        // if the explicit `f` CNAME goes, every capture bills as a Vercel request.
        api_host: 'https://f.gridfinitylayouttool.com',
        ui_host: 'https://us.posthog.com',
        capture_pageview: false, // Manual pageview - auto mode fires on every replaceState
        capture_pageleave: true,
        persistence: 'localStorage',
        autocapture: false, // We'll track specific events manually
        // Support tickets arrive through the GitHub sync. The widget is never
        // shown, but loading it bills a $conversations_loaded on every page load.
        disable_conversations: true,

        // Error tracking - auto-capture exceptions
        capture_exceptions: true,

        metrics: { serviceName: 'gridfinity-web' },

        // Performance monitoring. $web_vitals bills four events per sampled
        // pageview and the dashboards read percentiles, which survive
        // sampling; network timing stays on because replay's network tab is
        // per-recording and cannot be sampled independently of it.
        capture_performance: {
          network_timing: true,
          web_vitals: Math.random() < 0.1,
        },

        // The single place exceptions are filtered and enriched. Every capture
        // path passes through here, native or explicit, so nothing needs a
        // second handler to add context. CaptureResult is a structural superset
        // of the shape filterExceptionForPosthog reads.
        before_send: (event) => {
          const kept = filterExceptionForPosthog(stripUrlFragments(event));
          if (!kept) return null;
          if (kept.event === '$exception') {
            // Explicit context wins: `captureException` callers pass details
            // about the specific failure that the ambient layout can't know.
            kept.properties = { ...events.getLayoutContext(), ...kept.properties };
          }
          // Per event, not `register_for_session`: PostHog clears session
          // properties when its session rotates after 30 idle minutes, and an
          // installed app window often stays open longer. Not `register`
          // either: a tab and the app window share its localStorage. Set last,
          // so it beats a stale value an older build registered in this tab.
          kept.properties = { ...kept.properties, display_mode: getDisplayMode() };
          const outgoing = kept as typeof event;
          events.attachPersonProperties(outgoing);
          return outgoing;
        },
      });
      const endsStoredOptOut =
        posthog.has_opted_out_capturing() && loadAnalyticsData().turnedOnByUser;
      if (endsStoredOptOut) optInWithNewVisitorId(posthog, { captureEventName: false });
      posthogInstance = posthog;

      // Before the page view, which carries them for a visitor with a profile.
      events.updatePersonProperties();

      // Fire a single pageview on app load
      posthog.capture('$pageview', isAfterUpdate ? { after_update: true } : undefined);
      restoreAddress();
      markReady(posthog);

      events.captureUtmParameters(campaign);
      events.listenForPwaInstall();
      events.listenForDisplayModeChanges();
      // Not awaited: a failure here must not stop the queued events below.
      void import('./emailContact')
        .then(({ startEmailContactSync }) => startEmailContactSync(posthog))
        .catch(() => undefined);

      // Flush queued events
      for (const event of eventQueue) {
        posthog.capture(event.name, event.properties);
      }
      eventQueue = [];
    })
    .catch(() => {
      restoreAddress();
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
    // Metric samples wait in memory for up to a minute, and the flush does not
    // check the opt-out, so drop them here.
    posthogInstance.metrics.reset();
  }
}

/**
 * Opt back into analytics tracking.
 * Called when user re-enables analytics in settings.
 */
export function optInAnalytics(): void {
  if (posthogInstance) {
    optInWithNewVisitorId(posthogInstance);
    void import('./emailContact').then(({ resyncEmailContact }) => resyncEmailContact());
    void import('./events').then(({ noteCurrentDisplayMode, updatePersonProperties }) => {
      updatePersonProperties();
      // A launch from the installed app while analytics was off went unrecorded.
      noteCurrentDisplayMode();
    });
  } else {
    saveAnalyticsData({ ...loadAnalyticsData(), turnedOnByUser: true });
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
