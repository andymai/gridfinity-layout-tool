import type { IDBPDatabase } from 'idb';
import { parseConversation } from '@/agent/client/history';
import type { Conversation } from '@/agent/client/history';
import { createDbAccessor } from '@/core/storage/backends/openSingleton';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import { ASK_AI_HISTORY_DB_NAME } from '@/core/storage/storageKeys';
import { generateUUID } from '@/shared/utils/uuid';

const CHATS = 'chats';
const BODIES = 'bodies';
const MAX_TITLE_CHARS = 120;

/** One chat in the history list. Its questions and answers stay in their own store until it opens. */
export interface SavedChat {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly bytes: number;
  /**
   * Asked: the one request for a title went out, and the title is still the
   * first question. Named: the title is the model's, and a save keeps it.
   */
  readonly naming?: 'asked' | 'named';
}

/**
 * Where a tab keeps its chat in the history: the entry, and the entry's time
 * when the tab last read or wrote it. Zero: the entry was not there.
 */
export interface ChatPlace {
  readonly id: string;
  readonly updatedAt: number;
}

export interface LoadedChat {
  readonly conversation: Conversation;
  readonly place: ChatPlace;
}

export interface HistoryLimits {
  readonly chats: number;
  readonly bytes: number;
}

export interface SaveOptions {
  /** Without it the chat goes to the entry of its own id, whatever that entry holds. */
  readonly place?: ChatPlace;
  readonly limits?: HistoryLimits;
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

// A save is the newest entry, also from a tab whose clock is behind: the limit
// drops the oldest entries, and a later time tells another tab that the entry changed.
let lastTime = 0;
function timeAfter(newest: number): number {
  lastTime = Math.max(Date.now(), lastTime + 1, newest + 1);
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
  { place, limits = HISTORY_LIMITS }: SaveOptions
): Promise<ChatPlace> {
  const title = titleOf(conversation);
  const body = JSON.stringify(conversation);
  const bytes = new TextEncoder().encode(body).byteLength;
  const tx = db.transaction([CHATS, BODIES], 'readwrite');
  const chats = tx.objectStore(CHATS);
  const bodies = tx.objectStore(BODIES);
  const before = (await chats.getAll()) as SavedChat[];
  let id = place?.id ?? conversation.sessionId;
  const stored = before.find((chat) => chat.id === id);
  // Another tab went on with this chat after this tab last read it. A chat is
  // one signed chain, so the two lines cannot merge: each keeps its own entry.
  if (place !== undefined && stored !== undefined && stored.updatedAt !== place.updatedAt) {
    id = generateUUID();
  }
  let updatedAt = 0;
  if (title === null || bytes > limits.bytes) {
    await chats.delete(id);
    await bodies.delete(id);
  } else {
    updatedAt = timeAfter(Math.max(0, ...before.map((chat) => chat.updatedAt)));
    const chat: SavedChat = {
      id,
      // A new entry is the other line of the stored chat: the same first question, so the same title.
      title: stored?.naming === 'named' ? stored.title : title,
      updatedAt,
      bytes,
      ...(stored?.naming === undefined ? {} : { naming: stored.naming }),
    };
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
  return { id, updatedAt };
}

/** Where the chat is after the write. Null when no write ran. */
export async function saveChat(
  conversation: Conversation,
  options: SaveOptions = {}
): Promise<ChatPlace | null> {
  if (isAppDataCleared()) return null;
  try {
    const place = await historyDb.run(async (db) => {
      // Again here: the open, or a second run on a new connection, can end after the clear.
      if (!db || isAppDataCleared()) return null;
      return write(db, conversation, options);
    });
    if (place) changed();
    return place;
  } catch {
    // A full or blocked database keeps the chat for its tab only.
    return null;
  }
}

async function update(id: string, change: (chat: SavedChat) => SavedChat | null): Promise<boolean> {
  if (isAppDataCleared()) return false;
  try {
    return await historyDb.run(async (db) => {
      if (!db || isAppDataCleared()) return false;
      const tx = db.transaction(CHATS, 'readwrite');
      const before = (await tx.store.get(id)) as SavedChat | undefined;
      const next = before ? change(before) : null;
      if (next) await tx.store.put(next);
      await tx.done;
      return next !== null;
    });
  } catch {
    return false;
  }
}

/** True one time for a saved chat, in one tab: that caller may ask for its title. */
export const claimTitle = (id: string): Promise<boolean> =>
  update(id, (chat) => (chat.naming === undefined ? { ...chat, naming: 'asked' } : null));

/**
 * Gives a saved chat the model's title. The time of the entry stays, so the
 * chat keeps its place in the list and each tab keeps its place in the entry.
 */
export async function renameChat(id: string, title: string): Promise<void> {
  const name = title.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_CHARS);
  if (name === '') return;
  if (await update(id, (chat) => ({ ...chat, title: name, naming: 'named' }))) changed();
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

export async function loadChat(id: string): Promise<LoadedChat | null> {
  try {
    // One transaction, so the time is that of the questions and answers that come with it.
    const [chat, body] = await historyDb.run(async (db) => {
      if (!db) return [undefined, undefined];
      const tx = db.transaction([CHATS, BODIES], 'readonly');
      const read = await Promise.all([
        tx.objectStore(CHATS).get(id) as Promise<SavedChat | undefined>,
        tx.objectStore(BODIES).get(id) as Promise<unknown>,
      ]);
      await tx.done;
      return read;
    });
    const conversation =
      typeof body === 'string' ? parseConversation(JSON.parse(body) as unknown) : null;
    return chat && conversation ? { conversation, place: { id, updatedAt: chat.updatedAt } } : null;
  } catch {
    return null;
  }
}
