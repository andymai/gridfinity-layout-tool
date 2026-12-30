import { useEffect } from 'react';
import { isWorking } from '@/agent/client/session';
import type { Exchange } from '@/agent/client/session';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';
import type { CreditStatus } from '../store/askAiStore';

export const useCredits = (): CreditStatus | null => useAskAiStore((s) => s.credits);

const REFUSED: ReadonlySet<string | null> = new Set(['resting', 'dailyLimit', 'noCredits']);

/** Reads the balance again after each question on Deep or for credits, and after a refusal that credits can solve. */
export function useCreditsRefresh(last: Exchange | undefined): void {
  const concerned = useAskAiStore((s) => s.credits !== null);
  const paidOrRefused =
    last !== undefined &&
    (last.asked?.credits !== undefined || last.asked?.level === 'deep' || REFUSED.has(last.notice));
  const ended = concerned && paidOrRefused && !isWorking(last) ? `${last.id} ${last.status}` : null;
  useEffect(() => {
    if (ended !== null) void refreshAskAiStatus();
  }, [ended]);
}
