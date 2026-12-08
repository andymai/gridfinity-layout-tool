import { create } from 'zustand';
import { useLabsStore } from '@/core/store/labs';
import type { AskAiWay } from '@/shared/askAi/askAiEntry';
import { ASK_AI_ENDPOINT } from '../constants';

// The unsent question, kept per tab like the chat, so that closing the panel keeps it.
const DRAFT_KEY = 'gridfinity:ask-ai-draft';

function readDraft(): string {
  try {
    return window.sessionStorage.getItem(DRAFT_KEY) ?? '';
  } catch {
    return '';
  }
}

function keepDraft(draft: string): void {
  try {
    if (draft === '') window.sessionStorage.removeItem(DRAFT_KEY);
    else window.sessionStorage.setItem(DRAFT_KEY, draft);
  } catch {
    // A blocked store keeps the draft for this page only.
  }
}

interface AskAiState {
  /** The server's app door is open for this reader. */
  readonly door: boolean;
  /**
   * Ask AI shows: the door is open, and the reader turned Ask AI on in Labs.
   * Until the check answers, nothing shows.
   */
  readonly available: boolean;
  /** The day's spend cap is reached: the panel says so and takes no question. */
  readonly resting: boolean;
  readonly open: boolean;
  /** How the maker opened Ask AI last. */
  readonly way: AskAiWay;
  readonly draft: string;
  /** Counts the writes to the draft, so a late write can tell that the reader typed since. */
  readonly draftWrites: number;
  /** Counts the requests to focus the question field, such as the shortcut's. */
  readonly focusTick: number;
  readonly setOpen: (open: boolean) => void;
  /** Opens Ask AI and puts the cursor in its question field. */
  readonly focusQuestion: (way?: AskAiWay) => void;
  readonly toggle: () => void;
  readonly setDraft: (draft: string) => void;
}

export const useAskAiStore = create<AskAiState>()((set, get) => ({
  door: false,
  available: false,
  resting: false,
  open: false,
  way: 'button',
  focusTick: 0,
  draft: typeof window === 'undefined' ? '' : readDraft(),
  draftWrites: 0,
  setOpen: (open) => set({ open: open && get().available }),
  toggle: () => {
    if (!get().open) set({ way: 'button' });
    get().setOpen(!get().open);
  },
  focusQuestion: (way = 'shortcut') => {
    if (!get().available) return;
    set({ open: true, way, focusTick: get().focusTick + 1 });
  },
  setDraft: (draft) => {
    keepDraft(draft);
    set({ draft, draftWrites: get().draftWrites + 1 });
  },
}));

let checked: Promise<void> | null = null;
let stopFollowingLabs: (() => void) | null = null;

function followLabs(): void {
  const { door, available } = useAskAiStore.getState();
  const shown = door && useLabsStore.getState().isFeatureEnabled('ask_ai');
  if (shown === available) return;
  useAskAiStore.setState(shown ? { available: true } : { available: false, open: false });
}

/** Asks the server once for each page load whether Ask AI in the app is on. */
export function checkAskAiAvailability(): Promise<void> {
  checked ??= (async () => {
    stopFollowingLabs ??= useLabsStore.subscribe(followLabs);
    // A self-hosted copy has no server functions.
    if ((import.meta.env.VITE_SELF_HOSTED as string | undefined) === '1') return;
    try {
      const response = await fetch(`${ASK_AI_ENDPOINT}?door=app`, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return;
      const status = (await response.json()) as { enabled?: unknown; resting?: unknown };
      useAskAiStore.setState({ door: status.enabled === true, resting: status.resting === true });
      followLabs();
    } catch {
      // Offline, or a server without the endpoint: the button stays hidden.
    }
  })();
  return checked;
}

/** Test seam: forget the check, so that a test can run it again. */
export function resetAskAiAvailability(): void {
  checked = null;
  stopFollowingLabs?.();
  stopFollowingLabs = null;
  useAskAiStore.setState({
    door: false,
    available: false,
    resting: false,
    open: false,
    way: 'button',
    focusTick: 0,
  });
}
