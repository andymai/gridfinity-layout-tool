import { create } from 'zustand';
import { timeoutSignal } from '@/shared/utils/timeoutSignal';

export const TRACE_TOKEN_ENDPOINT = '/api/trace-token';

const ANSWER_KEY = 'gridfinity:server-trace';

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
  readonly reason: 'paused' | 'full' | 'unavailable';
  readonly until: number;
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
  readonly setAnswer: (answer: ServerTraceAnswer | null) => void;
}

export const useServerTrace = create<ServerTraceState>((set) => ({
  answer: readAnswer(),
  door: null,
  rest: null,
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

/** Whether the server traces photos, asked once a page. A self-hosted copy has no server. */
export function checkServerTraceDoor(): Promise<boolean> {
  checked ??= (async () => {
    let open = false;
    let rest: TraceRest | null = null;
    if ((import.meta.env.VITE_SELF_HOSTED as string | undefined) !== '1') {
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
    useServerTrace.setState(rest ? { door: open, rest } : { door: open });
    return open;
  })();
  return checked;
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
  if (useServerTrace.getState().answer === 'declined') return null;
  if (!(await checkServerTraceDoor())) return null;
  return activeRest();
}

/** 'Just this one': the reader allowed the photo on screen, and nothing after it. */
let thisPhoto = false;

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
 * photo on screen, and the server is on and does not rest.
 */
export async function serverTraceAllowed(): Promise<boolean> {
  const { answer } = useServerTrace.getState();
  if (answer !== 'allowed' && !(thisPhoto && answer === null)) return false;
  return (await checkServerTraceDoor()) && activeRest() === null;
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
  if ((await serverTraceAllowed()) || (await serverTraceUnasked())) return true;
  return (await serverTraceResting()) !== null;
}
