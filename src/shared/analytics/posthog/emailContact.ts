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
import { getPosthogInstance } from './init';

export interface SessionSnapshot {
  status: SessionStatus;
  user: SessionUser | null;
}

/**
 * Last contact sent from this browser, `''` once removed. Persisted because
 * every `$set` bills, and the contact rarely changes between page loads.
 */
export const EMAIL_CONTACT_STORAGE_KEY = 'gridfinity-analytics-email-contact';

// Revocation must not depend on storage: a failed write would otherwise make
// a later opt-out look like a no-op and leave the email in PostHog.
let sentInMemory: string | null = null;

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
  const { analyticsEnabled, productEmailsOptInUserId } = useSettingsStore.getState().settings;
  const { user } = session;
  if (!analyticsEnabled || session.status !== 'authenticated' || !user?.email) return null;
  // Consent belongs to the account that gave it, not to the browser.
  if (productEmailsOptInUserId !== user.userId) return null;
  return user.displayName ? { email: user.email, name: user.displayName } : { email: user.email };
}

function removeContact(posthog: PostHog): void {
  posthog.unsetPersonProperties(['email', 'name']);
  posthog.setPersonProperties({ email_opt_in: false });
  writeSent('');
}

export function applyEmailContact(posthog: PostHog, session: SessionSnapshot): void {
  // Until /api/auth/me answers, a signed-in reader looks signed out.
  if (session.status === 'unknown') return;
  // Writes are dropped while capturing is off; caching one as sent would
  // stop it from being sent once capturing resumes.
  if (posthog.has_opted_out_capturing()) return;
  const contact = currentContact(session);
  const key = contact ? JSON.stringify(contact) : '';
  if (key === readSent()) return;
  if (contact) {
    posthog.setPersonProperties({ ...contact, email_opt_in: true });
    writeSent(key);
  } else {
    removeContact(posthog);
  }
}

let resync: (() => void) | null = null;

/**
 * Keeps the person's email in step with the session, the opt-in and the
 * analytics switch. The session store loads here, not at the top: the
 * analytics index re-exports this module, and a static import would pull sync
 * code into every importer.
 */
export async function startEmailContactSync(posthog: PostHog): Promise<() => void> {
  const { useSessionStore } = await import('@/core/sync/session/useSession');
  const apply = () => applyEmailContact(posthog, useSessionStore.getState());
  resync = apply;
  apply();
  const stopSettings = useSettingsStore.subscribe((state, prev) => {
    if (
      state.settings.productEmailsOptInUserId !== prev.settings.productEmailsOptInUserId ||
      state.settings.analyticsEnabled !== prev.settings.analyticsEnabled
    ) {
      apply();
    }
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
  return () => {
    resync = null;
    stopSettings();
    stopSession();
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
  if (posthog && !posthog.has_opted_out_capturing() && readSent() !== '') removeContact(posthog);
}

/** Test hook: forget the in-memory copy, as a fresh page load would. */
export function resetEmailContactMemory(): void {
  sentInMemory = null;
  resync = null;
}
