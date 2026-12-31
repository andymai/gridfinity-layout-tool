import { create } from 'zustand';
import { covers, onOtherAccount, useSupporter } from '@/shared/supporter';
import { forgetModelTraceStatus, modelTraceStatus } from './modelTrace';
import type { AccountCredits } from './modelTrace';

const ANSWER_KEY = 'gridfinity:ai-trace';

export const selfHosted = (): boolean =>
  (import.meta.env.VITE_SELF_HOSTED as string | undefined) === '1';

/**
 * The reader's standing answer: `allowed` (Always) sends every scan, and
 * `declined` (Never) sends none and stops the offer. No answer means each scan
 * offers, after the device's trace shows.
 */
export type ServerTraceAnswer = 'allowed' | 'declined';

/** Why the server takes no photo now, and when it is back, in ms since the epoch. */
export interface TraceRest {
  /** `own`: the reader's own free AI traces of the day are used. */
  readonly reason: 'full' | 'unavailable' | 'own';
  readonly until: number;
  /** A credit still pays for an AI trace: what the account has, and whether it can buy more. */
  readonly pay?: { readonly left: number; readonly onSale: boolean };
  /** The server refused a Supporter whose allowance covers a trace, so nothing pays for one now. */
  readonly all?: true;
}

/** After a photo that the server never took, this tab sends no photo for this long. */
const UNREACHABLE_MS = 10 * 60_000;

function readAnswer(): ServerTraceAnswer | null {
  try {
    const value = globalThis.localStorage.getItem(ANSWER_KEY);
    return value === 'allowed' || value === 'declined' ? value : null;
  } catch {
    return null;
  }
}

function writeAnswer(answer: ServerTraceAnswer | null): void {
  try {
    if (answer) globalThis.localStorage.setItem(ANSWER_KEY, answer);
    else globalThis.localStorage.removeItem(ANSWER_KEY);
  } catch {
    // A blocked store keeps the answer for this page only.
  }
}

interface ServerTraceState {
  /** Kept in this browser; the switch in Settings, Privacy changes it. */
  readonly answer: ServerTraceAnswer | null;
  /** Whether the server traces photos at all, resting or not; null until asked. */
  readonly door: boolean | null;
  /** The rest that holds the server: the server's own, or this tab's after a photo it never took. */
  readonly rest: TraceRest | null;
  /** The credits that the account held at the last status. */
  readonly credits: AccountCredits | null;
  readonly setAnswer: (answer: ServerTraceAnswer | null) => void;
}

export const useServerTrace = create<ServerTraceState>((set) => ({
  answer: readAnswer(),
  door: null,
  rest: null,
  credits: null,
  setAnswer: (answer) => {
    writeAnswer(answer);
    set({ answer });
  },
}));

// Another tab's answer, or a cleared store, reaches this tab too.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== ANSWER_KEY) return;
    useServerTrace.setState({ answer: readAnswer() });
  });
}

let checked: Promise<boolean> | null = null;
/** 'Just this one': the reader allowed the photo on screen, and nothing after it. */
let thisPhoto = false;

/** Whether the server traces photos, asked once a page. A self-hosted copy has no server. */
export function checkServerTraceDoor(): Promise<boolean> {
  if (checked) return checked;
  checked = (async () => {
    const hosted = !selfHosted();
    const status = hosted ? await modelTraceStatus() : null;
    const open = status?.enabled === true;
    // A failed check must be able to run again, so a no is not kept here.
    if (hosted && !open)
      queueMicrotask(() => {
        checked = null;
      });
    useServerTrace.setState({ door: open, credits: status?.credits ?? null });
    return open;
  })();
  return checked;
}

onOtherAccount(() => {
  if (!useSupporter.getState().counts) return;
  forgetModelTraceStatus();
  const { rest } = useServerTrace.getState();
  useServerTrace.setState({ credits: null, rest: rest?.reason === 'own' ? null : rest });
});

const COUNTS_FRESH_MS = 60_000;

/** Reads again what the maker has left, because another tab or an Ask AI question can use it too. */
export async function refreshTraceCounts(): Promise<void> {
  if (!useSupporter.getState().counts) return;
  const { credits } = await modelTraceStatus(COUNTS_FRESH_MS);
  useServerTrace.setState({ credits });
}

/** The allowance of a Supporter can cover a trace before the server's own time. */
function soonest(until: number): number {
  const refill = useSupporter.getState().traces?.moreAt ?? null;
  return refill !== null && refill > Date.now() ? Math.min(refill, until) : until;
}

/** The rest of a maker with no free trace left, as the last answer of the server told it. */
function freeRest(): TraceRest | null {
  const { freeTraces } = useSupporter.getState();
  const backAt = freeTraces?.left === 0 ? freeTraces.backAt : null;
  if (backAt === null || backAt <= Date.now() || covers('traces')) return null;
  const { credits } = useServerTrace.getState();
  const pay = credits?.open ? { pay: { left: credits.left, onSale: credits.onSale } } : {};
  return { reason: 'own', until: soonest(backAt), ...pay };
}

/** The rest that holds now. One past its end clears, and so does one that the time of a Supporter lifts. */
export function activeRest(): TraceRest | null {
  const { rest } = useServerTrace.getState();
  if (rest === null) return freeRest();
  const lifted = rest.reason !== 'unavailable' && rest.all !== true && covers('traces');
  if (rest.until > Date.now() && !lifted) return rest;
  useServerTrace.setState({ rest: null });
  return freeRest();
}

export function setRest(rest: TraceRest | null): void {
  if (rest === null || rest.reason === 'unavailable') {
    useServerTrace.setState({ rest });
    return;
  }
  const all = covers('traces') ? { all: true as const } : {};
  useServerTrace.setState({ rest: { ...rest, until: soonest(rest.until), ...all } });
}

/** The server never took a photo, so later photos stay on this device for a while. */
export function markUnreachable(): void {
  setRest({ reason: 'unavailable', until: Date.now() + UNREACHABLE_MS });
}

/**
 * The rest to show in place of the server's work: the reader did not say
 * Never, and the server rests. Null when it does not, or when no server is there.
 */
export async function serverTraceResting(): Promise<TraceRest | null> {
  if (useServerTrace.getState().answer === 'declined') return null;
  if (!(await checkServerTraceDoor())) return null;
  return activeRest();
}

/** Lets the photo on screen go to the server, its searches too, until {@link endThisPhoto}. */
export function allowThisPhoto(): void {
  thisPhoto = true;
}

/** A new photo, or the reader keeping the device's trace, ends a one-photo yes. */
export function endThisPhoto(): void {
  thisPhoto = false;
}

/**
 * The next upload goes to the server: the reader said Always, or yes to the
 * photo on screen, and the server is on and does not rest. A trace that the
 * reader pays `credits` for goes past a rest that the account's credits cover.
 */
export async function serverTraceAllowed(credits = 0): Promise<boolean> {
  const { answer } = useServerTrace.getState();
  if (answer !== 'allowed' && !(thisPhoto && answer === null)) return false;
  if (!(await checkServerTraceDoor())) return false;
  const rest = activeRest();
  return rest === null || (credits > 0 && (rest.pay?.left ?? 0) >= credits);
}

/** The reader's standing answer now, for a caller that waited. */
export function traceAnswer(): ServerTraceAnswer | null {
  return useServerTrace.getState().answer;
}

/** A scan may offer the server: the server is on and does not rest, and the reader kept no answer. */
export async function serverTraceUnasked(): Promise<boolean> {
  if (useServerTrace.getState().answer !== null) return false;
  return (await checkServerTraceDoor()) && activeRest() === null;
}

/**
 * The server has a part in a photo: it may look, it may be offered, or it
 * rests and its band says why.
 */
export async function serverTraceInPlay(): Promise<boolean> {
  // One ask of the door: a scan that found no tool waits on this before it says so.
  return useServerTrace.getState().answer !== 'declined' && (await checkServerTraceDoor());
}
