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
const CREDITS_KEY = 'gridfinity:ask-ai-credits-wanted';

function read(store: () => Storage, key: string): boolean {
  try {
    return store().getItem(key) === '1';
  } catch {
    return false;
  }
}

function write(store: () => Storage, key: string, on: boolean): void {
  if (isAppDataCleared()) return;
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
  /** The reader agreed once, on this device, that photos go to Ask AI with the questions of their chat. */
  readonly photosAllowed: boolean;
  /** The reader opened a plan once, so the plan card no longer explains the preview. */
  readonly openedPlanOnce: boolean;
  /** The reader pressed Buy on this device, so the app tells them here if credits launch. */
  readonly creditsWanted: boolean;
  readonly allowReadsForChat: () => void;
  readonly allowReadsAlways: () => void;
  /** Back to a card for each read. */
  readonly askBeforeReads: () => void;
  /** A new chat asks again, unless the reader chose Always allow. */
  readonly newChat: () => void;
  readonly markApplied: () => void;
  readonly allowPhotos: () => void;
  readonly markPlanOpened: () => void;
  readonly markCreditsWanted: () => void;
}

export const useAskAiPrefs = create<AskAiPrefs>()((set) => ({
  readsAlways: read(local, ALWAYS_KEY),
  readsChat: read(session, CHAT_KEY),
  appliedOnce: read(local, APPLIED_KEY),
  photosAllowed: read(local, PHOTOS_KEY),
  openedPlanOnce: read(local, PLAN_OPENED_KEY),
  creditsWanted: read(local, CREDITS_KEY),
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
  allowPhotos: () => {
    write(local, PHOTOS_KEY, true);
    set({ photosAllowed: true });
  },
  markPlanOpened: () => {
    write(local, PLAN_OPENED_KEY, true);
    set({ openedPlanOnce: true });
  },
  markCreditsWanted: () => {
    write(local, CREDITS_KEY, true);
    set({ creditsWanted: true });
  },
}));

// Always allow holds for the whole browser, so another tab's choice, or a
// cleared store, reaches this tab too. For this chat stays with this tab.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    const keys = [ALWAYS_KEY, APPLIED_KEY, PHOTOS_KEY, PLAN_OPENED_KEY, CREDITS_KEY];
    if (event.key !== null && !keys.includes(event.key)) return;
    useAskAiPrefs.setState({
      readsAlways: read(local, ALWAYS_KEY),
      appliedOnce: read(local, APPLIED_KEY),
      photosAllowed: read(local, PHOTOS_KEY),
      openedPlanOnce: read(local, PLAN_OPENED_KEY),
      creditsWanted: read(local, CREDITS_KEY),
    });
  });
}

/** Reads may go without a card. */
export const readsAllowed = (prefs: Pick<AskAiPrefs, 'readsAlways' | 'readsChat'>): boolean =>
  prefs.readsAlways || prefs.readsChat;
