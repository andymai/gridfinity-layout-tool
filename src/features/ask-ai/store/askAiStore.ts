import { create } from 'zustand';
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
  /** The server's app door is on. Until the check answers, nothing shows. */
  readonly available: boolean;
  /** The day's spend cap is reached: the panel says so and takes no question. */
  readonly resting: boolean;
  readonly open: boolean;
  /** Layout: the reader brought Inspector and History back beside the open dock. */
  readonly inspectorShown: boolean;
  readonly draft: string;
  /** Counts the requests to focus the question field, such as the shortcut's. */
  readonly focusTick: number;
  readonly setOpen: (open: boolean) => void;
  /** Opens Ask AI and puts the cursor in its question field. */
  readonly focusQuestion: () => void;
  readonly toggle: () => void;
  readonly setInspectorShown: (shown: boolean) => void;
  readonly setDraft: (draft: string) => void;
}

export const useAskAiStore = create<AskAiState>()((set, get) => ({
  available: false,
  resting: false,
  open: false,
  inspectorShown: false,
  focusTick: 0,
  draft: typeof window === 'undefined' ? '' : readDraft(),
  // Closing Ask AI gives the right panel back, so the next open starts without it.
  setOpen: (open) =>
    set({ open: open && get().available, ...(open ? {} : { inspectorShown: false }) }),
  toggle: () => get().setOpen(!get().open),
  focusQuestion: () => {
    if (!get().available) return;
    set({ open: true, focusTick: get().focusTick + 1 });
  },
  setInspectorShown: (inspectorShown) => set({ inspectorShown }),
  setDraft: (draft) => {
    keepDraft(draft);
    set({ draft });
  },
}));

let checked: Promise<void> | null = null;

/** Asks the server once for each page load whether Ask AI in the app is on. */
export function checkAskAiAvailability(): Promise<void> {
  checked ??= (async () => {
    // A self-hosted copy has no server functions.
    if ((import.meta.env.VITE_SELF_HOSTED as string | undefined) === '1') return;
    try {
      const response = await fetch(`${ASK_AI_ENDPOINT}?door=app`, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return;
      const status = (await response.json()) as { enabled?: unknown; resting?: unknown };
      useAskAiStore.setState({
        available: status.enabled === true,
        resting: status.resting === true,
      });
    } catch {
      // Offline, or a server without the endpoint: the button stays hidden.
    }
  })();
  return checked;
}

/** Test seam: forget the check, so that a test can run it again. */
export function resetAskAiAvailability(): void {
  checked = null;
  useAskAiStore.setState({
    available: false,
    resting: false,
    open: false,
    inspectorShown: false,
    focusTick: 0,
  });
}
