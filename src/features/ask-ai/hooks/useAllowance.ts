import { DEEP_IN_QUESTIONS } from '@/agent/contract/supporter';
import { usePassed } from '@/shared/hooks/usePassed';
import { useSupporterNow } from '@/shared/supporter';
import type { SupporterNow } from '@/shared/supporter';
import { useAskAiStore } from '../store/askAiStore';

/** The reader as a Supporter, and the levels that their allowance pays for now. */
export interface AllowanceNow extends Omit<SupporterNow, 'covered'> {
  readonly standard: boolean;
  readonly deep: boolean;
  /** A payment for more Supporter time opens a level that is closed now. */
  readonly timeHelps: boolean;
}

export const NO_ALLOWANCE: AllowanceNow = {
  sold: false,
  until: null,
  low: null,
  standard: false,
  deep: false,
  timeHelps: false,
};

export function useAllowance(): AllowanceNow {
  const { sold, until, low, covered } = useSupporterNow('questions');
  const restsUntil = useAskAiStore((s) => s.allowanceRestsUntil);
  const rested = usePassed(restsUntil);
  const open = restsUntil === null || rested;
  const standard = covered && open;
  const deep = standard && (low === null || low.left >= DEEP_IN_QUESTIONS);
  // While the budget behind the Supporters rests, the payment would open nothing.
  const timeHelps = sold && !deep && (open || !covered);
  return { sold, until, low, standard, deep, timeHelps };
}
