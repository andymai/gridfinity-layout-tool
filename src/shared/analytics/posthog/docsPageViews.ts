/**
 * Page views for the docs site, which has no other PostHog code. The docs
 * share the app's origin and its visitor ID, so a reader has one PostHog ID
 * across the docs and the app.
 */

/**
 * Takes the address read when the page changed, not when this runs: changes
 * made while posthog-js loads replay after the address has moved on.
 */
export type DocsPageChanged = (url: string) => void;

let capture: ((event: string, properties: Record<string, string>) => void) | null = null;

/** Sends one event after the page views started; before that, or with analytics off, it sends nothing. */
export function captureDocsEvent(event: string, properties: Record<string, string>): void {
  capture?.(event, properties);
}

/**
 * Resolves with null, without loading posthog-js, when there is no key or
 * analytics is off. `analyticsOn` is read again on each page change, so
 * turning analytics off in the app stops the counts without a reload.
 */
export async function startDocsPageViews(
  key: string | undefined,
  analyticsOn: () => boolean,
  firstUrl: string
): Promise<DocsPageChanged | null> {
  if (!key || !analyticsOn()) return null;
  const [{ default: posthog }, { initWithVisitorId }, { saveDocsVisitorId }] = await Promise.all([
    import('posthog-js'),
    import('./visitorId'),
    import('./identity'),
  ]);
  initWithVisitorId(
    posthog,
    key,
    {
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
    },
    saveDocsVisitorId
  );

  capture = (event, properties) => {
    if (analyticsOn()) posthog.capture(event, properties);
  };
  let lastPath: string | null = null;
  const pageChanged: DocsPageChanged = (url) => {
    const path = new URL(url).pathname;
    if (path === lastPath || !analyticsOn()) return;
    lastPath = path;
    // These override the address PostHog would read from the window.
    posthog.capture('$pageview', { $current_url: url, $pathname: path });
  };
  pageChanged(firstUrl);
  return pageChanged;
}
