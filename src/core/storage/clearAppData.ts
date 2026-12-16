/**
 * Clear all application data except user settings.
 *
 * This is a destructive action that removes:
 * - All layouts and their IndexedDB data
 * - All snapshots, and the log of every edit
 * - ML data and shared-with-me entries
 * - The Ask AI chat history, and the open chat of this tab
 * - Analytics data
 * - Onboarding flags
 * - Migration flags
 *
 * Preserves:
 * - gridfinity-settings-v1 (user preferences)
 * - A sign-out that the server has not confirmed yet
 */

import { clearAllData as clearIndexedDB } from './backends/indexedDB';
import { clearEmailContact, pruneAnalyticsData } from '@/shared/analytics/posthog';
import { clearLabelSizesCache } from '@/shared/analytics/purposeInference';
import {
  SETTINGS_STORAGE_KEY,
  BASEPLATE_EXPORT_DB_NAME,
  ASK_AI_HISTORY_DB_NAME,
  ASK_AI_SESSION_KEY_PREFIXES,
  LAYOUT_KEY_PREFIX,
  LIBRARY_STORAGE_KEY,
  ACTIVE_ID_STORAGE_KEY,
  PENDING_SIGN_OUT_KEY,
} from './storageKeys';
import { clearSharedWithMe } from './SharedWithMeService';
import { announceDataCleared, markAppDataCleared } from './dataCleared';
import { clearEventLogBestEffort } from '@/core/cqrs/store/eventDb';

/** Delete a whole IndexedDB database, resolving regardless of outcome. */
function deleteDatabase(name: string): Promise<void> {
  return new Promise<void>((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

function removeLocalStorageKeys(matches: (key: string) => boolean): void {
  try {
    // Keys are collected before removal because deleting during iteration skips entries.
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(
      (key): key is string => key !== null && matches(key)
    );
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    /* localStorage may be unavailable */
  }
}

/** Keys that should be preserved during a full data clear. */
const PRESERVED_KEYS = new Set([SETTINGS_STORAGE_KEY, PENDING_SIGN_OUT_KEY]);

/**
 * Clear all app data except settings.
 * Awaits IndexedDB clearing before returning so callers can safely reload.
 */
export async function clearAllAppData(): Promise<void> {
  // Sync operations first so they always complete regardless of IDB timing.
  markAppDataCleared();

  // Before the consent and analytics ID go: after that, nothing on this
  // device knows the PostHog person still holds the email.
  clearEmailContact();
  pruneAnalyticsData();

  clearLabelSizesCache();

  removeLocalStorageKeys((key) => !PRESERVED_KEYS.has(key));

  // A reload keeps sessionStorage, so the open chat of this tab would come back.
  try {
    const chatKeys = Array.from({ length: sessionStorage.length }, (_, i) =>
      sessionStorage.key(i)
    ).filter(
      (key): key is string =>
        key !== null && ASK_AI_SESSION_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))
    );

    for (const key of chatKeys) {
      sessionStorage.removeItem(key);
    }
  } catch {
    /* sessionStorage may be unavailable */
  }

  // Only the last of these can fail, and the app reloads even then.
  await clearEventLogBestEffort();
  // The baseplate export byte cache lives in its own database — drop it whole.
  await deleteDatabase(BASEPLATE_EXPORT_DB_NAME);
  await deleteDatabase(ASK_AI_HISTORY_DB_NAME);
  await clearIndexedDB();
  await finishDataClear();
}

/**
 * The last step of every wipe, after which the caller must leave the page.
 * Another tab logs edits until it hears of the wipe, so the log is cleared
 * after the announcement, also when it was cleared before.
 */
export async function finishDataClear(): Promise<void> {
  announceDataCleared();
  await clearEventLogBestEffort();
}

/**
 * Removes the layouts, their history and everything kept about them. The next
 * start makes a new library. It looks in localStorage when the database holds
 * none, so an old copy there would come back.
 */
export async function clearStoredLayouts(): Promise<void> {
  clearLabelSizesCache();
  clearSharedWithMe();
  removeLocalStorageKeys(
    (key) =>
      key.startsWith(LAYOUT_KEY_PREFIX) ||
      key === LIBRARY_STORAGE_KEY ||
      key === ACTIVE_ID_STORAGE_KEY
  );
  await clearIndexedDB();
}
