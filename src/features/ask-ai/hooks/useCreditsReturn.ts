import { useEffect } from 'react';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { useLatestRef } from '@/shared/hooks/useLatestRef';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';
import { takesDeep } from '../utils/effort';

// Stripe tells the server of a payment before it sends the buyer back, but a late message can take longer.
const LOOK_MS = 3000;
const LOOKS = 40;

/** Goes on where the reader left for the sign-in page or the payment page. */
export function useCreditsReturn(showOffer: (deep: boolean) => void): void {
  const t = useTranslation();
  const back = useAskAiStore((s) => s.creditsReturn);
  const latest = useLatestRef({ t, showOffer });
  useEffect(() => {
    if (back === null) return undefined;
    const done = (): void => useAskAiStore.setState({ creditsReturn: null });
    const { pickEffort } = useAskAiPrefs.getState();
    if (back.from !== 'bought') {
      if (back.from === 'signIn') {
        // The account can have the credits already, or its free question.
        if (back.deep && takesDeep(useAskAiStore.getState().credits)) pickEffort('deep');
        latest.current.showOffer(back.deep);
      }
      done();
      return undefined;
    }
    if (back.deep) {
      // One time and before the wait, so that a later choice or a new chat wins.
      pickEffort('deep');
      useAskAiStore.setState({ creditsReturn: { ...back, deep: false } });
      return undefined;
    }
    const say = (type: 'success' | 'info', message: string): void => {
      useToastStore.getState().addToast({ type, message, key: 'ask-ai-credits' });
    };
    let looks = 0;
    let ended = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = (): void => {
      const left = useAskAiStore.getState().credits?.left ?? 0;
      if (left > back.had) {
        say('success', latest.current.t('askAi.credits.ready', { count: left }));
        done();
        return;
      }
      if (looks === 0) say('info', latest.current.t('askAi.credits.onTheWay'));
      if (++looks > LOOKS) {
        done();
        return;
      }
      timer = setTimeout(() => {
        void refreshAskAiStatus().then(() => {
          if (!ended) look();
        });
      }, LOOK_MS);
    };
    look();
    return () => {
      ended = true;
      clearTimeout(timer);
    };
  }, [back, latest]);
}
