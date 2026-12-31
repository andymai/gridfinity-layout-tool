import { lastSent } from '@/agent/client/exchange';
import type { AnswerLevel, AskLevel, Exchange } from '@/agent/client/sessionTypes';
import { CREDIT_PRICES } from '@/agent/contract/credits';
import { isSupporter } from '@/shared/supporter';
import { useAskAiPrefs } from '../store/askAiPrefs';
import type { ChatEffort, Effort, FreeEffort } from '../store/askAiPrefs';
import { refreshAskAiStatus, useAskAiStore } from '../store/askAiStore';
import type { CreditStatus } from '../store/askAiStore';
import { noteAfterLimit } from './limitEvents';

const CUTOUT_EDITOR = 'app/designer/cutouts';

/** The level that a new chat starts on: the same one each time for a chat, and Quick for `share` percent of them. */
export const startEffort = (chatId: string, share: number): FreeEffort =>
  Number.parseInt(chatId.slice(0, 8), 16) % 100 < share ? 'quick' : 'standard';

export interface ChatNow {
  readonly chatId: string;
  readonly exchanges: readonly Exchange[];
  /** The percent of new chats that start on Quick. */
  readonly share: number;
  /** The level that the reader picked on this device. */
  readonly picked: FreeEffort | null;
  /** The level that the chat has already. */
  readonly effort: ChatEffort | null;
}

/**
 * The level for the next question. The chat keeps it, so it changes only for a
 * reason: a photo and the cutout editor need more than Quick, unless the reader picked it.
 */
export function nextEffort(chat: ChatNow, asked: Pick<Exchange, 'page' | 'photo'>): ChatEffort {
  const effort = chat.effort ?? firstEffort(chat);
  const exact = asked.photo !== undefined || asked.page.startsWith(CUTOUT_EDITOR);
  return exact && effort.on === 'quick' && chat.picked === null
    ? { ...effort, on: 'standard' }
    : effort;
}

function firstEffort({ chatId, exchanges, share, picked }: ChatNow): ChatEffort {
  const last = lastSent(exchanges);
  // An opened chat goes on as it ended. One from before levels had Standard, and
  // one whose last answer stood in for Deep is still on Deep.
  if (last !== undefined)
    return { on: last.level?.lowered?.from === 'deep' ? 'deep' : (last.level?.on ?? 'standard') };
  if (picked !== null) return { on: picked, start: 'picked' };
  const start = startEffort(chatId, share);
  return { on: start, start };
}

/** Which levels take a question now. */
export interface Open {
  readonly quick: boolean;
  /** Standard has a free question. */
  readonly standard: boolean;
  readonly credits: CreditStatus | null;
  /** The allowance of a Supporter pays for Deep. */
  readonly deep?: boolean;
}

export const canPay = (credits: CreditStatus | null, on: keyof typeof CREDIT_PRICES): boolean =>
  credits !== null && credits.open && credits.left >= CREDIT_PRICES[on];

/** Whether Deep takes a question now: the free one of the account, or one for credits. */
export const takesDeep = (credits: CreditStatus | null): boolean =>
  credits?.trial === 'now' || canPay(credits, 'deep');

/** Whether more credits help now. */
export const sells = (credits: CreditStatus | null): boolean =>
  credits !== null && credits.onSale && credits.open;

/** A level, and the credits that a question on it uses. */
export interface Priced {
  readonly on: Effort;
  readonly price: number;
}

/** The level that answers a reader who wants `wanted`: that one if it can, and else the nearest one. */
export function answering(wanted: Effort, open: Open): Priced {
  if (wanted === 'deep' && open.deep === true) return { on: 'deep', price: 0 };
  if (wanted === 'deep' && takesDeep(open.credits)) {
    return { on: 'deep', price: open.credits?.trial === 'now' ? 0 : CREDIT_PRICES.deep };
  }
  if (wanted === 'quick' && open.quick) return { on: 'quick', price: 0 };
  if (open.standard) return { on: 'standard', price: 0 };
  if (canPay(open.credits, 'standard')) return { on: 'standard', price: CREDIT_PRICES.standard };
  if (open.quick) return { on: 'quick', price: 0 };
  return { on: wanted === 'quick' ? 'quick' : 'standard', price: 0 };
}

let shown: Priced = { on: 'quick', price: 0 };

/** Keeps the level and the price that the panel shows, so that a question uses no credits that the reader did not see. */
export function showPriced(next: Priced): void {
  shown = next;
}

/** The count of the free questions shows from this one down. */
export const COUNTDOWN_FROM = 3;

/** Quick answered, and the panel had said that Standard would. */
export const quickStoodIn = ({ asked, level }: Pick<Exchange, 'asked' | 'level'>): boolean =>
  asked?.level === 'standard' && asked.told !== true && level?.on === 'quick';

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
  if (!moreEffort && shown.on !== 'deep') noteAfterLimit(shown.price > 0 ? 'credit' : 'quick');
  const start = next.start === undefined ? {} : { start: next.start };
  if (moreEffort) return { level: 'standard', stepUp: true, ...start };
  if (shown.price > 0) return { level: shown.on, credits: shown.price, ...start };
  // A Supporter asks for Deep also when the panel expects a lower level: the server knows the
  // allowance, and its answer says which level it used and why.
  if (next.on === 'deep') return { level: isSupporter() ? 'deep' : shown.on, ...start };
  const told = next.on === 'standard' && shown.on === 'quick';
  return { level: next.on, ...start, ...(told ? { told: true } : {}) };
}

/** After Standard took over, the chat stays there. An answer that the status did not expect reads it again. */
export function noteAnswered(asked: AskLevel, { on, stepUp }: AnswerLevel): void {
  // After a failure of the small model the chat stays where it was.
  if (stepUp !== undefined && stepUp !== 'failed') {
    const start = asked.start === undefined ? {} : { start: asked.start };
    useAskAiPrefs.getState().setChatEffort({ on: 'standard', ...start });
  }
  const { quick, resting } = useAskAiStore.getState();
  // The status after a paid answer is read when the answer ends.
  if (asked.credits !== undefined) return;
  const closed = on === 'quick' ? quick?.open === false : resting;
  if (closed || (stepUp === undefined && on !== asked.level)) void refreshAskAiStatus();
}

/** How the chat of a proposed change started, and the level that proposed it. */
export interface ChangeEffort {
  readonly started?: FreeEffort | 'picked';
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
