import { useCallback, useState } from 'react';
import { createLogger } from '@/core/logger';
import { useSessionStore } from '@/core/sync/session/useSession';
import {
  runDeleteAccount,
  type DeleteAccountConfirmResult,
  type DeleteAccountResult,
} from '@/core/sync/deleteAccount';
import { DeleteAccountDialog } from '@/core/sync/dialogs/DeleteAccountDialog';
import { useBeforeUnloadGuard } from '@/shared/hooks/useBeforeUnloadGuard';
import { syncAdapters } from '@/shared/sync/syncAdapters';

const log = createLogger('DeleteAccount');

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

  // The server ends the session first, so after a reload the app would show the
  // person signed out, and nothing would say whether the deletion finished.
  useBeforeUnloadGuard(prompt?.isDeleting === true);

  const deleteAccount = useCallback(async () => {
    const result = await runDeleteAccount({
      adapters: syncAdapters,
      promptConfirm: ({ localCount }) =>
        new Promise<DeleteAccountConfirmResult>((resolve) => {
          setPrompt({ localCount, isDeleting: false, resolve });
        }),
      onAnonymous: setAnonymous,
    }).catch((error: unknown): DeleteAccountResult => ({
      status: 'error',
      message: error instanceof Error ? error.message : String(error),
    }));
    if (result.status === 'error') {
      log.warn('Account deletion failed', { error: result.message });
      // A deletion that failed can have ended the session, so ask the server.
      await useSessionStore.getState().refresh();
    }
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
