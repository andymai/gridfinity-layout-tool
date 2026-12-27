import { useEffect } from 'react';
import { useToastStore } from '@/core/store';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useTranslation } from '@/i18n';
import { useUnfinishedDeletion } from './unfinishedDeletion';

const TOAST_KEY = 'account-deletion-unfinished';

/**
 * Says that files of a deleted account can be left, when the Account tab is not
 * there to say it: turning a phone closes the settings, and the session can end
 * long after the request for the deletion got lost.
 */
export function useUnfinishedDeletionToast(): void {
  const t = useTranslation();
  const isUntold = useUnfinishedDeletion((s) => s.isUnfinished && !s.isShownInTab);
  const isDue = useSessionStore((s) => s.status === 'anonymous') && isUntold;

  useEffect(() => {
    if (!isDue) return;
    useToastStore.getState().addToast({
      key: TOAST_KEY,
      message: t('account.deleteAccount.unfinished'),
      type: 'error',
      duration: 0,
    });
    return () => {
      const { toasts, removeToast } = useToastStore.getState();
      for (const { id, key } of toasts) if (key === TOAST_KEY) removeToast(id);
    };
  }, [isDue, t]);
}
