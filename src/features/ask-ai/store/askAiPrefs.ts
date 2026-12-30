import { create } from 'zustand';
import { isAppDataCleared } from '@/core/storage/dataCleared';

// Always: on this device, in localStorage. For this chat: per tab, in
// sessionStorage, like the chat itself, and gone with New chat.
const ALWAYS_KEY = 'gridfinity:ask-ai-reads-always';
const CHAT_KEY = 'gridfinity:ask-ai-reads-chat';
const APPLIED_KEY = 'gridfinity:ask-ai-applied-once';
// A yes under 'gridfinity:ask-ai-photos' was to a notice that sent a photo with one question only.
const PHOTOS_KEY = 'gridfinity:ask-ai-photos-chat';
const PLAN_OPENED_KEY = 'gridfinity:ask-ai-plan-opened-once';
const EFFORT_KEY = 'gridfinity:ask-ai-effort';
const CHAT_EFFORT_KEY = 'gridfinity:ask-ai-effort-chat';
const QUICK_FREE_KEY = 'gridfinity:ask-ai-quick-free-until';

/** A level with free questions, which the reader can pick for each new chat. */
export type FreeEffort = 'quick' | 'standard';
/** The level of the model, as the Effort menu names it. Only credits pay for Deep. */
export type Effort = FreeEffort | 'deep';

/** The level of a chat, and how the chat got its first one. */
export interface ChatEffort {
  readonly on: Effort;
  /** `picked`: the reader chose it before the first question. Absent for a chat that was opened again. */
  readonly start?: FreeEffort | 'picked';
}

function readText(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key);
  } catch {
    return null;
  }
}

const read = (store: () => Storage, key: string): boolean => readText(store, key) === '1';

function writeText(store: () => Storage, key: string, text: string | null): void {
  if (isAppDataCleared()) return;
  try {
    if (text !== null) store().setItem(key, text);
    else store().removeItem(key);
  } catch {
    // A blocked store keeps the choice for this page only.
  }
}

const write = (store: () => Storage, key: string, on: boolean): void =>
  writeText(store, key, on ? '1' : null);

const local = (): Storage => globalThis.localStorage;
const session = (): Storage => globalThis.sessionStorage;

const isFree = (value: unknown): value is FreeEffort => value === 'quick' || value === 'standard';

function readPicked(): FreeEffort | null {
  const value = readText(local, EFFORT_KEY);
  return isFree(value) ? value : null;
}

function readQuickFree(): number | null {
  const until = Number(readText(local, QUICK_FREE_KEY) ?? Number.NaN);
  return Number.isFinite(until) ? until : null;
}

function readChatEffort(): ChatEffort | null {
  const [on, start] = (readText(session, CHAT_EFFORT_KEY) ?? '').split(' ');
  if (!isFree(on) && on !== 'deep') return null;
  return isFree(start) || start === 'picked' ? { on, start } : { on };
}

interface AskAiPrefs {
  /** Reads of the reader's data go without a card, on this device. */
  readonly readsAlways: boolean;
  /** Reads go without a card for the rest of this chat. */
  readonly readsChat: boolean;
  /** The reader applied a change once, so the change card no longer explains Apply. */
  readonly appliedOnce: boolean;
  /** The reader agreed once, on this device, that photos go to Ask AI with the questions of their chat. */
  readonly photosAllowed: boolean;
  /** The reader opened a plan once, so the plan card no longer explains the preview. */
  readonly openedPlanOnce: boolean;
  /** The level that the reader picked on this device, for each new chat. */
  readonly picked: FreeEffort | null;
  /** The level of this chat, from its first question on. */
  readonly effort: ChatEffort | null;
  /**
   * Until then, in epoch ms, Quick answers in place of Standard when Standard would use credits.
   * It holds for each chat on this device, and it leaves the level of the chat as it is.
   */
  readonly quickFreeUntil: number | null;
  readonly allowReadsForChat: () => void;
  readonly allowReadsAlways: () => void;
  /** Back to a card for each read. */
  readonly askBeforeReads: () => void;
  /** A new chat asks again, unless the reader chose Always allow. */
  readonly newChat: () => void;
  readonly markApplied: () => void;
  readonly allowPhotos: () => void;
  readonly markPlanOpened: () => void;
  /** Deep holds for this chat only, so that no new chat uses credits without a new choice. */
  readonly pickEffort: (on: Effort) => void;
  readonly setChatEffort: (effort: ChatEffort) => void;
  readonly takeQuickFree: (until: number) => void;
}

export const useAskAiPrefs = create<AskAiPrefs>()((set, get) => ({
  readsAlways: read(local, ALWAYS_KEY),
  readsChat: read(session, CHAT_KEY),
  appliedOnce: read(local, APPLIED_KEY),
  photosAllowed: read(local, PHOTOS_KEY),
  openedPlanOnce: read(local, PLAN_OPENED_KEY),
  picked: readPicked(),
  effort: readChatEffort(),
  quickFreeUntil: readQuickFree(),
  allowReadsForChat: () => {
    write(session, CHAT_KEY, true);
    set({ readsChat: true });
  },
  allowReadsAlways: () => {
    write(local, ALWAYS_KEY, true);
    set({ readsAlways: true });
  },
  askBeforeReads: () => {
    write(local, ALWAYS_KEY, false);
    write(session, CHAT_KEY, false);
    set({ readsAlways: false, readsChat: false });
  },
  newChat: () => {
    write(session, CHAT_KEY, false);
    writeText(session, CHAT_EFFORT_KEY, null);
    set({ readsChat: false, effort: null });
  },
  markApplied: () => {
    write(local, APPLIED_KEY, true);
    set({ appliedOnce: true });
  },
  allowPhotos: () => {
    write(local, PHOTOS_KEY, true);
    set({ photosAllowed: true });
  },
  markPlanOpened: () => {
    write(local, PLAN_OPENED_KEY, true);
    set({ openedPlanOnce: true });
  },
  pickEffort: (on) => {
    if (on !== 'deep') {
      writeText(local, EFFORT_KEY, on);
      set({ picked: on });
    }
    writeText(local, QUICK_FREE_KEY, null);
    set({ quickFreeUntil: null });
    get().setChatEffort({ on, start: get().effort?.start ?? 'picked' });
  },
  setChatEffort: (effort) => {
    writeText(session, CHAT_EFFORT_KEY, [effort.on, effort.start ?? ''].join(' ').trim());
    set({ effort });
  },
  takeQuickFree: (until) => {
    writeText(local, QUICK_FREE_KEY, String(until));
    set({ quickFreeUntil: until });
  },
}));

// Always allow holds for the whole browser, so another tab's choice, or a
// cleared store, reaches this tab too. For this chat stays with this tab.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    const keys = [ALWAYS_KEY, APPLIED_KEY, PHOTOS_KEY, PLAN_OPENED_KEY, EFFORT_KEY, QUICK_FREE_KEY];
    if (event.key !== null && !keys.includes(event.key)) return;
    useAskAiPrefs.setState({
      readsAlways: read(local, ALWAYS_KEY),
      appliedOnce: read(local, APPLIED_KEY),
      photosAllowed: read(local, PHOTOS_KEY),
      openedPlanOnce: read(local, PLAN_OPENED_KEY),
      picked: readPicked(),
      quickFreeUntil: readQuickFree(),
    });
  });
}

/** Reads may go without a card. */
export const readsAllowed = (prefs: Pick<AskAiPrefs, 'readsAlways' | 'readsChat'>): boolean =>
  prefs.readsAlways || prefs.readsChat;
