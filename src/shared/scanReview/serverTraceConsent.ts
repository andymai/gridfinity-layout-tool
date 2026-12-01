import { create } from 'zustand';
import { isFeatureEnabled } from '@/shared/hooks/useFeatureFlag';
import { timeoutSignal } from '@/shared/utils/timeoutSignal';

export const TRACE_TOKEN_ENDPOINT = '/api/trace-token';

const ANSWER_KEY = 'gridfinity:server-trace';

/** A scan waits on this check, so a server that never answers counts as off after this long. */
const DOOR_TIMEOUT_MS = 5_000;

/** The reader's answer to the question a scan asks before its first upload. */
export type ServerTraceAnswer = 'allowed' | 'declined';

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
  /** Kept in this browser until the Labs switch goes off. */
  readonly answer: ServerTraceAnswer | null;
  /** Whether the server traces photos at all; null until asked. */
  readonly door: boolean | null;
  readonly setAnswer: (answer: ServerTraceAnswer | null) => void;
}

export const useServerTrace = create<ServerTraceState>((set) => ({
  answer: readAnswer(),
  door: null,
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
    if ((import.meta.env.VITE_SELF_HOSTED as string | undefined) !== '1') {
      try {
        const response = await fetch(TRACE_TOKEN_ENDPOINT, {
          headers: { Accept: 'application/json' },
          signal: timeoutSignal(DOOR_TIMEOUT_MS),
        });
        if (response.ok) open = ((await response.json()) as { enabled?: unknown }).enabled === true;
      } catch {
        // Offline, or a server without the endpoint: scans stay on the device.
      }
    }
    useServerTrace.setState({ door: open });
    return open;
  })();
  return checked;
}

/** Turning the Labs switch off forgets the answer, so turning it on again asks again. */
export function forgetServerTraceAnswer(): void {
  useServerTrace.getState().setAnswer(null);
}

/**
 * The next scan goes to the server: the Labs switch is on, the reader said
 * yes, and the server is on. The same door decides the line that says so.
 */
export async function serverTraceAllowed(): Promise<boolean> {
  if (!isFeatureEnabled('server_trace') || useServerTrace.getState().answer !== 'allowed') {
    return false;
  }
  return checkServerTraceDoor();
}

/** A scan must ask before it uploads: the switch is on, the server is up and no answer is kept. */
export async function serverTraceUnasked(): Promise<boolean> {
  if (!isFeatureEnabled('server_trace') || useServerTrace.getState().answer !== null) return false;
  return checkServerTraceDoor();
}
