import { create } from 'zustand';

// Always: on this device, in localStorage. For this chat: per tab, in
// sessionStorage, like the chat itself, and gone with New chat.
const ALWAYS_KEY = 'gridfinity:ask-ai-reads-always';
const CHAT_KEY = 'gridfinity:ask-ai-reads-chat';
const APPLIED_KEY = 'gridfinity:ask-ai-applied-once';

function read(store: () => Storage, key: string): boolean {
  try {
    return store().getItem(key) === '1';
  } catch {
    return false;
  }
}

function write(store: () => Storage, key: string, on: boolean): void {
  try {
    if (on) store().setItem(key, '1');
    else store().removeItem(key);
  } catch {
    // A blocked store keeps the choice for this page only.
  }
}

const local = (): Storage => globalThis.localStorage;
const session = (): Storage => globalThis.sessionStorage;

interface AskAiPrefs {
  /** Reads of the reader's data go without a card, on this device. */
  readonly readsAlways: boolean;
  /** Reads go without a card for the rest of this chat. */
  readonly readsChat: boolean;
  /** The reader applied a change once, so the change card no longer explains Apply. */
  readonly appliedOnce: boolean;
  readonly allowReadsForChat: () => void;
  readonly allowReadsAlways: () => void;
  /** Back to a card for each read. */
  readonly askBeforeReads: () => void;
  /** A new chat asks again, unless the reader chose Always allow. */
  readonly newChat: () => void;
  readonly markApplied: () => void;
}

export const useAskAiPrefs = create<AskAiPrefs>()((set) => ({
  readsAlways: read(local, ALWAYS_KEY),
  readsChat: read(session, CHAT_KEY),
  appliedOnce: read(local, APPLIED_KEY),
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
    set({ readsChat: false });
  },
  markApplied: () => {
    write(local, APPLIED_KEY, true);
    set({ appliedOnce: true });
  },
}));

/** Reads may go without a card. */
export const readsAllowed = (prefs: Pick<AskAiPrefs, 'readsAlways' | 'readsChat'>): boolean =>
  prefs.readsAlways || prefs.readsChat;
