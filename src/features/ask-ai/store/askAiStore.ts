import { create } from 'zustand';
import { restOf } from '@/agent/client/rest';
import type { Rest } from '@/agent/client/sessionTypes';
import { useSettingsStore } from '@/core/store/settings';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import type { AskAiWay, AskedPart } from '@/shared/askAi/askAiEntry';
import type { ReviewedScan } from '@/shared/scanReview/reviewedScan';
import { ASK_AI_ENDPOINT } from '../constants';

// The unsent question, kept per tab like the chat, so that closing the panel keeps it.
const DRAFT_KEY = 'gridfinity:ask-ai-draft';

function read(key: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function keep(key: string, text: string): void {
  if (isAppDataCleared()) return;
  try {
    if (text === '') window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, text);
  } catch {
    // A blocked store keeps the draft for this page only.
  }
}

/** A question from beside the work. It begins with the name of a part and a colon. */
export interface OutgoingQuestion {
  readonly text: string;
  readonly part: AskedPart | null;
}

interface AskAiState {
  /** The server's app door is open for this reader. */
  readonly door: boolean;
  /**
   * Ask AI shows: the door is open and Show Ask AI is on in Settings. Until
   * the check answers, nothing shows.
   */
  readonly available: boolean;
  /** Ask AI takes no question, by the status of the page load: the panel says so. */
  readonly resting: boolean;
  /** Why, and until when. */
  readonly rest: Rest | null;
  readonly open: boolean;
  readonly way: AskAiWay;
  readonly draft: string;
  /** A question from beside the work. Only the panel can tell whether it can go now. */
  readonly outgoing: OutgoingQuestion | null;
  /** The newest question from beside the work that did not go yet, also after it moved to the draft. */
  readonly held: OutgoingQuestion | null;
  /** The part that the newest question was asked at. */
  readonly askedAt: AskedPart | null;
  /** Counts the writes to the draft, so a late write can tell that the reader typed since. */
  readonly draftWrites: number;
  /** Counts the requests to focus the question field, such as the shortcut's. */
  readonly focusTick: number;
  /** A scan for the question field. It waits here, because the photo code loads with the panel. */
  readonly scan: ReviewedScan | null;
  readonly setOpen: (open: boolean) => void;
  /** Opens Ask AI and puts the cursor in its question field. */
  readonly focusQuestion: (way?: AskAiWay) => void;
  readonly toggle: () => void;
  readonly setDraft: (draft: string) => void;
  /** Opens Ask AI, which sends the question if it can. */
  readonly send: (question: OutgoingQuestion, way: AskAiWay) => void;
  /** Puts a question that cannot go now in front of the draft. */
  readonly hold: (question: OutgoingQuestion) => void;
  /** As a question goes, it keeps its part if it still begins with the part's name. */
  readonly keepPart: (question: string) => void;
}

const nameOf = ({ text }: OutgoingQuestion): string => text.slice(0, text.indexOf(':') + 1);

export const useAskAiStore = create<AskAiState>()((set, get) => ({
  door: false,
  available: false,
  resting: false,
  rest: null,
  open: false,
  way: 'button',
  focusTick: 0,
  scan: null,
  draft: read(DRAFT_KEY),
  outgoing: null,
  held: null,
  askedAt: null,
  draftWrites: 0,
  setOpen: (open) => {
    const { available, outgoing, hold } = get();
    set({ open: open && available });
    if (open) return;
    // A request to focus the field is over, or the next panel would take it as its own.
    set({ focusTick: 0 });
    if (outgoing === null) return;
    // It must not go by itself when Ask AI opens again.
    set({ outgoing: null });
    hold(outgoing);
  },
  toggle: () => {
    if (!get().open) set({ way: 'button' });
    get().setOpen(!get().open);
  },
  focusQuestion: (way = 'shortcut') => {
    if (!get().available) return;
    set({ open: true, way, focusTick: get().focusTick + 1 });
  },
  setDraft: (draft) => {
    keep(DRAFT_KEY, draft);
    set({ draft, draftWrites: get().draftWrites + 1 });
  },
  send: (question, way) => {
    const { available, outgoing, hold } = get();
    if (!available) return;
    // The panel can still be loading with the one before.
    if (outgoing !== null) hold(outgoing);
    set({ outgoing: question, open: true, way });
  },
  hold: (question) => {
    const { draft, setDraft } = get();
    set({ held: question });
    setDraft(draft.trim() === '' ? question.text : `${question.text}\n${draft}`);
  },
  keepPart: (question) => {
    const { held } = get();
    const isHeld = held !== null && question.startsWith(nameOf(held));
    set({ askedAt: isHeld ? held.part : null });
  },
}));

let checked: Promise<void> | null = null;
let stopFollowing: (() => void) | null = null;

function follow(): void {
  const { door, available } = useAskAiStore.getState();
  const shown = door && useSettingsStore.getState().settings.showAskAi;
  if (shown === available) return;
  if (!shown) useAskAiStore.getState().setOpen(false);
  useAskAiStore.setState(shown ? { available: true } : { available: false, scan: null });
}

/** Asks the server once for each page load whether Ask AI in the app is on. */
export function checkAskAiAvailability(): Promise<void> {
  checked ??= (async () => {
    stopFollowing ??= useSettingsStore.subscribe(follow);
    // A self-hosted copy has no server functions.
    if ((import.meta.env.VITE_SELF_HOSTED as string | undefined) === '1') return;
    try {
      const response = await fetch(`${ASK_AI_ENDPOINT}?door=app`, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return;
      const status = (await response.json()) as { enabled?: unknown };
      const rest = restOf(status);
      useAskAiStore.setState({ door: status.enabled === true, resting: rest !== null, rest });
      follow();
    } catch {
      // Offline, or a server without the endpoint: the button stays hidden.
    }
  })();
  return checked;
}

/** Test seam: forget the check, so that a test can run it again. */
export function resetAskAiAvailability(): void {
  checked = null;
  stopFollowing?.();
  stopFollowing = null;
  useAskAiStore.setState({
    door: false,
    available: false,
    resting: false,
    rest: null,
    open: false,
    way: 'button',
    focusTick: 0,
    outgoing: null,
    held: null,
    askedAt: null,
    scan: null,
  });
}
