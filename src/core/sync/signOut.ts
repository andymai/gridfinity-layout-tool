import { ClearRefusedError, isPageLeaving } from '@/core/storage/dataCleared';
import {
  endSession,
  isSameSession,
  noteSignOut,
  whileSendingLastChanges,
  withdrawSignOut,
} from './session/pendingSignOut';
import { useSessionStore } from './session/useSession';
import { flushNow, getPendingEntries, start as startEngine, stop as stopEngine } from './engine';
import { holdPulls, resetPullState } from './poller';
import { cancelClaims } from './claimRuns';
import { countLocalItems } from './localItems';
import { noteWipe, withdrawWipe } from '@/core/storage/pendingWipe';
import { WipeUnfinishedError, runWipe } from './wipeLocal';
import type { SessionUser } from './session/sessionApi';
import type { SyncAdapters } from './adapters/types';

const SERVER_TIMEOUT_MS = 5_000;

export type KeepLocalChoice = 'keep' | 'wipe';
export type KeepLocalPromptResult = KeepLocalChoice | 'cancel';
export type KeepLocalPrompt = (input: {
  /** Null when some of what is on this device could not be read. */
  localCount: number | null;
}) => Promise<KeepLocalPromptResult>;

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
  /** Another tab clears the data, and then starts this one again, which finishes the rest. */
  | { status: 'interrupted' }
  /** The wipe failed halfway. The caller must start this tab again, which finishes the rest. */
  | { status: 'unfinished' };

/**
 * Explicit sign-out triggered from the user menu. Distinct from the
 * forced-401 path (which is silent and never wipes — see useSession's
 * forced-sign-out handler).
 *
 * Order: prompt first (dialog renders immediately so the user gets
 * feedback within a frame), then flush only on the keep path. The
 * wipe path is going to clear the outbox anyway, so flushing before
 * the prompt would be wasted work and a 5s dead zone for the user.
 */
export async function runSignOut(ctx: SignOutContext): Promise<SignOutResult> {
  const asked = useSessionStore.getState().user;
  const localCount = await countLocalItems(ctx.adapters);
  const choice = await ctx.promptKeepLocal({ localCount });
  if (!isChoice(choice)) return { status: 'cancelled' };
  const user = useSessionStore.getState().user ?? asked;
  // Another tab can sign in as somebody else meanwhile, and the answer was not about them.
  if (asked && user?.userId !== asked.userId) return { status: 'cancelled' };
  const signOutHere = (): Promise<SignOutResult> => signOutAs(user, choice, ctx);
  // Not for a wipe: the other tabs start again while the server still answers,
  // and one that takes the session for valid would bring everything back.
  return choice === 'keep' ? whileSendingLastChanges(signOutHere) : signOutHere();
}

async function signOutAs(
  user: SessionUser | null,
  choice: KeepLocalChoice,
  ctx: SignOutContext
): Promise<SignOutResult> {
  const isStillTheirs = (): boolean => {
    const now = useSessionStore.getState().user;
    return !user || !now || now.userId === user.userId;
  };
  // The periodic poll runs until the session flips to anonymous, and a pull
  // landing between the wipe's list() snapshot and its delete loop would
  // leave the prior user's data behind, so the wipe holds pulls throughout.
  const pulls = choice === 'wipe' ? holdPulls() : null;
  // At any wait below, the person can close this page, or a clear in another tab
  // can start it again. The next start finishes what is noted here.
  const wipe = choice === 'wipe' ? noteWipe() : null;
  noteSignOut(user);
  try {
    await cancelClaims(pulls ? () => pulls.ended : undefined);
    if (isPageLeaving()) return { status: 'interrupted' };

    if (choice === 'wipe') {
      // Stop the engine FIRST, so no push or flush runs during the wipe, and
      // let a conflict write it had under way land before it.
      await stopEngine();
      if (!(await runWipe(ctx.adapters, isStillTheirs))) {
        withdrawSignOut(user);
        if (wipe) withdrawWipe(wipe);
        return { status: 'cancelled' };
      }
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
    if (error instanceof WipeUnfinishedError) return { status: 'unfinished' };
    withdrawSignOut(user);
    if (wipe) {
      withdrawWipe(wipe);
      // Another account's claim starts the engine itself, after it has asked.
      const sameUser = useSessionStore.getState().user?.userId === user?.userId;
      if (sameUser) startEngine(ctx.adapters);
    }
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

async function settledWithin(work: Promise<unknown>, ms: number): Promise<void> {
  await Promise.race([
    work.catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ]);
}

function isChoice(value: unknown): value is KeepLocalChoice {
  return value === 'keep' || value === 'wipe';
}
