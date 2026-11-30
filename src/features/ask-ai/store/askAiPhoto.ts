import { create } from 'zustand';
import type { AskPhoto } from '@/agent/client/session';
import { readyPhoto } from '../utils/askAiPhoto';

interface AskAiPhotoState {
  /** The photo for the next question, in memory only: never in sessionStorage or localStorage. */
  readonly photo: AskPhoto | null;
  readonly preparing: boolean;
  /** Why the last file that the reader picked cannot go. */
  readonly problem: 'unreadable' | 'tooLarge' | null;
  readonly attach: (file: Blob) => Promise<void>;
  readonly remove: () => void;
}

// Only the newest pick lands, so a slow photo cannot come back after Remove or a newer pick.
let picks = 0;

export const useAskAiPhoto = create<AskAiPhotoState>()((set) => ({
  photo: null,
  preparing: false,
  problem: null,
  attach: async (file) => {
    const pick = ++picks;
    set({ preparing: true, problem: null });
    const ready = await readyPhoto(file).catch(() => 'unreadable' as const);
    if (pick !== picks) return;
    set(
      typeof ready === 'string'
        ? { preparing: false, problem: ready }
        : { preparing: false, photo: ready }
    );
  },
  remove: () => {
    picks++;
    set({ photo: null, preparing: false, problem: null });
  },
}));
