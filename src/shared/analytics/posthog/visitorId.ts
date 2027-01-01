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

let lastIds: { distinct_id: string; $device_id: unknown } | null = null;

function rememberIds(posthog: PostHog): void {
  lastIds = {
    distinct_id: posthog.get_distinct_id(),
    $device_id: posthog.persistence?.get_property('$device_id'),
  };
}

function restoreLostIds(posthog: PostHog, event: CaptureResult): CaptureResult {
  if (posthog.get_distinct_id()) rememberIds(posthog);
  else if (lastIds) posthog.register(lastIds);
  const properties = { ...event.properties };
  if (!lastIds || properties.distinct_id) return event;
  return { ...event, properties: { ...properties, ...lastIds } };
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
      const restored = restoreLostIds(posthog, event);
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
  rememberIds(posthog);
  save(posthog.get_distinct_id());
}

/** Capturing again after an opt-out, which deleted the ID: nothing links the new one to it. */
export function optInWithNewVisitorId(
  posthog: PostHog,
  options?: Parameters<PostHog['opt_in_capturing']>[0]
): void {
  posthog.reset(true);
  rememberIds(posthog);
  saveAppVisitorId(posthog.get_distinct_id());
  posthog.opt_in_capturing(options);
}
