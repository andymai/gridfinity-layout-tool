import { deleteAccount as apiDeleteAccount, UnansweredDeletionError } from './session/sessionApi';
import { stop as stopEngine } from './engine';
import { clearAll as clearOutbox } from './outbox';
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
 * after deletion. clearLastSignedInUserId() runs after, since the
 * userId is permanently gone — silent re-claim has nothing to match.
 */
export async function runDeleteAccount(ctx: DeleteAccountContext): Promise<DeleteAccountResult> {
  const localCount = await countLocalItems(ctx.adapters);
  const choice = await ctx.promptConfirm({ localCount });
  if (choice !== 'confirm') return { status: 'cancelled' };

  await stopEngine();
  await clearOutbox();

  try {
    await apiDeleteAccount();
  } catch (error) {
    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'Unknown error',
      ...(error instanceof UnansweredDeletionError && { mayRunUntil: error.mayRunUntil }),
    };
  }

  clearLastSignedInUserId();
  ctx.onAnonymous();
  return { status: 'deleted' };
}
