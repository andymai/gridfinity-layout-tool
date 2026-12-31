import { useEffect, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { FreeLeft, Rest } from '@/agent/client/sessionTypes';
import { usePassed } from '@/shared/hooks/usePassed';
import type { AskAiAdapter } from '../adapter';
import { useAskAiPhoto } from '../store/askAiPhoto';
import { useAskAiPrefs } from '../store/askAiPrefs';
import type { Effort } from '../store/askAiPrefs';
import { useAskAiStore } from '../store/askAiStore';
import type { CreditStatus, QuickStatus } from '../store/askAiStore';
import { chatSession } from '../utils/askAiChat';
import type { ChatSnapshot } from '../utils/askAiChat';
import {
  answering,
  canPay,
  COUNTDOWN_FROM,
  nextEffort,
  showPriced,
  takesDeep,
} from '../utils/effort';
import type { Priced } from '../utils/effort';
import { useAllowance } from './useAllowance';
import type { AllowanceNow } from './useAllowance';
import { useCredits } from './useCredits';
import type { RestNow } from './useRest';

/** The level that answers the next question, and its price. */
export interface EffortNow extends Priced {
  /** The level of the chat, which cannot answer now when it is not `on`. */
  readonly wanted: Effort;
  /** The levels that take no question, not even for the credits that are left. */
  readonly usedUp: Readonly<Record<Effort, boolean>>;
  /** Standard has a free question. */
  readonly standardFree: boolean;
  readonly credits: CreditStatus | null;
  readonly allowance: AllowanceNow;
  /** Why Standard has no free question, when the server said it. */
  readonly standardRest: Rest | null;
  /** Quick answers in place of Standard, because the reader took it over a question for credits. */
  readonly quickForFree: boolean;
  /** The free questions in a day. */
  readonly standardADay: number;
  readonly quickADay: number | null;
  /**
   * The free questions that the reader still has today. Null when nothing counts them, as for a
   * Supporter with most of the allowance: the notice of a low one names them, because they are used first.
   */
  readonly left: FreeLeft | null;
}

/**
 * The free questions on Standard that a Supporter has before the allowance pays, once the
 * allowance is low. Null: the next question is not one of them, or nothing counted them.
 */
export function freeFirst({ on, standardFree, left, allowance }: EffortNow): number | null {
  if (allowance.low === null || on === 'deep' || !standardFree) return null;
  return left === null || left.standard === 0 ? null : left.standard;
}

/** The allowance is used, and a free question on Standard answers the next one, so that is no news. */
export const freeAnswers = ({ on, standardFree, left, allowance }: EffortNow): boolean =>
  allowance.low?.left === 0 && on !== 'deep' && standardFree && left?.standard !== 0;

/** The line has a word on the allowance, or on the free questions that come before it. */
const saysAllowance = (effort: EffortNow): boolean =>
  effort.allowance.low !== null && (!freeAnswers(effort) || freeFirst(effort) !== null);

/** The chat is on Deep, and its next question is not. */
export const missesDeep = ({ on, wanted }: EffortNow): boolean =>
  wanted === 'deep' && on !== 'deep';

/** The next question is the free one on Deep. */
export const freeDeep = ({ on, price, allowance }: EffortNow): boolean =>
  on === 'deep' && price === 0 && !allowance.deep;

/** The free questions left on the level of the next question, once they are few. Else null. */
export function countdown({ on, price, left }: EffortNow): number | null {
  if (on === 'deep' || price > 0 || left === null) return null;
  return left[on] > 0 && left[on] <= COUNTDOWN_FROM ? left[on] : null;
}

/** Standard has no free question, and Quick answers the next one. */
export const standardOut = (effort: EffortNow): boolean =>
  effort.price === 0 && !freeDeep(effort) && (effort.usedUp.standard || effort.quickForFree);

/** Quick has no free question for a chat that is on it, and Standard answers the next one for free. */
export const quickOut = ({ on, wanted, price, usedUp }: EffortNow): boolean =>
  wanted === 'quick' && on === 'standard' && price === 0 && usedUp.quick;

/** Neither level has a free question, and the next one is not on Deep. */
export const bothOut = ({ on, standardFree, usedUp }: EffortNow): boolean =>
  on !== 'deep' && !standardFree && usedUp.quick;

/** Quick can answer a question for free that Standard would answer for credits. */
export const offersQuick = ({ on, price, usedUp }: EffortNow): boolean =>
  on === 'standard' && price > 0 && !usedUp.quick;

/**
 * Whether the next question costs credits, is the free one on Deep, is one of the last free ones,
 * gets another level than its chat has, or comes from an allowance that is nearly used.
 */
export const hasEffortLine = (effort: EffortNow): boolean =>
  saysAllowance(effort) ||
  effort.price > 0 ||
  freeDeep(effort) ||
  standardOut(effort) ||
  quickOut(effort) ||
  countdown(effort) !== null ||
  missesDeep(effort);

const never = (): (() => void) => () => undefined;

/** The effort of the next question, or null while the server has no levels. */
export function useEffort(
  chat: Pick<ChatSnapshot, 'earlier' | 'exchanges'>,
  adapter: AskAiAdapter | null,
  { standardUsedUp, standardRest }: Pick<RestNow, 'standardUsedUp' | 'standardRest'>
): EffortNow | null {
  const quick = useAskAiStore((s) => s.quick);
  const { picked, effort, quickFreeUntil } = useAskAiPrefs(
    useShallow((s) => ({ picked: s.picked, effort: s.effort, quickFreeUntil: s.quickFreeUntil }))
  );
  const quickFreeOver = usePassed(quickFreeUntil);
  const leftOver = usePassed(quick?.left?.until ?? null);
  const photo = useAskAiPhoto((s) => s.photo) ?? undefined;
  const page = useSyncExternalStore(
    adapter?.situation?.subscribe ?? never,
    () => adapter?.place() ?? ''
  );
  const credits = useCredits();
  const allowance = useAllowance();
  const onTheWay = useAskAiStore((s) => s.creditsReturn !== null);
  const now = quick === null ? null : levelsNow(quick);
  const on = now?.on ?? 'quick';
  const price = now?.price ?? 0;
  useEffect(() => showPriced({ on, price }), [on, price]);
  return now;

  function levelsNow({ share, open, standardADay, quickADay, left }: QuickStatus): EffortNow {
    const exchanges = [...chat.earlier, ...chat.exchanges];
    const state = { chatId: chatSession().chatId(), exchanges, share, picked, effort };
    const next = nextEffort(state, { page, photo }).on;
    // Without credits to buy or to use, the menu has no Deep. While paid ones
    // are on their way, a line that sells more would ask for a second payment.
    const noDeep = !allowance.givesDeep && (credits === null || (onTheWay && !takesDeep(credits)));
    const level = next === 'deep' && noDeep ? 'standard' : next;
    const standardFree = !standardUsedUp;
    // The answer that takes the last question on Quick names it before the next status does.
    const quickOpen = leftOver || (open && left?.quick !== 0);
    const quickForFree =
      level === 'standard' &&
      !standardFree &&
      quickOpen &&
      quickFreeUntil !== null &&
      !quickFreeOver &&
      canPay(credits, 'standard');
    const wanted = quickForFree ? 'quick' : level;
    return {
      ...answering(wanted, {
        quick: quickOpen,
        standard: standardFree,
        credits,
        deep: allowance.deep,
      }),
      wanted,
      usedUp: {
        quick: !quickOpen,
        standard: standardUsedUp && !canPay(credits, 'standard'),
        deep: !allowance.deep && !takesDeep(credits),
      },
      standardFree,
      standardRest,
      quickForFree,
      standardADay,
      quickADay,
      left: leftOver || (allowance.standard && allowance.low === null) ? null : left,
      credits,
      allowance,
    };
  }
}
