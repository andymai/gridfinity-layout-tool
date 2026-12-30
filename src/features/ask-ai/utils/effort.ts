import { lastSent } from '@/agent/client/exchange';
import type { AnswerLevel, AskLevel, Exchange } from '@/agent/client/sessionTypes';
import { useAskAiPrefs } from '../store/askAiPrefs';
import type { ChatEffort, Effort } from '../store/askAiPrefs';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';

const CUTOUT_EDITOR = 'app/designer/cutouts';

/** The level that a new chat starts on: the same one each time for a chat, and Quick for `share` percent of them. */
export const startEffort = (chatId: string, share: number): Effort =>
  Number.parseInt(chatId.slice(0, 8), 16) % 100 < share ? 'quick' : 'standard';

export interface ChatNow {
  readonly chatId: string;
  readonly exchanges: readonly Exchange[];
  /** The percent of new chats that start on Quick. */
  readonly share: number;
  /** The level that the reader picked on this device. */
  readonly picked: Effort | null;
  /** The level that the chat has already. */
  readonly effort: ChatEffort | null;
}

/**
 * The level for the next question. The chat keeps it, so it changes only for a
 * reason: a photo and the cutout editor need Standard, unless the reader picked.
 */
export function nextEffort(chat: ChatNow, asked: Pick<Exchange, 'page' | 'photo'>): ChatEffort {
  const effort = chat.effort ?? firstEffort(chat);
  const exact = asked.photo !== undefined || asked.page.startsWith(CUTOUT_EDITOR);
  return exact && chat.picked === null ? { ...effort, on: 'standard' } : effort;
}

function firstEffort({ chatId, exchanges, share, picked }: ChatNow): ChatEffort {
  const last = lastSent(exchanges);
  // An opened chat goes on as it ended. One from before levels had Standard.
  if (last !== undefined) return { on: last.level?.on ?? 'standard' };
  if (picked !== null) return { on: picked, start: 'picked' };
  const start = startEffort(chatId, share);
  return { on: start, start };
}

/** The level that a question asks for. Null while the server has no levels. */
export function levelToAsk(
  asked: Pick<Exchange, 'page' | 'photo'>,
  moreEffort: boolean,
  chat: Pick<ChatNow, 'chatId' | 'exchanges'>
): AskLevel | null {
  const { quick } = useAskAiStore.getState();
  if (quick === null) return null;
  const { picked, effort, setChatEffort } = useAskAiPrefs.getState();
  const next = nextEffort({ ...chat, share: quick.share, picked, effort }, asked);
  setChatEffort(next);
  const start = next.start === undefined ? {} : { start: next.start };
  return moreEffort ? { level: 'standard', stepUp: true, ...start } : { level: next.on, ...start };
}

/** After Standard took over, the chat stays there. An answer that the status did not expect reads it again. */
export function noteAnswered(asked: AskLevel, { on, stepUp }: AnswerLevel): void {
  // After a failure of the small model the chat stays where it was.
  if (stepUp !== undefined && stepUp !== 'failed') {
    const start = asked.start === undefined ? {} : { start: asked.start };
    useAskAiPrefs.getState().setChatEffort({ on: 'standard', ...start });
  }
  const { quick, resting } = useAskAiStore.getState();
  const closed = on === 'quick' ? quick?.open === false : resting;
  if (closed || (stepUp === undefined && on !== asked.level)) void refreshAskAiStatus();
}

/** How the chat of a proposed change started, and the level that proposed it. */
export interface ChangeEffort {
  readonly started?: Effort | 'picked';
  readonly level?: Effort;
}

export function effortOfCall(
  exchanges: readonly Exchange[],
  callId: string | undefined
): ChangeEffort {
  const from = exchanges.findLast(({ steps }) => steps.some(({ id }) => id === callId));
  return {
    ...(from?.asked?.start === undefined ? {} : { started: from.asked.start }),
    ...(from?.level === undefined ? {} : { level: from.level.on }),
  };
}
