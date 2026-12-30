/**
 * One random ID per browser, the same in PostHog's own storage and in the
 * analytics record. The app and the docs both start PostHog through here.
 *
 * No `identify`: it gives the visitor a person profile, and PostHog bills every
 * event of a person with a profile at the higher, identified rate. Browsers that
 * have a profile from before keep it. A new one gets it when a person property
 * is set, which only the product emails do (see emailContact.ts).
 */

import type { PostHog, PostHogConfig } from 'posthog-js';
import { loadAnalyticsData, saveAnalyticsData } from './identity';

function keepVisitorId(posthog: PostHog): void {
  const data = loadAnalyticsData();
  const userId = posthog.get_distinct_id();
  if (data.userId !== userId) saveAnalyticsData({ ...data, userId });
}

export function initWithVisitorId(
  posthog: PostHog,
  key: string,
  config: Partial<PostHogConfig>
): void {
  const start = { hasStoredId: true };
  posthog.init(key, {
    ...config,
    // PostHog calls this only when its own storage holds no ID.
    get_device_id: (generated) => {
      start.hasStoredId = false;
      return loadAnalyticsData().userId || generated;
    },
  });
  // The stored opt-out must stay, and `reset` would end it.
  if (posthog.has_opted_out_capturing()) return;
  // "Clear all data" and an opt-out delete the record, but PostHog writes its
  // storage again when the page closes. That ID is not this visitor's any more.
  const isDeletedId = start.hasStoredId && posthog.get_distinct_id() !== loadAnalyticsData().userId;
  if (isDeletedId) posthog.reset(true);
  keepVisitorId(posthog);
}

/** Capturing again after an opt-out, which deleted the ID: nothing links the new one to it. */
export function optInWithNewVisitorId(
  posthog: PostHog,
  options?: Parameters<PostHog['opt_in_capturing']>[0]
): void {
  posthog.reset(true);
  keepVisitorId(posthog);
  posthog.opt_in_capturing(options);
}
