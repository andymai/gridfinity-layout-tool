/**
 * Puts the signed-in reader's email on their PostHog person, which is the
 * address PostHog Workflows sends product emails to. Only while they are
 * signed in and opted in: the privacy policy promises no marketing use of the
 * sign-in email without that choice, so either one ending removes it.
 */

import type { PostHog } from 'posthog-js';
import { useSettingsStore } from '@/core/store/settings';
import type { SessionUser } from '@/core/sync/session/sessionApi';
import { getPosthogInstance } from './init';

/**
 * Last contact sent from this browser, `''` once removed. Persisted because
 * every `$set` bills, and the contact rarely changes between page loads.
 */
export const EMAIL_CONTACT_STORAGE_KEY = 'gridfinity-analytics-email-contact';

function readSent(): string {
  try {
    return localStorage.getItem(EMAIL_CONTACT_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeSent(value: string): void {
  try {
    localStorage.setItem(EMAIL_CONTACT_STORAGE_KEY, value);
  } catch {
    // Without storage the contact is re-sent on the next load; nothing breaks.
  }
}

function currentContact(user: SessionUser | null): { email: string; name?: string } | null {
  const { productEmailsOptIn } = useSettingsStore.getState().settings;
  if (!productEmailsOptIn || !user?.email) return null;
  return user.displayName ? { email: user.email, name: user.displayName } : { email: user.email };
}

function removeContact(posthog: PostHog): void {
  posthog.unsetPersonProperties(['email', 'name']);
  posthog.setPersonProperties({ email_opt_in: false });
  writeSent('');
}

export function applyEmailContact(posthog: PostHog, user: SessionUser | null): void {
  const contact = currentContact(user);
  const key = contact ? JSON.stringify(contact) : '';
  const sent = readSent();
  if (key === sent) return;
  if (contact) {
    posthog.setPersonProperties({ ...contact, email_opt_in: true });
    writeSent(key);
  } else {
    removeContact(posthog);
  }
}

/**
 * Keeps the person's email in step with the session and the opt-in. The
 * session store loads here, not at the top: the analytics index re-exports
 * this module, and a static import would pull sync code into every importer.
 */
export async function startEmailContactSync(posthog: PostHog): Promise<() => void> {
  const { useSessionStore } = await import('@/core/sync/session/useSession');
  applyEmailContact(posthog, useSessionStore.getState().user);
  const stopSettings = useSettingsStore.subscribe((state, prev) => {
    if (state.settings.productEmailsOptIn !== prev.settings.productEmailsOptIn) {
      applyEmailContact(posthog, useSessionStore.getState().user);
    }
  });
  const stopSession = useSessionStore.subscribe((state, prev) => {
    if (
      state.user?.email !== prev.user?.email ||
      state.user?.displayName !== prev.user?.displayName
    ) {
      applyEmailContact(posthog, state.user);
    }
  });
  return () => {
    stopSettings();
    stopSession();
  };
}

/**
 * Removes the email before analytics stops: once capturing is off, nothing
 * can reach the person to remove it later.
 */
export function clearEmailContact(): void {
  const posthog = getPosthogInstance();
  if (posthog && readSent() !== '') removeContact(posthog);
}
