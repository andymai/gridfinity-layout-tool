import { create } from 'zustand';
import type { AskPhoto } from '@/agent/client/session';
import { readyPhoto } from '../utils/askAiPhoto';

interface AskAiPhotoState {
  /** The photo for the next question, in memory only: never in sessionStorage or localStorage. */
  readonly photo: AskPhoto | null;
  readonly preparing: boolean;
  /** Why the last file that the reader picked cannot go. */
  readonly problem: 'unreadable' | 'tooLarge' | null;
  /** `ready` hears the photo before the composer shows it, and only for a pick that is still the newest. */
  readonly attach: (file: Blob, ready?: (photo: AskPhoto) => Promise<void>) => Promise<void>;
  readonly remove: () => void;
  /** Takes the photo out of the composer for a question, with the pick it was. */
  readonly take: () => { readonly photo: AskPhoto; readonly pick: number } | null;
  /** Puts a taken photo back, unless the reader picked or removed a photo since. */
  readonly giveBack: (taken: { readonly photo: AskPhoto; readonly pick: number }) => void;
}

// Only the newest pick lands, so a slow photo cannot come back after Remove or a newer pick.
let picks = 0;

export const useAskAiPhoto = create<AskAiPhotoState>()((set, get) => ({
  photo: null,
  preparing: false,
  problem: null,
  attach: async (file, ready) => {
    const pick = ++picks;
    set({ preparing: true, problem: null });
    const photo = await readyPhoto(file).catch(() => 'unreadable' as const);
    if (pick !== picks) return;
    if (typeof photo === 'string') {
      set({ preparing: false, problem: photo });
      return;
    }
    // The photo goes on with no extra when the extra fails.
    await ready?.(photo).catch(() => undefined);
    if (pick === picks) set({ preparing: false, photo });
  },
  remove: () => {
    picks++;
    set({ photo: null, preparing: false, problem: null });
  },
  take: () => {
    const { photo } = get();
    if (photo === null) return null;
    get().remove();
    return { photo, pick: picks };
  },
  giveBack: (taken) => {
    if (taken.pick === picks) set({ photo: taken.photo });
  },
}));
