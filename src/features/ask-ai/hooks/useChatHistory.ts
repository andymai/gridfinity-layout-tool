import { useEffect, useRef, useState } from 'react';
import type { Conversation } from '@/agent/client/history';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { chatSession } from '../utils/askAiChat';
import {
  clearChats,
  deleteChat,
  listChats,
  loadChat,
  subscribeHistory,
} from '../utils/chatHistory';
import type { SavedChat } from '../utils/chatHistory';
import { chatPlace, chatsKept, setChatPlace } from '../utils/chatPlace';

export interface ChatHistoryOptions {
  /** Puts a chat in the panel, or a new one with no argument, and resets what the panel holds for the chat that it leaves. */
  readonly show: (next?: Conversation) => void;
  readonly working: boolean;
  /** Runs when the menu closes with no control to give the focus back to. */
  readonly afterClose: () => void;
}

export interface ChatHistory {
  readonly chats: readonly SavedChat[];
  /** The entry of the chat in the panel. Another tab that went on with the same chat has its own. */
  readonly currentId: () => string;
  /** The title of the chat in the panel as the history holds it. Null before its first save. */
  readonly title: () => string | null;
  readonly menuOpen: boolean;
  readonly showMenu: () => boolean;
  readonly closeMenu: () => void;
  readonly open: (id: string) => Promise<void>;
  readonly remove: (id: string | null) => Promise<boolean>;
}

type Counter = { current: number };

const shownEntry = (): string => chatPlace(chatSession().chatId()).id;

async function read(
  counter: Counter,
  set: (list: readonly SavedChat[]) => void
): Promise<readonly SavedChat[]> {
  const mine = ++counter.current;
  const list = await listChats();
  // A read that a later one passed would put an old list back.
  if (mine === counter.current) set(list);
  return list;
}

export function useChatHistory({ show, working, afterClose }: ChatHistoryOptions): ChatHistory {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const [chats, setChats] = useState<readonly SavedChat[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const reads = useRef(0);
  const opens = useRef(0);
  const reload = (): Promise<readonly SavedChat[]> => read(reads, setChats);

  useEffect(() => {
    const counter = reads;
    const picks = opens;
    const refresh = (): void => void read(counter, setChats);
    refresh();
    const stop = subscribeHistory(refresh);
    // Another tab can change the history, and this page hears only its own changes.
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      stop();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      counter.current++;
      picks.current++;
    };
  }, []);

  if (working && menuOpen) setMenuOpen(false);

  return {
    chats,
    currentId: shownEntry,
    title: () => chats.find((saved) => saved.id === shownEntry())?.title ?? null,
    menuOpen,
    showMenu: () => {
      if (chats.length === 0 || working) return false;
      void reload();
      setMenuOpen(true);
      return true;
    },
    closeMenu: () => setMenuOpen(false),
    open: async (id) => {
      setMenuOpen(false);
      const session = chatSession();
      const before = session.chatId();
      const mine = ++opens.current;
      if (id === shownEntry() || session.busy()) {
        afterClose();
        return;
      }
      // A save of the chat that the panel leaves reads that chat's place, which an open can move.
      await chatsKept();
      const saved = await loadChat(id);
      // While this one loaded, the reader picked again, started a new chat, asked, or closed the panel.
      if (mine !== opens.current || session.chatId() !== before || session.busy()) return;
      if (saved === null) {
        addToast(t('askAi.history.openFailed'), 'error');
        void reload();
        return;
      }
      setChatPlace(saved.conversation.sessionId, saved.place);
      show(saved.conversation);
      afterClose();
    },
    remove: async (id) => {
      const session = chatSession();
      if (session.busy()) return false;
      // The chat in the panel would go back into the history with its next answer.
      if (id === null || id === shownEntry()) show();
      // A save that still waits would put the chat back after the delete.
      await chatsKept();
      if (!(await (id === null ? clearChats() : deleteChat(id)))) return false;
      const left = await reload();
      if (left.length === 0) {
        setMenuOpen(false);
        afterClose();
      }
      return true;
    },
  };
}
