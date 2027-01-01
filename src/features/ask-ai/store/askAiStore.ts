import { create } from 'zustand';
import { leftOf, restOf } from '@/agent/client/rest';
import type { AskOrigin, StarterId } from '@/agent/contract/askFacts';
import type { FreeLeft, Rest } from '@/agent/client/sessionTypes';
import { useSettingsStore } from '@/core/store/settings';
import { useSessionStore } from '@/core/sync/session/useSession';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import type { AskAiWay, AskedPart } from '@/shared/askAi/askAiEntry';
import { covers, noteSupporter, useSupporter } from '@/shared/supporter';
import type { ReviewedScan } from '@/shared/scanReview/reviewedScan';
import { ASK_AI_ENDPOINT } from '../constants';
import { takeCreditsReturn } from './creditsReturn';
import type { CreditsReturn } from './creditsReturn';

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

/** What the server says about the Quick level. */
export interface QuickStatus {
  /** The percent of new chats that start on Quick. */
  readonly share: number;
  /** Quick takes a question now. */
  readonly open: boolean;
  /** The questions on Standard that one reader gets in a day. */
  readonly standardADay: number;
  /** The same on Quick. Null: the server does not name it. */
  readonly quickADay: number | null;
  /** Null: this account has no limit, or the server could not count. */
  readonly left: FreeLeft | null;
}

function quickOf(status: unknown): QuickStatus | null {
  const { quick } = (status ?? {}) as { quick?: Partial<Record<keyof QuickStatus, unknown>> };
  if (typeof quick?.share !== 'number' || typeof quick.standardADay !== 'number') return null;
  return {
    share: quick.share,
    open: quick.open === true,
    standardADay: quick.standardADay,
    quickADay: typeof quick.quickADay === 'number' ? quick.quickADay : null,
    left: leftOf(quick.left),
  };
}

/** What the server says about the credits of this account. */
export interface CreditStatus {
  readonly onSale: boolean;
  readonly left: number;
  /** Credits pay for a question now. */
  readonly open: boolean;
  /** The account has one free question on Deep: `now`, or after the reader signs in. */
  readonly trial?: 'now' | 'signIn';
}

function creditsOf(status: unknown): CreditStatus | null {
  const { credits } = (status ?? {}) as {
    credits?: Partial<Record<keyof CreditStatus, unknown>>;
  };
  if (typeof credits?.left !== 'number') return null;
  const { trial } = credits;
  return {
    onSale: credits.onSale === true,
    left: credits.left,
    open: credits.open === true,
    ...(trial === 'now' || trial === 'signIn' ? { trial } : {}),
  };
}

// At the load of the module, because the designer rewrites its address after it opens a design.
let returned = takeCreditsReturn();

/** A question from beside the work. It begins with the name of a part and a colon. */
export interface OutgoingQuestion {
  readonly text: string;
  readonly part: AskedPart | null;
  readonly way?: AskAiWay;
}

export interface HeldStarter {
  readonly question: string;
  readonly starter: StarterId;
  readonly mode: AskAiMode;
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
  /** Null while the server has no levels. With Quick, `resting` and `rest` tell of Standard. */
  readonly quick: QuickStatus | null;
  /** Until when the budget behind the Supporters rests, so that not even an allowance pays, in epoch ms. Infinity: no time is known. */
  readonly allowanceRestsUntil: number | null;
  /** Null while credits do not concern this reader: no sale, and none left. */
  readonly credits: CreditStatus | null;
  /** The reader came back from the sign-in page or the payment page, until the panel handled it. */
  readonly creditsReturn: CreditsReturn | null;
  readonly open: boolean;
  readonly way: AskAiWay;
  readonly draft: string;
  /** How the draft started, when the reader did not type it. An edit keeps it; an empty field ends it. */
  readonly draftOrigin: AskOrigin | null;
  /** A question from beside the work. Only the panel can tell whether it can go now. */
  readonly outgoing: OutgoingQuestion | null;
  /** The newest question from beside the work that did not go yet, also after it moved to the draft. */
  readonly held: OutgoingQuestion | null;
  readonly heldStarter: HeldStarter | null;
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
  readonly setDraft: (draft: string, origin?: AskOrigin) => void;
  /** Puts ready text in the question field, which the reader can change before they send it. */
  readonly prefill: (text: string, way: AskAiWay) => void;
  /** Opens Ask AI, which sends the question if it can. */
  readonly send: (question: OutgoingQuestion, way: AskAiWay) => void;
  /** Puts a question that cannot go now in front of the draft. */
  readonly hold: (question: OutgoingQuestion) => void;
  /** The part of a question that goes now: that of the held one, if it still begins with its name. */
  readonly partOf: (question: string) => AskedPart | undefined;
}

const nameOf = ({ text }: OutgoingQuestion): string => text.slice(0, text.indexOf(':') + 1);

export const useAskAiStore = create<AskAiState>()((set, get) => ({
  door: false,
  available: false,
  resting: false,
  rest: null,
  quick: null,
  allowanceRestsUntil: null,
  credits: null,
  creditsReturn: null,
  open: false,
  way: 'button',
  focusTick: 0,
  scan: null,
  draft: read(DRAFT_KEY),
  draftOrigin: null,
  outgoing: null,
  held: null,
  heldStarter: null,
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
  setDraft: (draft, origin) => {
    keep(DRAFT_KEY, draft);
    const { draftWrites, draftOrigin } = get();
    set({
      draft,
      draftWrites: draftWrites + 1,
      heldStarter: null,
      draftOrigin: draft.trim() === '' ? null : (origin ?? draftOrigin),
    });
  },
  prefill: (text, way) => get().setDraft(text, { from: way }),
  send: (question, way) => {
    const { available, outgoing, hold } = get();
    if (!available) return;
    // The panel can still be loading with the one before.
    if (outgoing !== null) hold(outgoing);
    set({ outgoing: { ...question, way }, open: true, way });
  },
  hold: (question) => {
    const { draft, setDraft } = get();
    set({ held: question });
    setDraft(
      draft.trim() === '' ? question.text : `${question.text}\n${draft}`,
      question.way && { from: question.way }
    );
  },
  partOf: (question) => {
    const { held } = get();
    return held?.part && question.startsWith(nameOf(held)) ? held.part : undefined;
  },
}));

let checked: Promise<void> | null = null;
let stopFollowing: (() => void) | null = null;

const RETURN_TRIES = 10;
const RETURN_WAIT_MS = 3000;

function follow(): void {
  const { door, available } = useAskAiStore.getState();
  const shown = door && useSettingsStore.getState().settings.showAskAi;
  if (shown === available) return;
  if (!shown) useAskAiStore.getState().setOpen(false);
  useAskAiStore.setState(shown ? { available: true } : { available: false, scan: null });
}

let reads = 0;
let onTheirWay = 0;
let newestRead = 0;

/** The server still refuses a reader whose allowance covers a question, so the budget behind it rests. */
const allowanceRest = (rest: Rest | null): number | null =>
  rest !== null && covers('questions') ? (rest.backAt ?? Infinity) : null;

/** Reads what the server takes now, and gives whether the door is open. Null: no answer. */
async function readStatus(): Promise<boolean | null> {
  const read = ++reads;
  const asked = Date.now();
  onTheirWay++;
  try {
    const response = await fetch(`${ASK_AI_ENDPOINT}?door=app`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const status = (await response.json()) as { enabled?: unknown };
    const door = status.enabled === true;
    // An older answer can arrive last, and it can tell of another account.
    if (read < newestRead) return door;
    newestRead = read;
    const rest = restOf(status);
    const quick = quickOf(status);
    noteSupporter(status, 'questions', asked);
    useAskAiStore.setState({
      resting: rest !== null,
      rest,
      quick,
      allowanceRestsUntil: allowanceRest(rest),
      // The menu of the levels is the only place that shows a price.
      credits: quick === null ? null : creditsOf(status),
    });
    return door;
  } catch {
    // Offline, or a server without the endpoint.
    return null;
  } finally {
    onTheirWay--;
  }
}

/** Reads the status again, after an answer or a payment changed it. An open panel stays open. */
export async function refreshAskAiStatus(): Promise<void> {
  await readStatus();
}

/** Keeps what the reader has left after a question that the server counted. */
export function noteLeft(left: FreeLeft): void {
  useAskAiStore.setState(({ quick, rest }) => {
    if (quick === null) return {};
    // The record of a rest stays after its end, and the next one would then go unseen.
    const backAt = rest?.backAt ?? null;
    const over = backAt !== null && Date.now() >= backAt;
    const ended = over || (rest?.own === true && left.standard > 0);
    // Quick was closed by the reader's own count, or in the last day. Only a status closes it, because
    // the panel reads one at the end of an answer, and a level that closes can close the question field.
    const before = quick.left;
    const opens = before !== null && (before.quick === 0 || left.until > before.until);
    const open = quick.open || (left.quick > 0 && opens);
    return { quick: { ...quick, open, left }, ...(ended ? { resting: false, rest: null } : {}) };
  });
}

/** The account that asks, for the chat. Undefined: the session is not read yet. */
export function readerAccount(): string | null | undefined {
  const { status, user } = useSessionStore.getState();
  return status === 'unknown' ? undefined : (user?.userId ?? null);
}

/** Keeps what a refusal or the end of an answer says of the reader as a Supporter. */
export function noteSaid(body: unknown): void {
  noteSupporter(body, 'questions');
  const allowanceRestsUntil = allowanceRest(restOf(body));
  if (allowanceRestsUntil === null) return;
  // A status that is still on its way was asked for before this refusal.
  newestRead = reads + 1;
  useAskAiStore.setState({ allowanceRestsUntil });
}

type Session = ReturnType<typeof useSessionStore.getState>;
type Supporter = ReturnType<typeof useSupporter.getState>;

/** The free questions and the credits belong to an account, and another tab can change it. */
function followAccount({ user, status }: Session, before: Session): void {
  // The first answer about the session names the account that the status told of.
  if (before.status === 'unknown' || user?.userId === before.user?.userId) return;
  // An answer that is still on its way tells of the last account.
  newestRead = reads + 1;
  const { credits, quick } = useAskAiStore.getState();
  if (credits !== null) {
    const { onSale, open } = credits;
    useAskAiStore.setState({ credits: { onSale, left: 0, open } });
  }
  // Without levels, nothing on screen belongs to an account. The first answer can still tell of them.
  if ((quick !== null || onTheirWay > 0) && status !== 'unknown') void refreshAskAiStatus();
}

/** Traces and questions share the allowance, and a trace that takes from it counts only traces. */
function followTraces({ traces }: Supporter, before: Supporter): void {
  if (traces !== null && traces !== before.traces) void refreshAskAiStatus();
}

function followAll(): () => void {
  const stops = [
    useSettingsStore.subscribe(follow),
    useSessionStore.subscribe(followAccount),
    useSupporter.subscribe(followTraces),
  ];
  return () => stops.forEach((stop) => stop());
}

/** Asks the server once for each page load whether Ask AI in the app is on. */
export function checkAskAiAvailability(): Promise<void> {
  checked ??= (async () => {
    stopFollowing ??= followAll();
    // A self-hosted copy has no server functions.
    if ((import.meta.env.VITE_SELF_HOSTED as string | undefined) === '1') return;
    let door = await readStatus();
    // A buyer waits for their credits, so for them the first failure is not the last word.
    for (let again = 0; door === null && returned !== null && again < RETURN_TRIES; again++) {
      await new Promise((resolve) => setTimeout(resolve, RETURN_WAIT_MS));
      door = await readStatus();
    }
    // The button stays hidden with no answer.
    if (door === null) return;
    useAskAiStore.setState({ door });
    follow();
    if (returned === null || !useAskAiStore.getState().available) return;
    useAskAiStore.setState({ creditsReturn: returned });
    returned = null;
    useAskAiStore.getState().setOpen(true);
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
    quick: null,
    allowanceRestsUntil: null,
    credits: null,
    creditsReturn: null,
    open: false,
    way: 'button',
    focusTick: 0,
    outgoing: null,
    held: null,
    heldStarter: null,
    scan: null,
  });
}
