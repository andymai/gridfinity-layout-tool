/**
 * Puts the signed-in reader's email on their PostHog person, which is the
 * address PostHog Workflows sends product emails to. Only while that account
 * opted in and analytics is on: the privacy policy promises no marketing use
 * of the sign-in email without that choice, so any of them ending removes it.
 */

import type { PostHog } from 'posthog-js';
import { useSettingsStore } from '@/core/store/settings';
import type { SessionUser } from '@/core/sync/session/sessionApi';
import type { SessionStatus } from '@/core/sync/session/useSession';
import { getEmailConsentUserId, subscribeEmailConsent } from './emailConsent';
import { loadAnalyticsData } from './identity';
import { getPosthogInstance } from './init';

export interface SessionSnapshot {
  status: SessionStatus;
  user: SessionUser | null;
}

/**
 * Last contact sent from this browser, `''` once removed. Persisted because
 * every `$set` bills, and the contact rarely changes between page loads. The
 * key names the person it went to, so a new analytics ID sends it again.
 */
export const EMAIL_CONTACT_STORAGE_KEY = 'gridfinity-analytics-email-contact';

/**
 * Part of the cached value, so a new version sends every cached contact again.
 * Raise it when PostHog lost or garbled what earlier builds sent: the cache
 * otherwise never resends an unchanged contact.
 */
const CONTACT_FORMAT_VERSION = 2;

let sentInMemory: string | null = null;

/**
 * Whether this page has seen the contact present. Withdrawal removes it on
 * that alone: a cache that failed to persist must not turn an opt-out into a
 * no-op.
 */
let contactSeen = false;

function readSent(): string {
  if (sentInMemory !== null) return sentInMemory;
  try {
    return localStorage.getItem(EMAIL_CONTACT_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeSent(value: string): void {
  sentInMemory = value;
  try {
    localStorage.setItem(EMAIL_CONTACT_STORAGE_KEY, value);
  } catch {
    // The in-memory copy still covers this page.
  }
}

function currentContact(session: SessionSnapshot): { email: string; name?: string } | null {
  const { user } = session;
  if (!useSettingsStore.getState().settings.analyticsEnabled) return null;
  if (session.status !== 'authenticated' || !user?.email) return null;
  // Consent belongs to the account that gave it, not to the browser.
  if (getEmailConsentUserId() !== user.userId) return null;
  return user.displayName ? { email: user.email, name: user.displayName } : { email: user.email };
}

function removeContact(posthog: PostHog): void {
  posthog.unsetPersonProperties(['email', 'name']);
  posthog.setPersonProperties({ email_opt_in: false });
  writeSent('');
  contactSeen = false;
}

export function applyEmailContact(posthog: PostHog, session: SessionSnapshot): void {
  // Until /api/auth/me answers, a signed-in reader looks signed out.
  if (session.status === 'unknown') return;
  // Writes are dropped while capturing is off; caching one as sent would
  // stop it from being sent once capturing resumes.
  if (posthog.has_opted_out_capturing()) return;
  const contact = currentContact(session);
  if (!contact) {
    if (contactSeen || readSent() !== '') removeContact(posthog);
    return;
  }
  // Turning analytics off deletes the stable ID, but the SDK keeps using the
  // old one until the next load identifies a new person. Writing now would
  // leave the email on a person that a later opt-out can't reach.
  const distinctId = posthog.get_distinct_id();
  if (distinctId !== loadAnalyticsData().userId) return;
  contactSeen = true;
  const key = JSON.stringify({ v: CONTACT_FORMAT_VERSION, distinctId, ...contact });
  if (key === readSent()) return;
  posthog.setPersonProperties({ ...contact, email_opt_in: true });
  if (!contact.name) posthog.unsetPersonProperties(['name']);
  writeSent(key);
}

let resync: (() => void) | null = null;

/**
 * Keeps the person's email in step with the session, the consent and the
 * analytics switch. The session store loads here, not at the top: the
 * analytics index re-exports this module, and a static import would pull sync
 * code into every importer.
 */
export async function startEmailContactSync(posthog: PostHog): Promise<() => void> {
  const { useSessionStore } = await import('@/core/sync/session/useSession');
  const apply = () => applyEmailContact(posthog, useSessionStore.getState());
  resync = apply;
  apply();
  const stopConsent = subscribeEmailConsent(apply);
  const stopSettings = useSettingsStore.subscribe((state, prev) => {
    if (state.settings.analyticsEnabled !== prev.settings.analyticsEnabled) apply();
  });
  const stopSession = useSessionStore.subscribe((state, prev) => {
    if (
      state.status !== prev.status ||
      state.user?.userId !== prev.user?.userId ||
      state.user?.email !== prev.user?.email ||
      state.user?.displayName !== prev.user?.displayName
    ) {
      apply();
    }
  });
  const onSentElsewhere = (event: StorageEvent) => {
    if (event.key === EMAIL_CONTACT_STORAGE_KEY || event.key === null) sentInMemory = null;
  };
  window.addEventListener('storage', onSentElsewhere);
  return () => {
    resync = null;
    stopConsent();
    stopSettings();
    stopSession();
    window.removeEventListener('storage', onSentElsewhere);
  };
}

/** Re-sends the contact once capturing resumes after an opt-out. */
export function resyncEmailContact(): void {
  resync?.();
}

/**
 * Removes the email before analytics stops: once capturing is off, nothing
 * can reach the person to remove it later.
 */
export function clearEmailContact(): void {
  const posthog = getPosthogInstance();
  if (!posthog || posthog.has_opted_out_capturing()) return;
  if (contactSeen || readSent() !== '') removeContact(posthog);
}

/** Test hook: forget this page's state, as a fresh page load would. */
export function resetEmailContactMemory(): void {
  sentInMemory = null;
  contactSeen = false;
  resync = null;
}
