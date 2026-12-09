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
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly bytes: number;
}

export interface HistoryLimits {
  readonly chats: number;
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

const listeners = new Set<() => void>();

/** Calls the listener after each change that this page makes to the history. */
export function subscribeHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function changed(): void {
  for (const listener of listeners) listener();
}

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

export async function saveChat(
  conversation: Conversation,
  limits: HistoryLimits = HISTORY_LIMITS
): Promise<void> {
  if (isAppDataCleared()) return;
  try {
    const wrote = await historyDb.run(async (db) => {
      // Again here: the open, or a second run on a new connection, can end after the clear.
      if (!db || isAppDataCleared()) return false;
      await write(db, conversation, limits);
      return true;
    });
    if (wrote) changed();
  } catch {
    // A full or blocked database keeps the chat for its tab only.
  }
}

async function remove(id: string | null): Promise<boolean> {
  try {
    const removed = await historyDb.run(async (db) => {
      if (!db) return false;
      const tx = db.transaction([CHATS, BODIES], 'readwrite');
      for (const name of [CHATS, BODIES]) {
        const store = tx.objectStore(name);
        await (id === null ? store.clear() : store.delete(id));
      }
      await tx.done;
      return true;
    });
    if (removed) changed();
    return removed;
  } catch {
    return false;
  }
}

export const deleteChat = (id: string): Promise<boolean> => remove(id);

export const clearChats = (): Promise<boolean> => remove(null);

export async function listChats(): Promise<SavedChat[]> {
  try {
    const db = await historyDb.get();
    return db ? ((await db.getAll(CHATS)) as SavedChat[]).sort(newestFirst) : [];
  } catch {
    return [];
  }
}

export async function loadChat(id: string): Promise<Conversation | null> {
  try {
    const db = await historyDb.get();
    const body: unknown = db ? await db.get(BODIES, id) : undefined;
    return typeof body === 'string' ? parseConversation(JSON.parse(body) as unknown) : null;
  } catch {
    return null;
  }
}
