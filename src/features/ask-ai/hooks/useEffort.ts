import { useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { AskAiAdapter } from '../adapter';
import { useAskAiPhoto } from '../store/askAiPhoto';
import { useAskAiPrefs } from '../store/askAiPrefs';
import type { Effort } from '../store/askAiPrefs';
import { useAskAiStore } from '../store/askAiStore';
import { chatSession } from '../utils/askAiChat';
import type { ChatSnapshot } from '../utils/askAiChat';
import { nextEffort } from '../utils/effort';

export interface EffortNow {
  /** The level that answers the next question. */
  readonly on: Effort;
  readonly usedUp: Readonly<Record<Effort, boolean>>;
  /** The free questions on Standard in a day. */
  readonly standardADay: number;
}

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
  if (quick === null) return null;
  const exchanges = [...chat.earlier, ...chat.exchanges];
  const { share, standardADay } = quick;
  const now = { chatId: chatSession().chatId(), exchanges, share, picked, effort };
  const wanted = nextEffort(now, { page, photo }).on;
  const other = wanted === 'quick' ? 'standard' : 'quick';
  const usedUp = { quick: !quick.open, standard: standardUsedUp };
  return { on: usedUp[wanted] && !usedUp[other] ? other : wanted, usedUp, standardADay };
}
