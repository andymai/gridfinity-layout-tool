import type { Conversation } from '@/agent/client/history';
import { isAppDataCleared } from '@/core/storage/dataCleared';

import { saveChat } from './chatHistory';
import type { ChatPlace } from './chatHistory';

// Kept per tab like the chat, so a reload still knows which entry the chat is in.
const PLACES_KEY = 'gridfinity:ask-ai-places';
// The tab shows one chat. The others are chats that it left while a save was still on its way.
const KEPT_PLACES = 6;

function isPlace(value: unknown): value is ChatPlace {
  if (typeof value !== 'object' || value === null) return false;
  const { id, updatedAt } = value as Record<string, unknown>;
  return typeof id === 'string' && typeof updatedAt === 'number' && Number.isFinite(updatedAt);
}

function storedPlaces(): [string, ChatPlace][] {
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(PLACES_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored.filter(
      (pair): pair is [string, ChatPlace] =>
        Array.isArray(pair) && typeof pair[0] === 'string' && isPlace(pair[1])
    );
  } catch {
    return [];
  }
}

let places: Map<string, ChatPlace> | null = null;

function held(): Map<string, ChatPlace> {
  places ??= new Map(storedPlaces());
  return places;
}

/**
 * The history entry of a chat of this tab, by the chat's session id. Before
 * the tab saves or opens the chat, that is the entry of the chat's own id at
 * time zero, so an entry that a copy of the tab wrote there is another line.
 */
export function chatPlace(chatId: string): ChatPlace {
  return held().get(chatId) ?? { id: chatId, updatedAt: 0 };
}

export function setChatPlace(chatId: string, place: ChatPlace): void {
  const all = held();
  all.delete(chatId);
  all.set(chatId, place);
  for (const oldest of all.keys()) {
    if (all.size <= KEPT_PLACES) break;
    all.delete(oldest);
  }
  if (isAppDataCleared()) return;
  try {
    window.sessionStorage.setItem(PLACES_KEY, JSON.stringify([...all]));
  } catch {
    // A full or blocked store keeps the places for this page only.
  }
}

let saves: Promise<void> = Promise.resolve();

/**
 * Saves a chat of this tab to its entry, and gives the place of the chat after
 * the write: null when no write ran. The saves run one at a time, because each
 * one needs the place that the save before it left.
 */
export function keepChat(conversation: Conversation): Promise<ChatPlace | null> {
  const kept = saves.then(async () => {
    const chatId = conversation.sessionId;
    const place = await saveChat(conversation, { place: chatPlace(chatId) });
    if (place) setChatPlace(chatId, place);
    return place;
  });
  saves = kept.then(() => undefined);
  return kept;
}

/** Resolves when each save that this tab started is in the history. */
export const chatsKept = (): Promise<void> => saves;
