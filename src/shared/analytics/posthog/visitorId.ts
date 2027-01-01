/**
 * One random ID per browser, the same in PostHog's own storage and in ours. The app and the docs both start PostHog through here.
 *
 * No `identify`: it gives the visitor a person profile, and PostHog bills every
 * event of a person with a profile at the higher, identified rate. Browsers that
 * have a profile from before keep it. A new one gets it when a person property
 * is set, which only the product emails do (see emailContact.ts).
 */

import type { BeforeSendFn, CaptureResult, PostHog, PostHogConfig } from 'posthog-js';
import { readVisitorId, saveAppVisitorId } from './identity';

type ConfigWithOneBeforeSend = Partial<Omit<PostHogConfig, 'before_send'>> & {
  before_send?: BeforeSendFn;
};

let lastVisitorId = '';

function restoreLostVisitorId(posthog: PostHog, event: CaptureResult): CaptureResult {
  const currentId = posthog.get_distinct_id();
  if (currentId) lastVisitorId = currentId;
  else if (lastVisitorId) posthog.register({ distinct_id: lastVisitorId });
  const properties = { ...event.properties };
  if (!lastVisitorId || properties.distinct_id) return event;
  return { ...event, properties: { ...properties, distinct_id: lastVisitorId } };
}

export function initWithVisitorId(
  posthog: PostHog,
  key: string,
  config: ConfigWithOneBeforeSend,
  save: (visitorId: string) => void = saveAppVisitorId
): void {
  const start = { hasStoredId: true };
  const { before_send: beforeSend } = config;
  posthog.init(key, {
    ...config,
    before_send: (event) => {
      const restored = restoreLostVisitorId(posthog, event);
      return beforeSend ? beforeSend(restored) : restored;
    },
    // PostHog calls this only when its own storage holds no ID.
    get_device_id: (generated) => {
      start.hasStoredId = false;
      return readVisitorId() || generated;
    },
  });
  // The stored opt-out must stay, and `reset` would end it.
  if (posthog.has_opted_out_capturing()) return;
  // "Clear all data" and an opt-out delete our copy of the ID, but PostHog
  // writes its storage again when the page closes. Our copy wins: the reset
  // takes it from `get_device_id`, or a new ID when there is none.
  if (start.hasStoredId && posthog.get_distinct_id() !== readVisitorId()) posthog.reset(true);
  lastVisitorId = posthog.get_distinct_id();
  save(lastVisitorId);
}

/** Capturing again after an opt-out, which deleted the ID: nothing links the new one to it. */
export function optInWithNewVisitorId(
  posthog: PostHog,
  options?: Parameters<PostHog['opt_in_capturing']>[0]
): void {
  posthog.reset(true);
  lastVisitorId = posthog.get_distinct_id();
  saveAppVisitorId(lastVisitorId);
  posthog.opt_in_capturing(options);
}
