import { createLogger } from '@/core/logger';
import { clearPersonalEntries, clearStoredLayouts, runDataClear } from '@/core/storage';
import { ClearRefusedError, restartApp } from '@/core/storage/dataCleared';
import { PENDING_WIPE_KEY } from '@/core/storage/storageKeys';
import { queueLibraryWrite } from '@/core/store';
import { clearLastSignedInUserId } from './lastSignedInUser';
import { clearAll as clearOutbox } from './outbox';
import type { SyncAdapter, SyncAdapters, SyncKind } from './adapters/types';

const log = createLogger('Wipe');

/** The stores that `clearStoredLayouts` empties hold these. */
const STORED_WITH_LAYOUTS = new Set<SyncKind>(['layouts', 'folders']);

/**
 * Keeps the wipe that the person chose until it is done. The page can be closed
 * at any moment of it, and the next one is perhaps opened by somebody else.
 */
export function noteWipe(): void {
  try {
    localStorage.setItem(PENDING_WIPE_KEY, '1');
  } catch {
    // Without storage, the wipe ends with this page.
  }
}

export function withdrawWipe(): void {
  try {
    localStorage.removeItem(PENDING_WIPE_KEY);
  } catch {
    /* see noteWipe */
  }
}

function isWipePending(): boolean {
  try {
    return localStorage.getItem(PENDING_WIPE_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Finishes a wipe that an earlier page did not. Runs before the app reads any
 * layout, and the app must not open after it fails: somebody else can sit here
 * by now, and what they make would go with the next try.
 */
export async function finishPendingWipe(adapters: SyncAdapters): Promise<void> {
  if (!isWipePending()) return;
  try {
    await runWipe(adapters);
    if (isWipePending()) throw new Error('some files are left');
    restartApp();
  } catch (error: unknown) {
    // Another tab clears, and then starts this one again.
    if (error instanceof ClearRefusedError) return;
    throw new Error(`The data of the last sign-out could not be removed: ${String(error)}`, {
      cause: error,
    });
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
 */
export function runWipe(adapters: SyncAdapters): Promise<void> {
  return queueLibraryWrite(() =>
    runDataClear(async () => {
      const askedBefore = isWipePending();
      noteWipe();
      try {
        // First: edits that stay queued would reach the next account.
        await clearOutbox();
        await wipeLocal(adapters);
        clearLastSignedInUserId();
      } catch (error: unknown) {
        // Whoever noted it earlier decides whether it is still wanted.
        if (!askedBefore) withdrawWipe();
        throw error;
      }
      await removeFiles(adapters);
    })
  );
}

/**
 * Once nothing else can fail: after a wipe that fails, the open design and the
 * saves that waited still need their files. Files that stay are left to the
 * next start, because this page no longer has a layout to go on with. The wipe
 * stays noted for it.
 */
async function removeFiles(adapters: SyncAdapters): Promise<void> {
  try {
    // Items of several kinds can share a file.
    for (const adapter of Object.values(adapters) as SyncAdapter[]) {
      await adapter.removeUnusedFiles?.();
    }
    withdrawWipe();
  } catch (error: unknown) {
    log.warn('A wipe left files', { error: String(error) });
  }
}

/** Removes a person's items, and what is stored for them alone. */
async function wipeLocal(adapters: SyncAdapters): Promise<void> {
  const kinds = Object.keys(adapters) as SyncKind[];
  for (const kind of kinds) {
    if (STORED_WITH_LAYOUTS.has(kind)) continue;
    const adapter = adapters[kind];
    if (adapter.wipe) {
      await adapter.wipe();
      continue;
    }
    for (const item of await adapter.list()) {
      await adapter.applyRemoteDelete(item.id);
    }
  }
  // Last and all at once: a wipe that fails leaves this tab in use, and edits to
  // an open layout that storage has no entry for are not saved.
  await clearStoredLayouts();
  clearPersonalEntries();
}
