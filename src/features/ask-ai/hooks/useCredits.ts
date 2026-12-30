import { useEffect } from 'react';
import { isWorking } from '@/agent/client/session';
import type { Exchange } from '@/agent/client/session';
import { useSessionStore } from '@/core/sync/session/useSession';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';
import type { CreditStatus } from '../store/askAiStore';

/** The credits of the signed-in account. A sign-out loads no page, so the status can still tell of the last one. */
export function useCredits(): CreditStatus | null {
  const credits = useAskAiStore((s) => s.credits);
  const signedOut = useSessionStore((s) => s.status === 'anonymous');
  return credits !== null && signedOut && credits.left > 0 ? { ...credits, left: 0 } : credits;
}

const REFUSED: ReadonlySet<string | null> = new Set(['resting', 'dailyLimit', 'noCredits']);

/** Reads the balance again after each paid question, and after a refusal that credits can solve. */
export function useCreditsRefresh(last: Exchange | undefined): void {
  const concerned = useAskAiStore((s) => s.credits !== null);
  const paidOrRefused =
    last !== undefined && (last.asked?.credits !== undefined || REFUSED.has(last.notice));
  const ended = concerned && paidOrRefused && !isWorking(last) ? `${last.id} ${last.status}` : null;
  useEffect(() => {
    if (ended !== null) void refreshAskAiStatus();
  }, [ended]);
}
