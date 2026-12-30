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
 * - A sign-out that the server has not confirmed yet, and a wipe that is not done
 * - Designs, baseplates and the cutout library, with the account they belong to:
 *   without it, the next person to sign in gets them in their account
 */

import { openDB, type IDBPDatabase } from 'idb';
import { clearAllData as clearIndexedDB } from './backends/indexedDB';
import { clearEmailContact, pruneAnalyticsData } from '@/shared/analytics/posthog';
import { clearLabelSizesCache } from '@/shared/analytics/labelSizesCache';
import {
  SETTINGS_STORAGE_KEY,
  BASEPLATE_EXPORT_DB_NAME,
  MESH_CACHE_DB_NAME,
  ASK_AI_HISTORY_DB_NAME,
  LAYOUT_KEY_PREFIX,
  LIBRARY_STORAGE_KEY,
  ACTIVE_ID_STORAGE_KEY,
  LAST_SIGNED_IN_USER_KEY,
  DELETED_ACCOUNT_KEY,
  PENDING_CLEAR_KEY,
  PENDING_SIGN_OUT_KEY,
  PENDING_WIPE_KEY_PREFIX,
  DATA_CLEAR_KEY,
  LEGACY_LABEL_SIZES_KEY,
  UNMADE_DELETES_KEY,
  MADE_WITHOUT_DATABASE_KEY,
  LABEL_LIST_STORAGE_KEY,
  COMMUNITY_NAME_STORAGE_KEY,
  RECENTLY_VIEWED_STORAGE_KEY,
  COMMUNITY_DIGEST_STORAGE_KEY,
  COMMUNITY_MILESTONES_STORAGE_KEY,
  OWNED_SHARES_STORAGE_KEY,
  DEFAULT_PARAMS_STORAGE_KEY,
  MAGNET_CLEARANCE_STORAGE_KEY,
} from './storageKeys';
import { clearSharedWithMe } from './SharedWithMeService';
import { beginDataClear, clearChatSession, endDataClear, takeTurnToClear } from './dataCleared';
import { clearEventLog } from './backends/eventDb';
import { isClearPending, leaveDatabasesToClear, settleClear } from './pendingWipe';
import { createLogger } from '@/core/logger';
import { flatMap, isErr, ok, storageUnavailable, tryCatchAsync } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { isDatabaseMissing } from '@/shared/utils/missingDatabase';

const log = createLogger('ClearAppData');

/** False while a page still has the database open: the browser deletes it when that page goes. */
function deleteDatabase(name: string): Promise<boolean> {
  if (isDatabaseMissing()) return Promise.resolve(true);
  return new Promise<boolean>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = request.onblocked = ({ type }: Event) => resolve(type === 'success');
    request.onerror = () => reject(request.error ?? new Error(`${name} was not deleted`));
  });
}

/**
 * Waits for all of them, then fails if one did. The end of a clear blocks every
 * removal that has not started by then.
 */
async function allRemoved(removals: readonly Promise<unknown>[]): Promise<void> {
  const results = await Promise.allSettled(removals);
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}

/** They hold the shapes of designs, also of deleted ones. */
async function deleteGeometryCaches(): Promise<void> {
  await allRemoved([BASEPLATE_EXPORT_DB_NAME, MESH_CACHE_DB_NAME].map(deleteDatabase));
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
const PRESERVED_KEYS = new Set([
  SETTINGS_STORAGE_KEY,
  LAST_SIGNED_IN_USER_KEY,
  DELETED_ACCOUNT_KEY,
  PENDING_SIGN_OUT_KEY,
  PENDING_CLEAR_KEY,
  DATA_CLEAR_KEY,
]);

/**
 * Runs `clear` while every other tab stands still, so none of them can put back
 * what it removes, and empties the log of edits. The other tabs then start
 * again. The caller must do that for this one: `restartApp()`.
 *
 * A clear that fails leaves this tab in use, unless `everything` was to go. The
 * log comes first, so a clear that cannot empty it removes nothing and says so.
 *
 * Resolves with false, and removes nothing, when `isWanted` says no at its turn.
 */
export async function runDataClear(
  clear: () => Promise<void>,
  {
    everything = false,
    isWanted = () => true,
  }: { readonly everything?: boolean; readonly isWanted?: () => boolean } = {}
): Promise<boolean> {
  const giveTurnBack = await takeTurnToClear();
  if (!isWanted()) {
    giveTurnBack();
    return false;
  }
  beginDataClear(everything);
  let leave = everything;
  try {
    if (!everything) await clearEventLog();
    await clear();
    leave = true;
  } finally {
    // Another tab can log an edit until it hears of the clear.
    await clearEventLog().catch((error: unknown) => {
      log.warn('The event log was not cleared', { error: String(error) });
    });
    endDataClear(leave);
    giveTurnBack();
  }
  return true;
}

/**
 * Clear all app data except settings.
 * Awaits IndexedDB clearing before returning so callers can safely reload.
 * Without a database, the first start that has one empties it.
 */
export async function clearAllAppData(): Promise<void> {
  await runDataClear(clearEverything, { everything: true });
}

async function clearEverything(): Promise<void> {
  // Sync operations first so they always complete regardless of IDB timing.

  // Before the consent and analytics ID go: after that, nothing on this
  // device knows the PostHog person still holds the email.
  clearEmailContact();
  pruneAnalyticsData();

  clearLabelSizesCache();

  removeLocalStorageKeys(
    (key) => !PRESERVED_KEYS.has(key) && !key.startsWith(PENDING_WIPE_KEY_PREFIX)
  );

  clearChatSession();

  // Not before the keys go: a full storage takes no note.
  if (isDatabaseMissing()) leaveDatabasesToClear();
  else await clearDatabases();
}

/**
 * Finishes a "Clear all data" that ran without the database, and keeps what
 * localStorage holds since. Resolves with false when another tab did it.
 */
export function finishClear(): Promise<boolean> {
  return runDataClear(clearDatabases, { isWanted: isClearPending });
}

/** Together, so that one which fails keeps none of the others. */
async function clearDatabases(): Promise<void> {
  await allRemoved([
    clearIndexedDB(),
    deleteGeometryCaches(),
    deleteChatHistory().then(throwIfFailed),
  ]);
  settleClear();
}

/** A tab that the browser froze can hold back the deletion, so the chats go first. */
export async function deleteChatHistory(): Promise<Result<void, StorageError>> {
  const failed = (cause: unknown) => storageUnavailable('indexedDB', cause);
  const emptied = await tryCatchAsync(() => emptyStores(ASK_AI_HISTORY_DB_NAME), failed);
  const deleted = await tryCatchAsync(() => deleteDatabase(ASK_AI_HISTORY_DB_NAME), failed);
  return flatMap(deleted, (isGone) => (isGone ? ok(undefined) : emptied));
}

/** For a clear, which a thrown error ends. The start page shows the browser's own reason. */
export function throwIfFailed(result: Result<void, StorageError>): void {
  if (isErr(result)) throw result.error.cause;
}

async function emptyStores(name: string): Promise<void> {
  // WebKit can run this callback after the abort, and then gives it no database.
  const db = await openDB(name, undefined, {
    upgrade: (made: IDBPDatabase | undefined, _old, _new, tx) => void (made && tx.abort()),
  });
  try {
    const stores = [...db.objectStoreNames];
    const tx = db.transaction(stores, 'readwrite');
    await Promise.all([...stores.map((store) => tx.objectStore(store).clear()), tx.done]);
  } finally {
    db.close();
  }
}

/** The part of `clearStoredLayouts` that is not in localStorage. */
export async function clearLayoutDatabases(): Promise<void> {
  await deleteGeometryCaches();
  await clearIndexedDB();
  clearLabelSizesCache();
}

/**
 * Removes the layouts, their history and everything kept about them. The next
 * start makes a new library. It looks in localStorage when the database holds
 * none, so an old copy there would come back. Those copies go last: when the
 * database fails, the person keeps what is stored.
 */
export async function clearStoredLayouts(): Promise<void> {
  await clearLayoutDatabases();
  clearSharedWithMe();
  removeLocalStorageKeys(
    (key) =>
      key.startsWith(LAYOUT_KEY_PREFIX) ||
      key === LIBRARY_STORAGE_KEY ||
      key === ACTIVE_ID_STORAGE_KEY ||
      key === UNMADE_DELETES_KEY ||
      key === MADE_WITHOUT_DATABASE_KEY ||
      key === LEGACY_LABEL_SIZES_KEY
  );
}

const PERSONAL_ENTRY_KEYS: ReadonlySet<string> = new Set([
  LABEL_LIST_STORAGE_KEY,
  COMMUNITY_NAME_STORAGE_KEY,
  RECENTLY_VIEWED_STORAGE_KEY,
  COMMUNITY_DIGEST_STORAGE_KEY,
  COMMUNITY_MILESTONES_STORAGE_KEY,
  OWNED_SHARES_STORAGE_KEY,
  DEFAULT_PARAMS_STORAGE_KEY,
  MAGNET_CLEARANCE_STORAGE_KEY,
]);

/** Removes what a person typed, published or looked at, outside of any layout or design. */
export function clearPersonalEntries(): void {
  removeLocalStorageKeys((key) => PERSONAL_ENTRY_KEYS.has(key));
}
