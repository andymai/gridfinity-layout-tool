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
 */

import { clearAllData as clearIndexedDB } from './backends/indexedDB';
import { clearEmailContact, pruneAnalyticsData } from '@/shared/analytics/posthog';
import { clearLabelSizesCache } from '@/shared/analytics/purposeInference';
import {
  SETTINGS_STORAGE_KEY,
  BASEPLATE_EXPORT_DB_NAME,
  ASK_AI_HISTORY_DB_NAME,
  ASK_AI_SESSION_KEY_PREFIXES,
} from './storageKeys';
import { markAppDataCleared } from './dataCleared';
import { clearEventLog } from '@/core/cqrs/store/eventDb';
import { createLogger } from '@/core/logger';

const log = createLogger('clearAppData');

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

/** Keys that should be preserved during a full data clear. */
const PRESERVED_KEYS = new Set([SETTINGS_STORAGE_KEY]);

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

  // Keys are collected before removal because deleting during iteration skips entries.
  try {
    const keysToRemove = Array.from({ length: localStorage.length }, (_, i) =>
      localStorage.key(i)
    ).filter((key): key is string => key !== null && !PRESERVED_KEYS.has(key));

    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    /* localStorage may be unavailable */
  }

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

  await clearIndexedDB();
  await clearEventLog().catch((error: unknown) => {
    log.warn('The event log was not cleared', { error: String(error) });
  });
  // The baseplate export byte cache lives in its own database — drop it whole.
  await deleteDatabase(BASEPLATE_EXPORT_DB_NAME);
  await deleteDatabase(ASK_AI_HISTORY_DB_NAME);
}
