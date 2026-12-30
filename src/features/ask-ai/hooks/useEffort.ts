import { useEffect, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { AskAiAdapter } from '../adapter';
import { useAskAiPhoto } from '../store/askAiPhoto';
import { useAskAiPrefs } from '../store/askAiPrefs';
import type { Effort } from '../store/askAiPrefs';
import { useAskAiStore } from '../store/askAiStore';
import type { CreditStatus, QuickStatus } from '../store/askAiStore';
import { chatSession } from '../utils/askAiChat';
import type { ChatSnapshot } from '../utils/askAiChat';
import { answering, canPay, nextEffort, showPriced } from '../utils/effort';
import type { Priced } from '../utils/effort';
import { useCredits } from './useCredits';

/** The level that answers the next question, and its price. */
export interface EffortNow extends Priced {
  /** The level of the chat, which cannot answer now when it is not `on`. */
  readonly wanted: Effort;
  /** The levels that take no question, not even for the credits that are left. */
  readonly usedUp: Readonly<Record<Effort, boolean>>;
  /** Standard has a free question. */
  readonly standardFree: boolean;
  readonly credits: CreditStatus | null;
  /** The free questions on Standard in a day. */
  readonly standardADay: number;
}

/** The chat is on Deep, and its next question is not. */
export const missesDeep = ({ on, wanted }: EffortNow): boolean =>
  wanted === 'deep' && on !== 'deep';

/** Whether the next question costs credits, or gets another level than its chat has. */
export const hasEffortLine = (effort: EffortNow): boolean =>
  effort.price > 0 || effort.usedUp.standard || missesDeep(effort);

const never = (): (() => void) => () => undefined;

/** The effort of the next question, or null while the server has no levels. */
export function useEffort(
  chat: Pick<ChatSnapshot, 'earlier' | 'exchanges'>,
  adapter: AskAiAdapter | null,
  standardUsedUp: boolean
): EffortNow | null {
  const quick = useAskAiStore((s) => s.quick);
  const { picked, effort } = useAskAiPrefs(
    useShallow((s) => ({ picked: s.picked, effort: s.effort }))
  );
  const photo = useAskAiPhoto((s) => s.photo) ?? undefined;
  const page = useSyncExternalStore(
    adapter?.situation?.subscribe ?? never,
    () => adapter?.place() ?? ''
  );
  const credits = useCredits();
  const onTheWay = useAskAiStore((s) => s.creditsReturn !== null);
  const now = quick === null ? null : levelsNow(quick);
  const on = now?.on ?? 'quick';
  const price = now?.price ?? 0;
  useEffect(() => showPriced({ on, price }), [on, price]);
  return now;

  function levelsNow({ share, open, standardADay }: QuickStatus): EffortNow {
    const exchanges = [...chat.earlier, ...chat.exchanges];
    const state = { chatId: chatSession().chatId(), exchanges, share, picked, effort };
    const next = nextEffort(state, { page, photo }).on;
    // Without credits to buy or to use, the menu has no Deep. While paid ones
    // are on their way, a line that sells more would ask for a second payment.
    const noDeep = credits === null || (onTheWay && !canPay(credits, 'deep'));
    const wanted = next === 'deep' && noDeep ? 'standard' : next;
    const standardFree = !standardUsedUp;
    return {
      ...answering(wanted, { quick: open, standard: standardFree, credits }),
      wanted,
      usedUp: {
        quick: !open,
        standard: standardUsedUp && !canPay(credits, 'standard'),
        deep: !canPay(credits, 'deep'),
      },
      standardFree,
      standardADay,
      credits,
    };
  }
}
