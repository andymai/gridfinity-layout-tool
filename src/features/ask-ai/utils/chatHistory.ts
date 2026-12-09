import type { IDBPDatabase } from 'idb';
import { parseConversation } from '@/agent/client/history';
import type { Conversation } from '@/agent/client/history';
import { createDbAccessor } from '@/core/storage/backends/openSingleton';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import { ASK_AI_HISTORY_DB_NAME } from '@/core/storage/storageKeys';

const CHATS = 'chats';
const BODIES = 'bodies';
const MAX_TITLE_CHARS = 120;

/** One chat in the history list. Its questions and answers stay in their own store until it opens. */
export interface SavedChat {
  /** The chat's session id. */
  readonly id: string;
  /** The chat's first question, on one line. */
  readonly title: string;
  readonly updatedAt: number;
  /** The size of the chat's JSON in UTF-8. */
  readonly bytes: number;
}

export interface HistoryLimits {
  readonly chats: number;
  /** For all chats together. */
  readonly bytes: number;
}

export const HISTORY_LIMITS: HistoryLimits = { chats: 20, bytes: 8 * 1024 * 1024 };

const historyDb = createDbAccessor({
  name: ASK_AI_HISTORY_DB_NAME,
  version: 1,
  upgrade(db) {
    db.createObjectStore(CHATS, { keyPath: 'id' });
    db.createObjectStore(BODIES);
  },
  onUnavailable: () => null,
  // "Clear all data" deletes this database by name and reloads the page.
  closeOnVersionChange: true,
});

// Two saves in one millisecond still have an order.
let lastTime = 0;
function nextTime(): number {
  const now = Date.now();
  lastTime = now > lastTime ? now : lastTime + 1;
  return lastTime;
}

const newestFirst = (a: SavedChat, b: SavedChat): number => b.updatedAt - a.updatedAt;

function titleOf(conversation: Conversation): string | null {
  const first = conversation.earlier?.at(0) ?? conversation.turns.at(0);
  return first ? first.question.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_CHARS) : null;
}

async function write(
  db: IDBPDatabase,
  conversation: Conversation,
  limits: HistoryLimits
): Promise<void> {
  const id = conversation.sessionId;
  const title = titleOf(conversation);
  const body = JSON.stringify(conversation);
  const bytes = new TextEncoder().encode(body).byteLength;
  const tx = db.transaction([CHATS, BODIES], 'readwrite');
  const chats = tx.objectStore(CHATS);
  const bodies = tx.objectStore(BODIES);
  if (title === null || bytes > limits.bytes) {
    await chats.delete(id);
    await bodies.delete(id);
  } else {
    const chat: SavedChat = { id, title, updatedAt: nextTime(), bytes };
    await chats.put(chat);
    await bodies.put(body, id);
  }
  const saved = ((await chats.getAll()) as SavedChat[]).sort(newestFirst);
  let total = 0;
  for (const [index, chat] of saved.entries()) {
    total += chat.bytes;
    if (index < limits.chats && total <= limits.bytes) continue;
    await chats.delete(chat.id);
    await bodies.delete(chat.id);
  }
  await tx.done;
}

/**
 * Saves the chat as the newest one, then drops the oldest chats past the
 * limits. A chat with no question, or one larger than the byte limit, leaves
 * the history.
 */
export async function saveChat(
  conversation: Conversation,
  limits: HistoryLimits = HISTORY_LIMITS
): Promise<void> {
  if (isAppDataCleared()) return;
  try {
    await historyDb.run((db) =>
      // Again here: the open, or a second run on a new connection, can end after the clear.
      db && !isAppDataCleared() ? write(db, conversation, limits) : Promise.resolve()
    );
  } catch {
    // A full or blocked database keeps the chat for its tab only.
  }
}

/** The saved chats, newest first. */
export async function listChats(): Promise<SavedChat[]> {
  try {
    const db = await historyDb.get();
    return db ? ((await db.getAll(CHATS)) as SavedChat[]).sort(newestFirst) : [];
  } catch {
    return [];
  }
}

/** A saved chat, or null when the history does not hold it or its JSON is no chat. */
export async function loadChat(id: string): Promise<Conversation | null> {
  try {
    const db = await historyDb.get();
    const body: unknown = db ? await db.get(BODIES, id) : undefined;
    return typeof body === 'string' ? parseConversation(JSON.parse(body) as unknown) : null;
  } catch {
    return null;
  }
}
