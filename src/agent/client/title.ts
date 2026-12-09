import { sendable } from './exchange';
import type { Conversation, StoredTurn } from './history';
import type { Door } from './sessionTypes';

const MAX_TITLE_CHARS = 120;

/**
 * The turn that the server names a chat from: the one that opens it. A chat
 * that condensed, or that started its chain again, sends no such turn.
 */
export function titleTurn(chat: Conversation): StoredTurn | null {
  if (chat.summary !== undefined || (chat.earlier?.length ?? 0) > 0) return null;
  return chat.turns.at(0) ?? null;
}

export interface TitleRequest {
  readonly endpoint: string;
  readonly door: Door;
  readonly chat: Conversation;
}

/** The server's title for the chat, as one plain line. Null when it gives none, for any reason. */
export async function requestTitle({ endpoint, door, chat }: TitleRequest): Promise<string | null> {
  const turn = titleTurn(chat);
  if (turn === null) return null;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        op: 'title',
        sessionId: chat.sessionId,
        turn: sendable([turn])[0],
        ...(door === 'app' ? { door } : {}),
      }),
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const title = (body as { title?: unknown } | null)?.title;
    if (typeof title !== 'string') return null;
    const line = title.replace(/\s+/g, ' ').trim();
    return line !== '' && line.length <= MAX_TITLE_CHARS ? line : null;
  } catch {
    return null;
  }
}
