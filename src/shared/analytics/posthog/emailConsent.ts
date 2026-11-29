/**
 * Which account consented to tips and product emails, `''` for none.
 *
 * Kept out of the settings store on purpose: each tab holds its own copy of
 * settings and saves the whole object, so a second open tab would write a
 * withdrawn consent back. Reading storage fresh on every call, and listening
 * for other tabs' writes, keeps one answer for the whole browser.
 */

import { useSyncExternalStore } from 'react';

export const EMAIL_CONSENT_STORAGE_KEY = 'gridfinity-email-consent';

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent): void {
  if (event.key === EMAIL_CONSENT_STORAGE_KEY || event.key === null) notify();
}

export function getEmailConsentUserId(): string {
  try {
    return localStorage.getItem(EMAIL_CONSENT_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

/** Without storage the consent is not recorded, so no email goes out. */
export function setEmailConsentUserId(userId: string): void {
  try {
    if (userId) localStorage.setItem(EMAIL_CONSENT_STORAGE_KEY, userId);
    else localStorage.removeItem(EMAIL_CONSENT_STORAGE_KEY);
  } catch {
    // Fails closed: getEmailConsentUserId keeps answering ''.
  }
  notify();
}

export function subscribeEmailConsent(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('storage', onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}

export function useEmailConsentUserId(): string {
  return useSyncExternalStore(subscribeEmailConsent, getEmailConsentUserId, () => '');
}
