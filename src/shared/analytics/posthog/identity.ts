/**
 * Analytics identity management — user ID, first-seen, storage.
 * Provides stable anonymous user identity for PostHog analytics.
 */

import { generateUUID } from '@/shared/utils';

// CONSOLIDATED ANALYTICS STORAGE

export const ANALYTICS_STORAGE_KEY = 'gridfinity-analytics-v1';

export interface AnalyticsData {
  userId: string;
  firstSeen: string;
  featureFlags: Record<string, boolean>;
  milestones: Record<string, string>;
  /** Distinct bin designs created in this browser. Never decremented — deleting
   *  a design does not undo having made it. */
  designsCreated: number;
  /** Serialized last `$set` payload sent to PostHog. Persisted because the
   *  dedupe must survive reloads (see eventsPerson.ts). */
  lastSetPayload: string;
  /** Whether the `$set_once` traits have ever been sent from this browser. */
  onceTraitsSent: boolean;
  /** UTC day (YYYY-MM-DD) of the last `pwa_install_available` event. */
  pwaInstallAvailableDay: string;
  /** UTC day (YYYY-MM-DD) that `cspViolations` belongs to. */
  cspViolationsDay: string;
  /** Keys of the `csp_violation` events sent on `cspViolationsDay`. */
  cspViolations: string[];
  /** Default-landing experiment arm, empty when not enrolled. Nothing writes
   *  it now; `applyDefaultLanding` keeps `test` browsers in the designer. */
  landingVariant: '' | 'control' | 'test';
  turnedOnByUser: boolean;
}

export type PersonProperties = Record<string, unknown>;

/** Person properties that no event has carried yet (see eventsPerson.ts). */
export const waitingProperties: {
  set: { readonly serialized: string; readonly props: PersonProperties } | null;
  once: PersonProperties | null;
} = { set: null, once: null };

let analyticsCache: AnalyticsData | null = null;
let watchingOtherWindows = false;

/**
 * A second tab, or the installed app beside a tab, can write this record. Drop
 * the cache on such a write, or the next save here puts the stale copy back.
 */
export function syncAnalyticsDataAcrossWindows(): void {
  if (watchingOtherWindows) return;
  watchingOtherWindows = true;
  window.addEventListener('storage', (event) => {
    if (event.key === ANALYTICS_STORAGE_KEY || event.key === null) analyticsCache = null;
  });
}

export function createEmptyAnalyticsData(): AnalyticsData {
  return {
    userId: '',
    firstSeen: '',
    featureFlags: {},
    milestones: {},
    designsCreated: 0,
    lastSetPayload: '',
    onceTraitsSent: false,
    pwaInstallAvailableDay: '',
    cspViolationsDay: '',
    cspViolations: [],
    landingVariant: '',
    turnedOnByUser: false,
  };
}

export function loadAnalyticsData(): AnalyticsData {
  if (analyticsCache) return analyticsCache;
  try {
    const raw = localStorage.getItem(ANALYTICS_STORAGE_KEY);
    if (raw) {
      // Stored data may predate newer fields (e.g. milestones) — backfill
      // them so consumers can index into them without shape checks
      const parsed = JSON.parse(raw) as Partial<AnalyticsData>;
      analyticsCache = { ...createEmptyAnalyticsData(), ...parsed };
      return analyticsCache;
    }
  } catch {
    /* ignore */
  }
  analyticsCache = createEmptyAnalyticsData();
  return analyticsCache;
}

export function saveAnalyticsData(data: AnalyticsData): void {
  analyticsCache = data;
  try {
    localStorage.setItem(ANALYTICS_STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* storage may be full */
  }
}

/**
 * Remove all analytics data from localStorage and clear the in-memory cache.
 * Use when analytics is disabled or data should be pruned.
 */
export function pruneAnalyticsData(): void {
  analyticsCache = null;
  // Or an opt-in on the same page gives them to the next person.
  waitingProperties.set = null;
  waitingProperties.once = null;
  try {
    localStorage.removeItem(ANALYTICS_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

// STABLE USER IDENTITY

/**
 * Get or create a stable user ID for anonymous users.
 * This persists across sessions within the same browser.
 * Falls back to a session-only UUID if localStorage is unavailable.
 */
export function getStableUserId(): string {
  try {
    const data = loadAnalyticsData();
    if (!data.userId) {
      data.userId = generateUUID();
      if (!data.firstSeen) {
        data.firstSeen = new Date().toISOString();
      }
      saveAnalyticsData(data);
    }
    return data.userId;
  } catch {
    // localStorage unavailable (private browsing, storage full, etc.)
    // Fall back to a session-only ID
    return generateUUID();
  }
}

/**
 * Get the date this user was first seen.
 * Persists a generated timestamp if missing, to keep it stable across sessions.
 */
export function getFirstSeenDate(): string {
  try {
    const data = loadAnalyticsData();
    if (!data.firstSeen) {
      data.firstSeen = new Date().toISOString();
      saveAnalyticsData(data);
    }
    return data.firstSeen;
  } catch {
    return new Date().toISOString();
  }
}

/**
 * Check if this is the user's first session (within 30 minutes of first_seen).
 */
export function isFirstSession(): boolean {
  try {
    const data = loadAnalyticsData();
    if (!data.firstSeen) return true;

    const firstSeenTime = new Date(data.firstSeen).getTime();
    const thirtyMinutes = 30 * 60 * 1000;

    return Date.now() - firstSeenTime < thirtyMinutes;
  } catch {
    return true;
  }
}
