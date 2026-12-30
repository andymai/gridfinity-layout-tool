import { create } from 'zustand';
import type { AskPhoto } from '@/agent/client/session';
import { readyPhoto } from '../utils/askAiPhoto';
import { NO_PHOTO_LENGTH } from '../utils/photoLength';
import type { PhotoLength } from '../utils/photoLength';

interface TakenPhoto {
  readonly photo: AskPhoto;
  readonly length: PhotoLength;
  readonly pick: number;
}

interface AskAiPhotoState {
  /** The photo for the next question, in memory only: never in sessionStorage or localStorage. */
  readonly photo: AskPhoto | null;
  readonly preparing: boolean;
  /** The length of the longest tool in the photo. */
  readonly length: PhotoLength;
  /** The photo has a scale already, from the review of its scan. */
  readonly scaled: boolean;
  /** Why the last file that the reader picked cannot go. */
  readonly problem: 'unreadable' | 'tooLarge' | null;
  /**
   * `ready` hears the photo before the composer shows it, and only for a pick that is still the
   * newest. It gives whether the photo has a scale.
   */
  readonly attach: (file: Blob, ready?: (photo: AskPhoto) => Promise<boolean>) => Promise<void>;
  readonly remove: () => void;
  readonly setLength: (length: PhotoLength) => void;
  /** Takes the photo out of the composer for a question, with the pick it was. */
  readonly take: () => TakenPhoto | null;
  /** Puts a taken photo back, unless the reader picked or removed a photo since. */
  readonly giveBack: (taken: TakenPhoto) => void;
}

// Only the newest pick lands, so a slow photo cannot come back after Remove or a newer pick.
let picks = 0;

export const useAskAiPhoto = create<AskAiPhotoState>()((set, get) => ({
  photo: null,
  preparing: false,
  length: NO_PHOTO_LENGTH,
  scaled: false,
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
    const scaled = (await ready?.(photo).catch(() => false)) ?? false;
    if (pick === picks) set({ preparing: false, photo, length: NO_PHOTO_LENGTH, scaled });
  },
  remove: () => {
    picks++;
    set({ photo: null, preparing: false, length: NO_PHOTO_LENGTH, problem: null });
  },
  setLength: (length) => set({ length }),
  take: () => {
    const { photo, length } = get();
    if (photo === null) return null;
    get().remove();
    return { photo, length, pick: picks };
  },
  giveBack: (taken) => {
    if (taken.pick === picks) set({ photo: taken.photo, length: taken.length });
  },
}));
