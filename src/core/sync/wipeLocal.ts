import { createLogger } from '@/core/logger';
import { unwrap } from '@/core/result';
import {
  clearLayoutDatabases,
  clearPersonalEntries,
  clearStoredLayouts,
  deleteChatHistory,
  finishClear,
  runDataClear,
} from '@/core/storage';
import { ClearRefusedError, clearChatsInAllTabs, restartApp } from '@/core/storage/dataCleared';
import { queueLibraryWrite } from '@/core/store';
import { clearLastSignedInUserId } from './lastSignedInUser';
import { endNotedSession, stopSendingLastChanges } from './session/pendingSignOut';
import { clearAll as clearOutbox } from './outbox';
import {
  isClearPending,
  isOnlyDatabaseLeftToWipe,
  isWipePending,
  leaveDatabaseToWipe,
  noteWipe,
  settleDatabaseWipes,
  settleWipes,
  withdrawWipe,
} from '@/core/storage/pendingWipe';
import { isDatabaseMissing } from '@/shared/utils/missingDatabase';
import type { SyncAdapter, SyncAdapters, SyncKind, SyncableItem } from '@/core/sync/adapters/types';

const log = createLogger('Wipe');

/** The stores that `clearStoredLayouts` empties hold these. */
const STORED_WITH_LAYOUTS = new Set<SyncKind>(['layouts', 'folders']);

/** Keeps the app closed: a wipe has begun, so some of the data can be gone and some can be left. */
export class WipeUnfinishedError extends Error {
  override readonly name = 'WipeUnfinishedError';

  constructor(cause: unknown) {
    super(`The data could not be removed from this device: ${String(cause)}`, { cause });
  }
}

/**
 * Finishes a wipe or a "Clear all data" that an earlier page did not. Runs
 * before the app reads any layout, and the app must not open after it fails:
 * somebody else can sit here by now, and what they make would go with the next
 * try. The page then stops following the clears of other tabs: two tabs that
 * both fail would start each other again without end.
 */
export async function finishPendingWipe(
  adapters: SyncAdapters,
  stopFollowing: () => void
): Promise<void> {
  try {
    if (isClearPending() && (await finishClear())) {
      // The next start would do the same again, without end.
      if (isClearPending()) throw new Error('the note is left');
      // A wipe that is also pending is for the next start.
      restartApp();
      return;
    }
    if (!isWipePending()) return;
    const wasOnlyDatabase = isOnlyDatabaseLeftToWipe();
    if (!(await removeEverything(adapters, isWipePending, isOnlyDatabaseLeftToWipe))) return;
    // A whole wipe that another tab asked for meanwhile is for the next start.
    const isSameLeft = isOnlyDatabaseLeftToWipe() === wasOnlyDatabase;
    if (isWipePending() && isSameLeft) throw new Error('some files are left');
    restartApp();
  } catch (error: unknown) {
    // The tab that cleared starts this one again.
    if (error instanceof ClearRefusedError) return;
    stopFollowing();
    void endNotedSession();
    throw error instanceof WipeUnfinishedError ? error : new WipeUnfinishedError(error);
  }
}

/**
 * Removes everything of the account that was signed in here. Every open tab
 * still shows it, so the caller must start this one again: the others do it
 * themselves.
 *
 * It runs in the library's write queue. A write ahead of it can hold a design
 * save that waits for a clear to end, so the clear must not start before that
 * write is done. A save of the open layout behind it finds out whether the
 * clear failed, and that the layout then still needs the save.
 *
 * Resolves with false, and removes nothing, when `isWanted` says no at its turn.
 * Without a database it resolves with true, and the first start that has one
 * empties it. A wipe that ends early, with its page or because another clear
 * runs, is finished by the next start. So is one that rejects with a
 * `WipeUnfinishedError`: what is open here can have lost its stored copy, so the
 * caller must start this tab again.
 */
export async function runWipe(
  adapters: SyncAdapters,
  isWanted: () => boolean = () => true
): Promise<boolean> {
  const request = noteWipe();
  try {
    const done = await removeEverything(adapters, isWanted);
    if (!done) withdrawWipe(request);
    return done;
  } catch (error: unknown) {
    if (error instanceof WipeUnfinishedError) throw error;
    const overtaken = error instanceof ClearRefusedError;
    if (overtaken && isWanted()) throw error;
    withdrawWipe(request);
    if (overtaken) return false;
    throw error;
  }
}

function removeEverything(
  adapters: SyncAdapters,
  isWanted: () => boolean,
  isRestDone = (): boolean => false
): Promise<boolean> {
  return queueLibraryWrite(() =>
    runDataClear(
      async () => {
        await stopSendingLastChanges();
        if (isDatabaseMissing()) {
          await wipeLocal(adapters);
          leaveDatabaseToWipe();
          // When the storage refuses that note, the next sign-in still has to ask.
          if (isOnlyDatabaseLeftToWipe()) clearLastSignedInUserId();
          return;
        }
        // Before the rest: edits that stay queued would reach the next account.
        await clearOutbox();
        if (isRestDone()) {
          await emptyDatabase(adapters);
          await removeFiles(adapters, settleDatabaseWipes);
          return;
        }
        await wipeLocal(adapters);
        clearLastSignedInUserId();
        await removeFiles(adapters, settleWipes);
      },
      { isWanted }
    )
  );
}

/**
 * Once nothing else can fail: after a wipe that fails, the open design and the
 * saves that waited still need their files. Files that stay are left to the
 * next start, because this page no longer has a layout to go on with. The wipe
 * stays noted for it.
 */
async function removeFiles(adapters: SyncAdapters, settle: () => void): Promise<void> {
  try {
    // Items of several kinds can share a file.
    for (const adapter of Object.values(adapters) as SyncAdapter[]) {
      await adapter.removeUnusedFiles?.();
    }
    settle();
  } catch (error: unknown) {
    log.warn('A wipe left files', { error: String(error) });
  }
}

async function removeItems(adapter: SyncAdapter): Promise<void> {
  if (adapter.wipe) return adapter.wipe();
  for (const item of await listItems(adapter)) {
    await adapter.applyRemoteDelete(item.id);
  }
}

async function listItems(adapter: SyncAdapter): Promise<readonly SyncableItem[]> {
  try {
    return await adapter.list();
  } catch (error: unknown) {
    // Without a database, no item is in reach, and the wipe must still finish.
    if (isDatabaseMissing()) return [];
    throw error;
  }
}

/** Finishes a wipe that ran without the database, and keeps what localStorage holds since. */
async function emptyDatabase(adapters: SyncAdapters): Promise<void> {
  for (const [kind, adapter] of Object.entries(adapters) as [SyncKind, SyncAdapter][]) {
    if (!STORED_WITH_LAYOUTS.has(kind) && kind !== 'settings') await removeItems(adapter);
  }
  await clearLayoutDatabases();
  unwrap(await deleteChatHistory());
}

async function wipeLocal(adapters: SyncAdapters): Promise<void> {
  const { cutoutItems, ...rest } = adapters;
  // One transaction, so a wipe that fails here has removed no item and this tab
  // stays in use.
  await removeItems(cutoutItems);
  try {
    for (const [kind, adapter] of Object.entries(rest) as [SyncKind, SyncAdapter][]) {
      if (!STORED_WITH_LAYOUTS.has(kind)) await removeItems(adapter);
    }
    await clearStoredLayouts();
    unwrap(await deleteChatHistory());
    clearChatsInAllTabs();
    clearPersonalEntries();
  } catch (error: unknown) {
    throw new WipeUnfinishedError(error);
  }
}
