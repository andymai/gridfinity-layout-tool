import type { Rest } from '@/agent/client/sessionTypes';
import { useAskAiStore } from '../store/askAiStore';
import { canPay } from '../utils/effort';
import { useAllowance } from './useAllowance';
import { useCredits } from './useCredits';
import { usePassed } from '@/shared/hooks/usePassed';

export interface RestNow {
  readonly resting: boolean;
  readonly rest: Rest | null;
  /** Standard has no free question now, but Quick or the reader's credits still answer. */
  readonly standardUsedUp: boolean;
  /** Why, with `standardUsedUp`. */
  readonly standardRest: Rest | null;
}

/**
 * Whether Ask AI takes no question now, and why. The chat's own refusal is
 * newer than the status, so it wins, and it says that no level takes a free one.
 * An allowance that covers a question is newer than both, because it can come with a payment.
 * The status can rest for Standard alone. A rest with a time ends at that time, so
 * a tab that stays open does not stay off.
 */
export function useRest(chatResting: boolean, chatRest: Rest | null): RestNow {
  const statusResting = useAskAiStore((s) => s.resting);
  const statusRest = useAskAiStore((s) => s.rest);
  const quick = useAskAiStore((s) => s.quick);
  const quickOpen = quick?.open === true;
  const paying = canPay(useCredits(), 'standard');
  const rest = chatResting ? chatRest : statusRest;
  const over = usePassed(rest?.backAt ?? null);
  const left = quick?.left ?? null;
  const leftOver = usePassed(left?.until ?? null);
  const covered = useAllowance().standard;
  if (covered) return { resting: false, rest: null, standardUsedUp: false, standardRest: null };
  const resting = !over && (chatResting || statusResting);
  // An answer that takes the last free question names it at its start, before the next status does.
  const last = !resting && quick !== null && left?.standard === 0 && !leftOver;
  if (last && (paying || (quickOpen && left.quick > 0))) {
    const own: Rest = { own: true, limit: quick.standardADay, backAt: left.until };
    return { resting: false, rest: null, standardUsedUp: true, standardRest: own };
  }
  const standardUsedUp = resting && (paying || (!chatResting && quickOpen));
  if (!resting || standardUsedUp)
    return {
      resting: false,
      rest: null,
      standardUsedUp,
      standardRest: standardUsedUp ? rest : null,
    };
  return { resting, rest, standardUsedUp, standardRest: null };
}
