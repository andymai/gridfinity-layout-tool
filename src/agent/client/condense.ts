import { isLive, photoField, sendable } from './exchange';
import { levelFields } from './level';
import { isSummary, isTurn, sizeOf } from './history';
import type { ChatSize, Condensed, Conversation } from './history';
import type { AskLevel, Exchange, SessionState } from './sessionTypes';

/** The server's KEEP_TURNS: compaction keeps these questions and answers word for word. */
export const KEEP_TURNS = 4;
/** Past this fill the session condenses the chat before it sends the next question. */
const AUTO_COMPACT_FILL = 0.9;
/** Deep costs the most to read a long chat, for the same price, so its chats condense sooner. */
const DEEP_COMPACT_FILL = 2 / 3;
/**
 * At this many turns the session condenses the chat too: short turns can
 * reach the server's cap of 60 turns far below the token budget.
 */
const AUTO_COMPACT_TURNS = 40;

/** Whether the chat condenses before its next question goes. */
export const condensesFirst = (
  turns: number,
  fill: number | null,
  level: AskLevel['level'] | undefined
): boolean =>
  (fill ?? 0) > (level === 'deep' ? DEEP_COMPACT_FILL : AUTO_COMPACT_FILL) ||
  turns >= AUTO_COMPACT_TURNS;
/** The server's MAX_FOCUS_CHARS: the longest focus that a compaction sends. */
const MAX_FOCUS_CHARS = 200;

/** The chat's summary as the server signed it, for a request body. */
function summaryField(chat: Conversation): Record<string, unknown> {
  if (!chat.summary) return {};
  const { text, tokens, signature } = chat.summary;
  return { summary: { text, ...(tokens === undefined ? {} : { tokens }), signature } };
}

/** The chat as each request about it sends it. */
export const chatFields = (chat: Conversation) => ({
  sessionId: chat.sessionId,
  ...summaryField(chat),
  turns: sendable(chat.turns),
});

/** A question with the chat before it, as the ask request sends them. */
export const askFields = (chat: Conversation, asked: Exchange, locale: string) => ({
  op: 'ask',
  ...chatFields(chat),
  question: asked.question,
  page: asked.page,
  locale,
  ...(asked.command === undefined ? {} : { command: asked.command }),
  ...photoField(asked.photo),
  ...(asked.read === undefined ? {} : { read: asked.read }),
  ...levelFields(asked.asked),
});

/** The chat for a compaction, which can keep a focus. */
export function compactFields(chat: Conversation, focus: string | undefined) {
  const wanted = focus?.trim().slice(0, MAX_FOCUS_CHARS);
  return { op: 'compact', ...chatFields(chat), ...(wanted ? { focus: wanted } : {}) };
}

const encoder = new TextEncoder();

/**
 * How full the chat is, from 0 to 1, by the nearer of its two limits: the
 * server's token count against its budget, and the bytes of the turns that
 * the next request sends against the body cap. Null before the first count.
 */
export function chatFill(chat: Conversation): number | null {
  if (!chat.size) return null;
  const body = encoder.encode(
    JSON.stringify({ ...summaryField(chat), turns: sendable(chat.turns) })
  ).length;
  return Math.max(chat.size.used / chat.size.budget, body / chat.size.bodyLimit);
}

/** The size that a done event reports. A turn that stopped at the budget leaves the chat full. */
export function reportedSize(value: unknown, overBudget: boolean): ChatSize | null {
  const size = sizeOf(value);
  return size && overBudget ? { ...size, used: Math.max(size.used, size.budget) } : size;
}

export function condensedOf(body: unknown): Condensed | null {
  if (typeof body !== 'object' || body === null) return null;
  const { summary, turns, size } = body as Record<string, unknown>;
  if (!isSummary(summary) || !Array.isArray(turns) || !turns.every(isTurn)) return null;
  return { summary, turns, size: sizeOf(size) };
}

/**
 * The exchanges that the summary now stands for, which move behind the
 * divider, and the rest. A live exchange, or a request that waits for the
 * reader, stays in the chat. So does a passed change, whose turn no longer
 * counts among the kept ones.
 */
export function splitEarlier(
  exchanges: readonly Exchange[],
  count: number
): { moved: Exchange[]; live: Exchange[] } {
  const moved: Exchange[] = [];
  const live: Exchange[] = [];
  let condensedSoFar = 0;
  for (const item of exchanges) {
    if (condensedSoFar < count && !isLive(item) && item.status !== 'asking') {
      if (item.stored) condensedSoFar++;
      if (item.passed) {
        item.stored = false;
        live.push(item);
      } else moved.push(item);
    } else {
      live.push(item);
    }
  }
  return { moved, live };
}

/** Moves the exchanges that the summary stands for behind the divider. */
export function moveEarlier(state: SessionState, count: number): void {
  const { moved, live } = splitEarlier(state.exchanges, count);
  state.earlier = [...state.earlier, ...moved];
  state.exchanges = live;
}

// A chat of a few huge turns condenses too: past half of the budget the server keeps fewer of them.
export const canCondense = (turns: number, fill: number | null): boolean =>
  turns > KEEP_TURNS || (turns > 0 && (fill ?? 0) > DEEP_COMPACT_FILL);
