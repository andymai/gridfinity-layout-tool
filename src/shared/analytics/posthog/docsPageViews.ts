/**
 * Page views for the docs site, which has no other PostHog code. The docs
 * share the app's origin, so `persistence: 'localStorage'` and the app's
 * host give a reader one PostHog ID across the docs and the app.
 */

/** Captures a `$pageview` when the path changed since the last one. */
export type DocsPageChanged = () => void;

/**
 * Starts PostHog for page views only, and captures the current page. Resolves
 * with null, without loading posthog-js, when there is no key or analytics is
 * off. `analyticsOn` is read again on each page change, so turning analytics
 * off in the app stops the counts without a reload.
 */
export async function startDocsPageViews(
  key: string | undefined,
  analyticsOn: () => boolean
): Promise<DocsPageChanged | null> {
  if (!key || !analyticsOn()) return null;
  const { default: posthog } = await import('posthog-js');
  posthog.init(key, {
    api_host: 'https://f.gridfinitylayouttool.com',
    ui_host: 'https://us.posthog.com',
    persistence: 'localStorage',
    // VitePress changes pages with pushState; the router hook counts them, and
    // skips a same-page anchor jump, which PostHog's history mode would count.
    capture_pageview: false,
    capture_pageleave: false,
    autocapture: false,
    rageclick: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    disable_session_recording: true,
    capture_exceptions: false,
    capture_performance: false,
    advanced_disable_flags: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
  });

  let lastPath: string | null = null;
  const pageChanged: DocsPageChanged = () => {
    const path = window.location.pathname;
    if (path === lastPath || !analyticsOn()) return;
    lastPath = path;
    posthog.capture('$pageview');
  };
  pageChanged();
  return pageChanged;
}
