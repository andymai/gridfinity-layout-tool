import { useEffect } from 'react';
import { isWorking } from '@/agent/client/session';
import type { Exchange } from '@/agent/client/session';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';
import type { CreditStatus } from '../store/askAiStore';

export const useCredits = (): CreditStatus | null => useAskAiStore((s) => s.credits);

const REFUSED: ReadonlySet<string | null> = new Set(['resting', 'dailyLimit', 'noCredits']);

/**
 * Reads the status again after each question on Deep or for credits, and after a refusal that credits
 * can solve. Also when a level has just lost its last free question, or a failed one can have come
 * back: at the end of the answer, because the panel may close its question field then.
 */
export function useCreditsRefresh(last: Exchange | undefined): void {
  const concerned = useAskAiStore((s) => s.credits !== null);
  const counts = useAskAiStore(({ quick, resting }) => {
    if (quick === null || quick.left === null) return null;
    const { standard, quick: onQuick } = quick.left;
    return (standard === 0 && !resting) || (onQuick === 0 && quick.open) ? 'usedUp' : 'some';
  });
  const refused = last !== undefined && REFUSED.has(last.notice);
  const paidOrRefused =
    refused || last?.asked?.credits !== undefined || last?.asked?.level === 'deep';
  const returned = refused || last?.status === 'error';
  const recount = counts === 'usedUp' || (counts === 'some' && returned);
  const stale = last !== undefined && ((concerned && paidOrRefused) || recount);
  const ended = stale && !isWorking(last) ? `${last.id} ${last.status}` : null;
  useEffect(() => {
    if (ended !== null) void refreshAskAiStatus();
  }, [ended]);
}
