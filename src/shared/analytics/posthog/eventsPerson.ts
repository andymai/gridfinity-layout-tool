/**
 * Person-level analytics: engagement tier, $set/$set_once properties,
 * and the feature-adoption flag store.
 *
 * `updatePersonProperties` is called after significant actions to keep
 * the user's PostHog profile current, if they have one (see visitorId.ts). `markFeatureUsed` records that
 * a user has touched a feature once — used for adoption funnels.
 *
 * Kept in its own module so the lower-level event trackers
 * (`eventsCore`) can call it without dragging the full events
 * catalog into a circular import.
 */

import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import type { PersonProperties } from './identity';
import {
  loadAnalyticsData,
  saveAnalyticsData,
  getFirstSeenDate,
  waitingProperties,
} from './identity';
import { getPosthogInstance, isAnalyticsActive } from './init';
import { computeLayoutMetrics } from './metrics';
import { getDeviceType } from './trackEvent';

/** The part of posthog-js's `CaptureResult` that carries person properties. */
interface OutgoingEvent {
  readonly event: string;
  readonly properties: PersonProperties;
  $set?: PersonProperties;
  $set_once?: PersonProperties;
}

/**
 * Coarse person tier for cohorting.
 *
 * Both inputs are real counts. The second used to be `totalBins`, which the
 * caller synthesised as `currentBins + layoutCount * 10` — a commented guess,
 * so `power` was partly assigned by a multiplier rather than by anything the
 * user did. Bin counts also stop separating outcomes past five (see the
 * milestone ladder in eventsCore), which made the 20/100 cutoffs doubly empty.
 *
 * Thresholds mirror that ladder deliberately — 1 design is `first_design`, 8 is
 * `designs_8` — so the tier and the milestones cannot tell different stories
 * about the same person.
 */
export function computeEngagementTier(
  layoutCount: number,
  designsCreated: number
): 'new' | 'active' | 'power' {
  if (layoutCount >= 5 || designsCreated >= 8) return 'power';
  if (layoutCount >= 2 || designsCreated >= 1) return 'active';
  return 'new';
}

/** Adds first-touch properties to the ones that the next event carries. */
export function queueOnceProperties(props: PersonProperties): void {
  waitingProperties.once = { ...props, ...waitingProperties.once };
}

/** PostHog takes these in apart from product events, and may not read person properties off them. */
const EVENTS_WITHOUT_PROFILE = new Set([
  '$exception',
  '$feature_flag_called',
  '$snapshot',
  '$$heatmap',
]);

/**
 * Puts the waiting person properties on an event that is about to go out. A
 * `$set` event of its own bills like any other, and the next event carries the
 * same properties for free. They count as sent only here, so a tab that closes
 * first sends them with the next page view.
 */
export function attachPersonProperties(event: OutgoingEvent): void {
  if (!waitingProperties.set && !waitingProperties.once) return;
  // False for a visitor without a profile: PostHog keeps no person then.
  if (event.properties.$process_person_profile !== true) return;
  if (EVENTS_WITHOUT_PROFILE.has(event.event)) return;

  // Another tab can have sent newer values since this one collected its own.
  updatePersonProperties();
  const { set, once } = waitingProperties;
  const data = loadAnalyticsData();
  if (set) {
    event.$set = { ...set.props, ...event.$set };
    data.lastSetPayload = set.serialized;
  }
  if (once) {
    event.$set_once = { ...once, ...event.$set_once };
    if ('first_seen' in once) data.onceTraitsSent = true;
  }
  waitingProperties.set = null;
  waitingProperties.once = null;
  saveAnalyticsData(data);
}

/**
 * Refresh the person properties that the next event carries.
 * Call this after significant actions to keep user profile up-to-date.
 *
 * Nothing waits when no value differs from what this browser sent last.
 */
export function updatePersonProperties(): void {
  // Off, nothing may wait: an opt-in would give it to the next person.
  if (!isAnalyticsActive()) return;

  try {
    // Get library data for usage metrics
    const libraryEntries = useLibraryStore.getState().library.entries;
    const layoutCount = libraryEntries.length;

    // Get current layout for feature detection
    const layout = useLayoutStore.getState().layout;
    const metrics = computeLayoutMetrics(layout);

    const data = loadAnalyticsData();
    const flags = data.featureFlags;

    // Coerce flag-derived booleans so the payload is consistently
    // boolean. `flags[key]` is typed as boolean but can be `undefined`
    // at runtime for fresh users (no key in the persisted record), so
    // `metrics.x || flags[k]` would leak `undefined` into PostHog's
    // schema. The `?? false` collapses the missing-key case.
    const flag = (key: string): boolean => flags[key] ?? false;

    // Properties that can change ($set).
    //
    // Deliberately no `last_active` timestamp: it would differ on every call
    // and defeat the dedupe below, and PostHog already derives last-seen from
    // the event stream.
    const setProps = {
      // Usage metrics
      layout_count: layoutCount,

      // Feature adoption (has ever used)
      uses_multi_layer: metrics.feature_multi_layer || flag('multi_layer'),
      uses_half_bins: metrics.feature_half_bins || flag('half_bins'),
      uses_custom_categories: metrics.feature_custom_categories || flag('custom_categories'),
      uses_labels: metrics.feature_labels || flag('labels'),
      uses_3d_preview: flag('3d_preview'),
      uses_cloud_share: flag('cloud_share'),
      uses_fill_operations: flag('fill'),
      uses_paint_mode: flag('paint_mode'),
      uses_installed_app: flag('pwa_standalone'),

      engagement_tier: computeEngagementTier(layoutCount, data.designsCreated),

      // Distinct designs made. The designer milestone ladder keys on this, so
      // it has to be segmentable here too — a milestone that fires into an
      // event stream nobody can cohort on answers nothing.
      designs_created: data.designsCreated,

      // Device preference
      primary_device: getDeviceType(),
    };

    // The last payload lives in the persisted analytics record: held in module
    // memory it resets on every page load, and each load would send it again.
    const serialized = JSON.stringify(setProps);
    const waited = waitingProperties.set !== null;
    waitingProperties.set =
      serialized === data.lastSetPayload ? null : { serialized, props: setProps };
    if (waited || waitingProperties.set) {
      // Flag requests send this browser's own copy, which outranks the stored person.
      getPosthogInstance()?.setPersonPropertiesForFlags(setProps, false);
    }

    // `document.referrer` can change between navigations, so these go out as
    // $set_once, one time per browser.
    if (!data.onceTraitsSent) {
      queueOnceProperties({
        first_seen: getFirstSeenDate(),
        initial_referrer: document.referrer || 'direct',
        initial_device: getDeviceType(),
      });
    }

    // Track feature adoption in consolidated storage for persistence
    const adoptionChecks: Array<[boolean, string]> = [
      [metrics.feature_multi_layer, 'multi_layer'],
      [metrics.feature_half_bins, 'half_bins'],
      [metrics.feature_custom_categories, 'custom_categories'],
      [metrics.feature_labels, 'labels'],
    ];

    let flagsChanged = false;
    for (const [isActive, key] of adoptionChecks) {
      if (isActive && !flags[key]) {
        flags[key] = true;
        flagsChanged = true;
      }
    }
    if (flagsChanged) {
      saveAnalyticsData(data);
    }
  } catch {
    // Never break the app for analytics
  }
}

/**
 * Mark a feature as used (for adoption tracking).
 */
export function markFeatureUsed(
  feature:
    | 'multi_layer'
    | 'half_bins'
    | 'custom_categories'
    | 'labels'
    | '3d_preview'
    | 'cloud_share'
    | 'fill'
    | 'paint_mode'
    | 'pwa_installed'
    | 'pwa_standalone'
): void {
  try {
    const data = loadAnalyticsData();
    if (data.featureFlags[feature]) return; // Already tracked
    data.featureFlags[feature] = true;
    saveAnalyticsData(data);
  } catch {
    // best-effort
  }
  updatePersonProperties();
}
