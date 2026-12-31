import { useEffect } from 'react';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { askAiVisit, endVisit, startVisit } from '@/features/ask-ai/store/askAiVisit';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import { trackAskAiOpened } from '@/shared/analytics/posthog/events';

export function useVisitEvents(open: boolean, mode: AskAiMode | null, desktop: boolean): void {
  useEffect(() => {
    if (!desktop) askAiVisit.opened = null;
    if (mode === null) {
      endVisit('left');
      return;
    }
    const { way } = useAskAiStore.getState();
    if (open && trackAskAiOpened(way, mode) && desktop) startVisit(way, mode);
  }, [open, mode, desktop]);

  useEffect(() => {
    const onPageHide = (): void => endVisit('left');
    const unsubscribe = useAskAiStore.subscribe((state) => {
      if (!state.open) endVisit('closed');
    });
    window.addEventListener('pagehide', onPageHide, { capture: true });
    return () => {
      unsubscribe();
      window.removeEventListener('pagehide', onPageHide, { capture: true });
    };
  }, []);
}
