import { ClearRefusedError, isPageLeaving } from '@/core/storage/dataCleared';
import { endSession, isSameSession, noteSignOut, withdrawSignOut } from './session/pendingSignOut';
import { useSessionStore } from './session/useSession';
import { flushNow, getPendingEntries, start as startEngine, stop as stopEngine } from './engine';
import { clearAll as clearOutbox } from './outbox';
import { holdPulls, resetPullState } from './poller';
import { cancelClaims, clearLastSignedInUserId } from './claim';
import { countLocalItems } from './localItems';
import { runWipe, wipeLocal } from './wipeLocal';
import type { SyncAdapters } from './adapters/types';

const SERVER_TIMEOUT_MS = 5_000;

export type KeepLocalChoice = 'keep' | 'wipe';
export type KeepLocalPromptResult = KeepLocalChoice | 'cancel';
export type KeepLocalPrompt = (input: { localCount: number }) => Promise<KeepLocalPromptResult>;

interface SignOutContext {
  adapters: SyncAdapters;
  /** UI hook: ConfirmDialog asking whether to keep local data on this device. */
  promptKeepLocal: KeepLocalPrompt;
  /** Called after server logout completes; the session store flips to anonymous. */
  onAnonymous: () => void;
}

export type SignOutResult =
  | { status: 'kept' }
  | { status: 'wiped' }
  | { status: 'cancelled' }
  /** Another tab clears the data, and then starts this one again. */
  | { status: 'interrupted' };

/**
 * Explicit sign-out triggered from the user menu. Distinct from the
 * forced-401 path (which is silent and never wipes — see useSession's
 * forced-sign-out handler).
 *
 * Order: prompt first (dialog renders immediately so the user gets
 * feedback within a frame), then flush only on the keep path. The
 * wipe path is going to clearOutbox() anyway, so flushing before
 * the prompt would be wasted work and a 5s dead zone for the user.
 */
export async function runSignOut(ctx: SignOutContext): Promise<SignOutResult> {
  const localCount = await countLocalItems(ctx.adapters);
  const choice = await ctx.promptKeepLocal({ localCount });
  if (!isChoice(choice)) return { status: 'cancelled' };
  // The periodic poll runs until the session flips to anonymous, and a pull
  // landing between wipeLocal's list() snapshot and its delete loop would
  // leave the prior user's data behind, so the wipe holds pulls throughout.
  const pulls = choice === 'wipe' ? holdPulls() : null;
  const { user } = useSessionStore.getState();
  // A clear in another tab can start this page again at any wait below. After
  // "keep", that start must not find the session in use. After "wipe", it must:
  // the other clear can leave designs here, so the person has to wipe again.
  if (choice === 'keep') noteSignOut(user);
  try {
    await cancelClaims(pulls ? () => pulls.ended : undefined);
    if (isPageLeaving()) return { status: 'interrupted' };

    if (choice === 'wipe') {
      // Stop the engine FIRST, so no push or flush runs during the wipe, and
      // let a conflict write it had under way land before it.
      await stopEngine();
      await runWipe(async () => {
        noteSignOut(user);
        // Clear outbox before wipeLocal: if clearOutbox throws (IDB failure),
        // wipeLocal hasn't run yet so the engine has nothing to drain. Same
        // safety order as claim.ts's discard path.
        await clearOutbox();
        await wipeLocal(ctx.adapters);
        clearLastSignedInUserId();
      });
    } else {
      // Keep path: give in-flight pushes 5s to land before the cookie
      // disappears. Anything still pending stays queued for next sign-in.
      await flushOutboxBestEffort();
    }

    await settledWithin(endSession(user), SERVER_TIMEOUT_MS);

    // Another tab can sign in while the server answers, and that session stays.
    if (isSameSession(useSessionStore.getState().user, user)) {
      resetPullState();
      ctx.onAnonymous();
    }
    return { status: choice === 'wipe' ? 'wiped' : 'kept' };
  } catch (error: unknown) {
    if (error instanceof ClearRefusedError) return { status: 'interrupted' };
    withdrawSignOut(user);
    // Another account's claim starts the engine itself, after it has asked.
    const sameUser = useSessionStore.getState().user?.userId === user?.userId;
    if (choice === 'wipe' && sameUser) startEngine(ctx.adapters);
    throw error;
  } finally {
    pulls?.release();
  }
}

async function flushOutboxBestEffort(): Promise<void> {
  // Best-effort: an IndexedDB read failure or push rejection here must
  // never block sign-out. Any unflushed entries stay queued for the
  // next session.
  try {
    const pending = await getPendingEntries();
    if (pending.length === 0) return;
    await settledWithin(flushNow(), SERVER_TIMEOUT_MS);
  } catch {
    /* swallow — see comment above */
  }
}

/** Waits for `work`, whether it fails or not, and no longer than `ms`. */
async function settledWithin(work: Promise<unknown>, ms: number): Promise<void> {
  await Promise.race([
    work.catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ]);
}

function isChoice(value: unknown): value is KeepLocalChoice {
  return value === 'keep' || value === 'wipe';
}
