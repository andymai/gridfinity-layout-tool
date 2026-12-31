import { create } from 'zustand';
import { LABS_STORAGE_KEY } from '@/core/store/labs';
import { timeoutSignal } from '@/shared/utils/timeoutSignal';
import { modelTraceEnabled } from './modelTrace';

export const TRACE_TOKEN_ENDPOINT = '/api/trace-token';

const ANSWER_KEY = 'gridfinity:server-trace';
// A yes to our GPU server is no yes to a model company, so the AI trace asks for its own.
const AI_ANSWER_KEY = 'gridfinity:ai-trace';

const selfHosted = (): boolean => (import.meta.env.VITE_SELF_HOSTED as string | undefined) === '1';

/**
 * Whether the scan windows trace with an AI model in place of the GPU server.
 * Read from storage and not from the Labs store, which this module must not
 * call while it loads.
 */
export function aiTraceOn(): boolean {
  if (selfHosted()) return false;
  try {
    const raw = globalThis.localStorage.getItem(LABS_STORAGE_KEY);
    if (raw === null) return false;
    const prefs = JSON.parse(raw) as { enabledFeatures?: Record<string, unknown> };
    return prefs.enabledFeatures?.ai_trace === true;
  } catch {
    return false;
  }
}

const answerKey = (): string => (aiTraceOn() ? AI_ANSWER_KEY : ANSWER_KEY);

/** A scan waits on this check, so a server that never answers counts as off after this long. */
const DOOR_TIMEOUT_MS = 5_000;

/**
 * The reader's standing answer: `allowed` (Always) sends every scan, and
 * `declined` (Never) sends none and stops the offer. No answer means each scan
 * offers, after the device's trace shows.
 */
export type ServerTraceAnswer = 'allowed' | 'declined';

/** Why the server takes no photo now, and when it is back, in ms since the epoch. */
export interface TraceRest {
  /** `own`: the reader's own free AI traces of the day are used. */
  readonly reason: 'paused' | 'full' | 'unavailable' | 'own';
  readonly until: number;
  /** A credit still pays for an AI trace: what the account has, and whether it can buy more. */
  readonly pay?: { readonly left: number; readonly onSale: boolean };
}

/** After a photo that the server never took, this tab sends no photo for this long. */
const UNREACHABLE_MS = 10 * 60_000;

/** A rest as the token endpoint reports it, with an ISO time; null for anything else. */
export function restFrom(value: unknown): TraceRest | null {
  if (typeof value !== 'object' || value === null) return null;
  const { reason, until } = value as Record<string, unknown>;
  if (reason !== 'paused' && reason !== 'full' && reason !== 'unavailable') return null;
  const at = typeof until === 'string' ? Date.parse(until) : Number.NaN;
  return Number.isFinite(at) ? { reason, until: at } : null;
}

function readAnswer(): ServerTraceAnswer | null {
  try {
    const value = globalThis.localStorage.getItem(answerKey());
    return value === 'allowed' || value === 'declined' ? value : null;
  } catch {
    return null;
  }
}

function writeAnswer(answer: ServerTraceAnswer | null): void {
  try {
    if (answer) globalThis.localStorage.setItem(answerKey(), answer);
    else globalThis.localStorage.removeItem(answerKey());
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
  /**
   * `model`: the trace that the text beside the choice named. An answer under the name of the
   * other trace, after the Labs switch changed in another tab, is not kept.
   */
  readonly setAnswer: (answer: ServerTraceAnswer | null, model?: boolean) => void;
}

export const useServerTrace = create<ServerTraceState>((set) => ({
  answer: readAnswer(),
  door: null,
  rest: null,
  setAnswer: (answer, model) => {
    followMode();
    if (model !== undefined && model !== aiTraceOn()) return;
    writeAnswer(answer);
    set({ answer });
  },
}));

// Another tab's answer, or a cleared store, reaches this tab too.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== answerKey() && event.key !== LABS_STORAGE_KEY) return;
    followMode();
    useServerTrace.setState({ answer: readAnswer() });
  });
}

let checked: Promise<boolean> | null = null;
let mode = aiTraceOn();
/** 'Just this one': the reader allowed the photo on screen, and nothing after it. */
let thisPhoto = false;

/** The Labs switch can change while the page is open. What was learned for the other trace goes. */
function followMode(): void {
  const now = aiTraceOn();
  if (mode === now) return;
  mode = now;
  checked = null;
  // That yes was for the other trace, which sends the photo somewhere else.
  thisPhoto = false;
  useServerTrace.setState({ answer: readAnswer(), door: null, rest: null });
}

/** Whether the server traces photos, asked once a page. A self-hosted copy has no server. */
export function checkServerTraceDoor(): Promise<boolean> {
  followMode();
  const asked = mode;
  if (checked) return checked;
  const mine: Promise<boolean> = (async () => {
    let open = false;
    let rest: TraceRest | null = null;
    if (asked) {
      open = await modelTraceEnabled();
      // The AI trace asks again after a failed check, so a no is not kept either.
      if (!open)
        queueMicrotask(() => {
          if (checked === mine) checked = null;
        });
    } else if (!selfHosted()) {
      try {
        const response = await fetch(TRACE_TOKEN_ENDPOINT, {
          headers: { Accept: 'application/json' },
          signal: timeoutSignal(DOOR_TIMEOUT_MS),
        });
        if (response.ok) {
          const body = (await response.json()) as { enabled?: unknown; rest?: unknown };
          rest = restFrom(body.rest);
          open = body.enabled === true || rest !== null;
        }
      } catch {
        // Offline, or a server without the endpoint: scans stay on the device.
      }
    }
    // An answer for the other trace, which the Labs switch left behind, changes nothing.
    if (asked !== mode) return false;
    useServerTrace.setState(rest ? { door: open, rest } : { door: open });
    return open;
  })();
  checked = mine;
  return mine;
}

/** The rest that holds now; one past its end clears. */
export function activeRest(): TraceRest | null {
  const { rest } = useServerTrace.getState();
  if (rest === null || rest.until > Date.now()) return rest;
  useServerTrace.setState({ rest: null });
  return null;
}

export function setRest(rest: TraceRest | null): void {
  useServerTrace.setState({ rest });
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
  followMode();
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
  followMode();
  const { answer } = useServerTrace.getState();
  if (answer !== 'allowed' && !(thisPhoto && answer === null)) return false;
  if (!(await checkServerTraceDoor())) return false;
  const rest = activeRest();
  return rest === null || (credits > 0 && (rest.pay?.left ?? 0) >= credits);
}

/** The reader's answer for the trace that is on, also right after the Labs switch changed. */
export function traceAnswer(): ServerTraceAnswer | null {
  followMode();
  return useServerTrace.getState().answer;
}

/** A scan may offer the server: the server is on and does not rest, and the reader kept no answer. */
export async function serverTraceUnasked(): Promise<boolean> {
  followMode();
  if (useServerTrace.getState().answer !== null) return false;
  return (await checkServerTraceDoor()) && activeRest() === null;
}

/**
 * The server has a part in a photo: it may look, it may be offered, or it
 * rests and its band says why.
 */
export async function serverTraceInPlay(): Promise<boolean> {
  if ((await serverTraceAllowed()) || (await serverTraceUnasked())) return true;
  return (await serverTraceResting()) !== null;
}
