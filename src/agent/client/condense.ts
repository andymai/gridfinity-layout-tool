import { isLive, sendable } from './exchange';
import { isSummary, sizeOf } from './history';
import type { Condensed, Conversation } from './history';
import type { Exchange } from './sessionTypes';

/** The server's KEEP_TURNS: compaction keeps these questions and answers word for word. */
export const KEEP_TURNS = 4;
/** Past this fill the session condenses the chat before it sends the next question. */
export const AUTO_COMPACT_FILL = 0.9;

/** The chat's summary as the server signed it, for a request body. */
export function summaryField(chat: Conversation): Record<string, unknown> {
  if (!chat.summary) return {};
  const { text, keeps, signature } = chat.summary;
  return { summary: { text, keeps, signature } };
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

export function condensedOf(body: unknown): Condensed | null {
  if (typeof body !== 'object' || body === null) return null;
  const { summary, size } = body as Record<string, unknown>;
  return isSummary(summary) ? { summary, size: sizeOf(size) } : null;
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
