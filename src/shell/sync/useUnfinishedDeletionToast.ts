import { useEffect } from 'react';
import { useToastStore } from '@/core/store';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useTranslation } from '@/i18n';
import { useUnfinishedDeletion } from './unfinishedDeletion';

/**
 * Says that files of a deleted account can be left, when the Account tab is not
 * there to say it: turning a phone closes the settings, and the session can end
 * long after the request for the deletion got lost.
 */
export function useUnfinishedDeletionToast(): void {
  const t = useTranslation();
  const isUnfinished = useUnfinishedDeletion((s) => s.isUnfinished);
  const isDue = useSessionStore((s) => s.status === 'anonymous') && isUnfinished;

  useEffect(() => {
    if (!isDue || useUnfinishedDeletion.getState().isShownInTab) return;
    useToastStore.getState().addToast({
      key: 'account-deletion-unfinished',
      message: t('account.deleteAccount.unfinished'),
      type: 'error',
      duration: 0,
    });
  }, [isDue, t]);
}
