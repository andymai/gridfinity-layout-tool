import { deleteAccount as apiDeleteAccount, UnansweredDeletionError } from './session/sessionApi';
import { isSameSession } from './session/pendingSignOut';
import { useSessionStore } from './session/useSession';
import { cancelClaims } from './claimRuns';
import { stop as stopEngine } from './engine';
import { clearAll as clearOutbox, discardOfAccount } from '@/core/sync/outbox';
import {
  accountOfPage,
  forgetDeletedUser,
  persistLastSignedInUserId,
  readLastSignedInUserId,
} from '@/core/sync/lastSignedInUser';
import { createLogger } from '@/core/logger';
import { isOk } from '@/core/result';
import { countLocalItems } from './localItems';
import type { SyncAdapters } from './adapters/types';

const log = createLogger('DeleteAccount');

export type DeleteAccountConfirmResult = 'confirm' | 'cancel';
export type DeleteAccountConfirmPrompt = (input: {
  /** Null when some of what is on this device could not be read. */
  localCount: number | null;
}) => Promise<DeleteAccountConfirmResult>;

interface DeleteAccountContext {
  adapters: SyncAdapters;
  /** UI hook: ConfirmDialog asking the user to confirm the irreversible delete. */
  promptConfirm: DeleteAccountConfirmPrompt;
  /** Called after the server cascade returns; the session store flips to anonymous. */
  onAnonymous: () => void;
}

export type DeleteAccountResult =
  | { status: 'deleted' }
  | { status: 'cancelled' }
  | {
      status: 'error';
      message: string;
      /** Set without an answer of the server: until then, it can still be at work. */
      mayRunUntil?: number;
    };

/**
 * Permanently delete the signed-in account. Cloud data (sessions,
 * synced layouts, synced designs, account profile) is removed by the
 * server cascade. Local browser data is intentionally left alone:
 * the user keeps any locally-stored layouts on this device, the
 * same way Sign Out's "Keep" path does. They can clear browser data
 * separately if they want a fully clean slate.
 *
 * Order matters: the engine stops BEFORE the server call, and the server
 * takes back what a push still under way writes. The outbox goes only
 * AFTER it: when the server refuses, its edits still have to sync. A
 * claim of the next sign-in waits until the outbox is empty.
 */
export async function runDeleteAccount(ctx: DeleteAccountContext): Promise<DeleteAccountResult> {
  const { user } = useSessionStore.getState();
  const userId = user?.userId ?? accountOfPage();
  // Another tab can sign in as somebody else at any wait below.
  const isStillTheirs = (): boolean => isSameSession(useSessionStore.getState().user, user);

  const localCount = await countLocalItems(ctx.adapters);
  const choice = await ctx.promptConfirm({ localCount });
  if (choice !== 'confirm' || !isStillTheirs()) return { status: 'cancelled' };

  await stopEngine();
  if (!isStillTheirs()) return { status: 'error', message: 'Another sign-in came first' };

  try {
    await apiDeleteAccount(user ?? undefined);
  } catch (error) {
    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'Unknown error',
      ...(error instanceof UnansweredDeletionError && { mayRunUntil: error.mayRunUntil }),
    };
  }

  // Another tab can also have met the end of the session already.
  if (useSessionStore.getState().user === null || isStillTheirs()) {
    const cleared = cancelClaims(async () => {
      await clearOutbox();
      if (userId === null) return;
      forgetDeletedUser(userId);
      const discarded = await discardOfAccount(userId);
      if (isOk(discarded)) return;
      log.warn('The outbox kept a change of the deleted account', { code: discarded.error.code });
      if (readLastSignedInUserId() === null) persistLastSignedInUserId(userId);
    }).catch(() => {
      // The account is gone all the same. With its user still noted, the next account
      // is asked before a leftover edit or delete goes to it.
    });
    ctx.onAnonymous();
    await cleared;
  }
  return { status: 'deleted' };
}
