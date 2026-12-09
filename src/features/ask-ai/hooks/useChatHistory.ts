import { useEffect, useRef, useState } from 'react';
import type { Conversation } from '@/agent/client/history';
import { chatSession } from '../utils/askAiChat';
import {
  clearChats,
  deleteChat,
  listChats,
  loadChat,
  subscribeHistory,
} from '../utils/chatHistory';
import type { SavedChat } from '../utils/chatHistory';

export interface ChatHistoryOptions {
  /** Puts a chat in the panel, or a new one with no argument, and resets what the panel holds for the chat that it leaves. */
  readonly show: (next?: Conversation) => void;
  readonly working: boolean;
  /** Runs when the menu closes with no control to give the focus back to. */
  readonly afterClose: () => void;
}

export interface ChatHistory {
  readonly chats: readonly SavedChat[];
  readonly menuOpen: boolean;
  readonly showMenu: () => boolean;
  readonly closeMenu: () => void;
  readonly open: (id: string) => Promise<void>;
  readonly remove: (id: string | null) => Promise<boolean>;
}

type Counter = { current: number };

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
  const [chats, setChats] = useState<readonly SavedChat[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const reads = useRef(0);
  const opens = useRef(0);
  const reload = (): Promise<readonly SavedChat[]> => read(reads, setChats);

  useEffect(() => {
    const counter = reads;
    void read(counter, setChats);
    const stop = subscribeHistory(() => void read(counter, setChats));
    return () => {
      stop();
      counter.current++;
    };
  }, []);

  if (working && menuOpen) setMenuOpen(false);

  return {
    chats,
    menuOpen,
    showMenu: () => {
      if (chats.length === 0 || working) return false;
      // Another tab can change the history, and this page hears only its own changes.
      void reload();
      setMenuOpen(true);
      return true;
    },
    closeMenu: () => setMenuOpen(false),
    open: async (id) => {
      setMenuOpen(false);
      const session = chatSession();
      const before = session.chatId();
      if (id === before || session.busy()) {
        afterClose();
        return;
      }
      const mine = ++opens.current;
      const saved = await loadChat(id);
      // The reader picked another chat, started a new one or asked while this one loaded.
      if (mine !== opens.current || session.chatId() !== before || session.busy()) return;
      if (saved === null) {
        void reload();
        return;
      }
      show(saved);
      afterClose();
    },
    remove: async (id) => {
      const session = chatSession();
      if (session.busy()) return false;
      // The chat in the panel would go back into the history with its next answer.
      if (id === null || id === session.chatId()) show();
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
