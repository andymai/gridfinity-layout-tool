import {
  deleteAccount as apiDeleteAccount,
  OtherSessionError,
  UnansweredDeletionError,
} from './session/sessionApi';
import { isSameSession } from './session/pendingSignOut';
import { useSessionStore } from './session/useSession';
import { stop as stopEngine } from './engine';
import { takeAll as takeOutbox, type OutboxEntry } from './outbox';
import { clearLastSignedInUserId } from './lastSignedInUser';
import { countLocalItems } from './localItems';
import type { SyncAdapters } from './adapters/types';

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
      /** The cookie belongs to a later sign-in, of the same person or somebody else. */
      isOtherSession?: true;
      /** What the outbox held. It has to go back there if the account still exists. */
      waiting?: readonly OutboxEntry[];
    };

/**
 * Permanently delete the signed-in account. Cloud data (sessions,
 * synced layouts, synced designs, account profile) is removed by the
 * server cascade. Local browser data is intentionally left alone:
 * the user keeps any locally-stored layouts on this device, the
 * same way Sign Out's "Keep" path does. They can clear browser data
 * separately if they want a fully clean slate.
 *
 * Order matters: stop engine + clear outbox BEFORE the server call,
 * so an in-flight push can't race the cascade and re-create state
 * after deletion. The caller starts sync again when the server refused.
 * clearLastSignedInUserId() runs after, since the userId is permanently
 * gone — silent re-claim has nothing to match.
 */
export async function runDeleteAccount(ctx: DeleteAccountContext): Promise<DeleteAccountResult> {
  const { user } = useSessionStore.getState();
  // Another tab can sign in as somebody else at any wait below.
  const isStillTheirs = (): boolean => isSameSession(useSessionStore.getState().user, user);

  const localCount = await countLocalItems(ctx.adapters);
  const choice = await ctx.promptConfirm({ localCount });
  if (choice !== 'confirm' || !isStillTheirs()) return { status: 'cancelled' };

  await stopEngine();
  if (!isStillTheirs()) return { status: 'cancelled' };
  const waiting = await takeOutbox();

  try {
    await apiDeleteAccount(user ?? undefined);
  } catch (error) {
    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'Unknown error',
      ...(error instanceof UnansweredDeletionError && { mayRunUntil: error.mayRunUntil }),
      ...(error instanceof OtherSessionError && { isOtherSession: true }),
      ...(waiting.length > 0 && { waiting }),
    };
  }

  if (isStillTheirs()) {
    clearLastSignedInUserId();
    ctx.onAnonymous();
  }
  return { status: 'deleted' };
}
