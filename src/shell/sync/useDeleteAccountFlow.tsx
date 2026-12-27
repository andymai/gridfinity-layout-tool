import { useCallback, useState } from 'react';
import { createLogger } from '@/core/logger';
import { start } from '@/core/sync/engine';
import { putBack, type OutboxEntry } from '@/core/sync/outbox';
import type { SessionUser } from '@/core/sync/session/sessionApi';
import { useSessionStore } from '@/core/sync/session/useSession';
import {
  runDeleteAccount,
  type DeleteAccountConfirmResult,
  type DeleteAccountResult,
} from '@/core/sync/deleteAccount';
import { DeleteAccountDialog } from '@/core/sync/dialogs/DeleteAccountDialog';
import { holdUnload } from '@/shared/hooks/useBeforeUnloadGuard';
import { syncAdapters } from '@/shared/sync/syncAdapters';
import { forgetUnfinishedDeletion, noteFailedDeletion } from './unfinishedDeletion';

const log = createLogger('DeleteAccount');

const SESSION_CHECK_MS = 10_000;

/**
 * `runDeleteAccount` stops the engine, and only another person's sign-in starts
 * it. What waited is of `owner`, and must not go to the account of whoever
 * signed in since.
 */
async function resumeSync(
  owner: SessionUser | null,
  waiting: readonly OutboxEntry[] = []
): Promise<void> {
  const isOwnerHere = (): boolean =>
    owner !== null && useSessionStore.getState().user?.userId === owner.userId;
  if (!isOwnerHere()) return;
  await putBack(waiting).catch((error: unknown) => {
    log.warn('What waited to sync could not be queued again', { error: String(error) });
  });
  if (isOwnerHere()) start(syncAdapters);
}

interface DeleteAccountFlow {
  deleteAccount: () => Promise<DeleteAccountResult>;
  dialog: React.ReactNode;
}

export function useDeleteAccountFlow(): DeleteAccountFlow {
  const setAnonymous = useSessionStore((s) => s.setAnonymous);
  const [prompt, setPrompt] = useState<{
    localCount: number | null;
    isDeleting: boolean;
    resolve: (choice: DeleteAccountConfirmResult) => void;
  } | null>(null);

  const deleteAccount = useCallback(async (): Promise<DeleteAccountResult> => {
    const { user: owner } = useSessionStore.getState();
    let releaseUnload = (): void => {};
    const result = await runDeleteAccount({
      adapters: syncAdapters,
      promptConfirm: async ({ localCount }) => {
        const choice = await new Promise<DeleteAccountConfirmResult>((resolve) => {
          setPrompt({ localCount, isDeleting: false, resolve });
        });
        // The server ends the session first, so after a reload the app would show
        // the person signed out, and nothing would say whether the deletion
        // finished. Turning a phone unmounts this hook, so an effect is no guard.
        if (choice === 'confirm') releaseUnload = holdUnload();
        return choice;
      },
      onAnonymous: setAnonymous,
    }).catch((error: unknown): DeleteAccountResult => ({
      status: 'error',
      message: error instanceof Error ? error.message : String(error),
    }));
    if (result.status === 'deleted') forgetUnfinishedDeletion();
    if (result.status === 'error') {
      log.warn('Account deletion failed', { error: result.message });
      // A deletion that failed can have ended the session, so ask the server.
      const { user: userBefore, refresh } = useSessionStore.getState();
      const checked = refresh();
      await Promise.race([
        checked,
        new Promise<void>((resolve) => setTimeout(resolve, SESSION_CHECK_MS)),
      ]);
      noteFailedDeletion(userBefore, result.mayRunUntil);
      if (result.isOtherSession) {
        // This tab can still show the owner while the cookie is somebody else's.
        // Each answer of the server makes a new user object.
        void checked.then(async () => {
          if (useSessionStore.getState().user === userBefore) return;
          await resumeSync(owner, result.waiting);
        });
      } else {
        await resumeSync(owner, result.waiting);
      }
    }
    releaseUnload();
    setPrompt(null);
    return result;
  }, [setAnonymous]);

  const dialog = prompt ? (
    <DeleteAccountDialog
      isOpen={true}
      localCount={prompt.localCount}
      isDeleting={prompt.isDeleting}
      onConfirm={() => {
        setPrompt({ ...prompt, isDeleting: true });
        prompt.resolve('confirm');
      }}
      onCancel={() => {
        prompt.resolve('cancel');
        setPrompt(null);
      }}
    />
  ) : null;

  return { deleteAccount, dialog };
}
