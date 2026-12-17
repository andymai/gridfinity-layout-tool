import { createLogger } from '@/core/logger';
import { clearPersonalEntries, clearStoredLayouts, runDataClear } from '@/core/storage';
import { ClearRefusedError, isPageLeaving, restartApp } from '@/core/storage/dataCleared';
import { queueLibraryWrite } from '@/core/store';
import { clearLastSignedInUserId } from './lastSignedInUser';
import { endNotedSession } from './session/pendingSignOut';
import { clearAll as clearOutbox } from './outbox';
import { isWipePending, noteWipe, withdrawWipe } from '@/core/storage/pendingWipe';
import type { SyncAdapter, SyncAdapters, SyncKind } from './adapters/types';

const log = createLogger('Wipe');

const RETRY_MS = 50;

/** The stores that `clearStoredLayouts` empties hold these. */
const STORED_WITH_LAYOUTS = new Set<SyncKind>(['layouts', 'folders']);

/**
 * Emptied after the others: a wipe that fails before these leaves this tab in
 * use, and an editor does not save to a design that storage no longer holds.
 */
const OPEN_IN_EDITORS: readonly SyncKind[] = ['baseplates', 'designs', 'designVersions'];

/** Keeps the app closed: a wipe has begun, so some of the data can be gone and some can be left. */
export class WipeUnfinishedError extends Error {
  override readonly name = 'WipeUnfinishedError';

  constructor(cause: unknown) {
    super(`The data of the last sign-out could not be removed: ${String(cause)}`, { cause });
  }
}

/**
 * Finishes a wipe that an earlier page did not. Runs before the app reads any
 * layout, and the app must not open after it fails: somebody else can sit here
 * by now, and what they make would go with the next try. The page then stops
 * following the clears of other tabs: two tabs that both fail would start each
 * other again without end.
 */
export async function finishPendingWipe(
  adapters: SyncAdapters,
  stopFollowing: () => void
): Promise<void> {
  while (isWipePending()) {
    try {
      await runWipe(adapters);
      if (isWipePending()) throw new Error('some files are left');
      restartApp();
      return;
    } catch (error: unknown) {
      if (!(error instanceof ClearRefusedError)) {
        stopFollowing();
        void endNotedSession();
        throw error instanceof WipeUnfinishedError ? error : new WipeUnfinishedError(error);
      }
      // Another tab clears, and then starts this one again.
      if (isPageLeaving()) return;
      // It has its turn but no signal yet, or it gives the turn back unused.
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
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
 * A wipe that ends early, with its page or because another clear runs, is
 * finished by the next start. So is one that rejects with a
 * `WipeUnfinishedError`: what is open here can have lost its stored copy, so the
 * caller must start this tab again.
 */
export async function runWipe(
  adapters: SyncAdapters,
  isWanted: () => boolean = () => true
): Promise<boolean> {
  const askedBefore = isWipePending();
  noteWipe();
  // Whoever noted it earlier decides whether it is still wanted.
  const forget = askedBefore ? () => undefined : withdrawWipe;
  try {
    const done = await queueLibraryWrite(() =>
      runDataClear(
        async () => {
          // First: edits that stay queued would reach the next account.
          await clearOutbox();
          await wipeLocal(adapters);
          clearLastSignedInUserId();
          await removeFiles(adapters);
        },
        { isWanted }
      )
    );
    if (!done) forget();
    return done;
  } catch (error: unknown) {
    if (error instanceof WipeUnfinishedError) throw error;
    const overtaken = error instanceof ClearRefusedError;
    if (overtaken && isWanted()) throw error;
    forget();
    if (overtaken) return false;
    throw error;
  }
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

async function removeItems(adapter: SyncAdapter): Promise<void> {
  if (adapter.wipe) return adapter.wipe();
  for (const item of await adapter.list()) {
    await adapter.applyRemoteDelete(item.id);
  }
}

/** Removes a person's items, and what is stored for them alone. */
async function wipeLocal(adapters: SyncAdapters): Promise<void> {
  const others = (Object.keys(adapters) as SyncKind[]).filter(
    (kind) => !STORED_WITH_LAYOUTS.has(kind) && !OPEN_IN_EDITORS.includes(kind)
  );
  const [firstOpen, ...restOpen] = OPEN_IN_EDITORS;
  for (const kind of [...others, firstOpen]) await removeItems(adapters[kind]);
  try {
    for (const kind of restOpen) await removeItems(adapters[kind]);
    await clearStoredLayouts();
    clearPersonalEntries();
  } catch (error: unknown) {
    throw new WipeUnfinishedError(error);
  }
}
