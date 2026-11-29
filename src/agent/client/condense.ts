import { isLive, sendable } from './exchange';
import { isSummary, isTurn, sizeOf } from './history';
import type { ChatSize, Condensed, Conversation } from './history';
import type { Exchange, SessionState } from './sessionTypes';

/** The server's KEEP_TURNS: compaction keeps these questions and answers word for word. */
export const KEEP_TURNS = 4;
/** The server's MAX_CHAT_TURNS: a request may send no more turns than this. */
export const MAX_CHAT_TURNS = 60;
/** Past this fill the session condenses the chat before it sends the next question. */
export const AUTO_COMPACT_FILL = 0.9;

/** The chat's summary as the server signed it, for a request body. */
export function summaryField(chat: Conversation): Record<string, unknown> {
  if (!chat.summary) return {};
  const { text, tokens, signature } = chat.summary;
  return { summary: { text, ...(tokens === undefined ? {} : { tokens }), signature } };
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

/**
 * The chat has turns to condense, and nothing waits on its chain as it is: a
 * request that waits for the reader, or a saved envelope that Retry sends,
 * signed the chain's head.
 */
export function compactable(
  turns: number,
  exchanges: readonly Exchange[],
  retryable: (id: number) => boolean
): boolean {
  const last = exchanges.at(-1);
  return (
    turns > KEEP_TURNS &&
    !exchanges.some((item) => item.status === 'asking') &&
    !(last !== undefined && retryable(last.id))
  );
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
 * reader, stays in the chat.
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
      moved.push(item);
      if (item.stored) condensedSoFar++;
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
