import { useCallback, useState } from 'react';
import { restartApp } from '@/core/storage/dataCleared';
import { createLogger } from '@/core/logger';
import { useToastStore } from '@/core/store/toast';
import { useSessionStore } from '@/core/sync/session/useSession';
import { runSignOut, type KeepLocalPromptResult } from '@/core/sync/signOut';
import { SignOutDialog } from '@/core/sync/dialogs/SignOutDialog';
import { useTranslation } from '@/i18n';
import { syncAdapters } from './syncAdapters';

const log = createLogger('SignOut');

interface SignOutFlow {
  signOut: () => Promise<void>;
  dialog: React.ReactNode;
}

export function useSignOutFlow(): SignOutFlow {
  const t = useTranslation();
  const setAnonymous = useSessionStore((s) => s.setAnonymous);
  const [prompt, setPrompt] = useState<{
    localCount: number | null;
    resolve: (choice: KeepLocalPromptResult) => void;
  } | null>(null);

  const signOut = useCallback(async () => {
    try {
      const result = await runSignOut({
        adapters: syncAdapters,
        promptKeepLocal: ({ localCount }) =>
          new Promise<KeepLocalPromptResult>((resolve) => {
            setPrompt({ localCount, resolve });
          }),
        onAnonymous: setAnonymous,
      });
      if (result.status === 'wiped' || result.status === 'unfinished') restartApp();
    } catch (error: unknown) {
      log.warn('Sign-out failed', { error: String(error) });
      useToastStore.getState().addToast({ type: 'error', message: t('syncDialog.signOut.failed') });
    }
  }, [setAnonymous, t]);

  const dialog = prompt ? (
    <SignOutDialog
      isOpen={true}
      localCount={prompt.localCount}
      onChoice={(choice) => {
        prompt.resolve(choice);
        setPrompt(null);
      }}
      onCancel={() => {
        prompt.resolve('cancel');
        setPrompt(null);
      }}
    />
  ) : null;

  return { signOut, dialog };
}
