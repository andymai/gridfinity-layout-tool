import { useCallback, useState } from 'react';
import { useSessionStore } from '@/core/sync/session/useSession';
import {
  runDeleteAccount,
  type DeleteAccountConfirmResult,
  type DeleteAccountResult,
} from '@/core/sync/deleteAccount';
import { DeleteAccountDialog } from '@/core/sync/dialogs/DeleteAccountDialog';
import { syncAdapters } from '@/shared/sync/syncAdapters';

interface DeleteAccountFlow {
  deleteAccount: () => Promise<DeleteAccountResult>;
  dialog: React.ReactNode;
}

export function useDeleteAccountFlow(): DeleteAccountFlow {
  const setAnonymous = useSessionStore((s) => s.setAnonymous);
  const [prompt, setPrompt] = useState<{
    localCount: number;
    resolve: (choice: DeleteAccountConfirmResult) => void;
  } | null>(null);

  const deleteAccount = useCallback(async () => {
    const result = await runDeleteAccount({
      adapters: syncAdapters,
      promptConfirm: ({ localCount }) =>
        new Promise<DeleteAccountConfirmResult>((resolve) => {
          setPrompt({ localCount, resolve });
        }),
      onAnonymous: setAnonymous,
    });
    // The server ends the session first, so it can be gone although the deletion
    // failed. A second try from here would get a 401, which counts as deleted.
    if (result.status === 'error') void useSessionStore.getState().refresh();
    return result;
  }, [setAnonymous]);

  const dialog = prompt ? (
    <DeleteAccountDialog
      isOpen={true}
      localCount={prompt.localCount}
      onConfirm={() => {
        prompt.resolve('confirm');
        setPrompt(null);
      }}
      onCancel={() => {
        prompt.resolve('cancel');
        setPrompt(null);
      }}
    />
  ) : null;

  return { deleteAccount, dialog };
}
