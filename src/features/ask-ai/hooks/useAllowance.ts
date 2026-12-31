import { DEEP_IN_QUESTIONS } from '@/agent/contract/supporter';
import { usePassed } from '@/shared/hooks/usePassed';
import { useSupporterNow } from '@/shared/supporter';
import type { SupporterNow } from '@/shared/supporter';
import { useAskAiStore } from '../store/askAiStore';

/** The reader as a Supporter, and the levels that their allowance pays for now. */
export interface AllowanceNow extends Omit<SupporterNow, 'covered'> {
  readonly standard: boolean;
  readonly deep: boolean;
}

export const NO_ALLOWANCE: AllowanceNow = {
  sold: false,
  until: null,
  low: null,
  standard: false,
  deep: false,
};

export function useAllowance(): AllowanceNow {
  const { sold, until, low, covered } = useSupporterNow('questions');
  const restsUntil = useAskAiStore((s) => s.allowanceRestsUntil);
  const rested = usePassed(restsUntil);
  const standard = covered && (restsUntil === null || rested);
  const deep = standard && (low === null || low.left >= DEEP_IN_QUESTIONS);
  return { sold, until, low, standard, deep };
}
