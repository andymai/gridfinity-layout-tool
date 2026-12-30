import { contentBlocks } from './history';
import { isFailedChange } from '@/agent/client/failedChange';
import {
  answeredSteps,
  dropRequest,
  isDecided,
  markAnswered,
  resultOf,
  unavailableCall,
} from '@/agent/client/exchange';
import type { PassedRequest } from './exchange';
import type {
  BrowserCall,
  CallResult,
  Exchange,
  PassedChange,
  PreparedCall,
  ReaderRequest,
  RequestAnswer,
  SessionHost,
} from './sessionTypes';

function callOf(messages: readonly unknown[], id: string): BrowserCall | null {
  for (const block of messages.flatMap(contentBlocks)) {
    if (block.type === 'tool_use' && block.id === id && typeof block.name === 'string') {
      return { id, name: block.name, input: block.input };
    }
  }
  return null;
}

/** The app refuses two changes in one request, so there is one at most. */
function passedChange({ calls, messages }: ReaderRequest): PassedChange | null {
  const shown = calls.find((one) => one.kind === 'change' && !one.unavailable && !isDecided(one));
  const call = shown && callOf(messages, shown.id);
  return shown && call ? { call, title: shown.title, data: shown.data } : null;
}

/**
 * Ends each request that waits for the reader, for a new question. It gives
 * the last one, whose envelope the question carries for the server to close.
 */
export function passRequests(exchanges: readonly Exchange[]): PassedRequest | null {
  let passed: PassedRequest | null = null;
  for (const earlier of exchanges) {
    if (earlier.request?.review) earlier.request = null;
    if (earlier.status !== 'asking') continue;
    const change = earlier.request && passedChange(earlier.request);
    if (earlier.request) passed = { target: earlier, request: earlier.request };
    dropRequest(earlier);
    if (!change) continue;
    earlier.passed = change;
    earlier.steps = earlier.steps.map((step) =>
      step.id === change.call.id ? { ...step, state: 'done' } : step
    );
  }
  return passed;
}

/** Why a reviewed change did not apply, or undefined when nothing stopped it. */
function problemOf(result: CallResult): string | null | undefined {
  if (result.status === 'declined') return undefined;
  if (result.status !== 'shared') return null;
  const data = result.data as { outcome?: unknown; reason?: unknown } | null;
  if (data?.outcome !== 'refused') return undefined;
  return typeof data.reason === 'string' ? data.reason : null;
}

const savedSome = (result: CallResult): boolean => {
  const made = result.status === 'shared' && (result.data as { made?: unknown } | null)?.made;
  return Array.isArray(made) && made.length > 0;
};

/** Resolves with no calls when Stop ends the wait, since a preparation can go on for its own time. */
const untilStopped = (signal: AbortSignal): Promise<PreparedCall[]> =>
  signal.aborted
    ? Promise.resolve([])
    : new Promise((resolve) => signal.addEventListener('abort', () => resolve([]), { once: true }));

export interface Reviews {
  readonly review: (target: Exchange) => Promise<void>;
  readonly answerReview: (target: Exchange, answer: RequestAnswer) => Promise<void>;
}

/**
 * The server closed the turn of a passed change, so a review and its Apply stay in this page:
 * no request goes out, and the model does not hear of them.
 */
export function createReviews({
  host,
  changed,
  busy,
  claim,
  settle,
}: {
  readonly host: SessionHost;
  readonly changed: () => void;
  readonly busy: () => boolean;
  /** Makes the review the one thing that runs in the chat, which Stop ends, until `settle`. */
  readonly claim: () => AbortSignal;
  readonly settle: (target: Exchange) => void;
}): Reviews {
  const isFree = (target: Exchange): boolean =>
    !busy() &&
    host.state.exchanges.includes(target) &&
    host.state.exchanges.every((other) => other === target || other.request === null);

  async function run(target: Exchange, work: (signal: AbortSignal) => Promise<void>) {
    try {
      await work(claim());
    } finally {
      settle(target);
    }
  }

  async function finish(
    target: Exchange,
    passed: PassedChange,
    call: PreparedCall,
    answer: RequestAnswer,
    signal: AbortSignal
  ): Promise<void> {
    const result = await resultOf(call, answer, host, signal);
    const problem = problemOf(result);
    target.request = null;
    if (problem === undefined) {
      target.passed = null;
      markAnswered(target, [call], [result], host.declinedLabel);
    } else if (savedSome(result)) {
      target.passed = { ...passed, problem, partly: true };
    } else {
      // A stopped Apply wrote nothing, so the change waits as before.
      target.passed = signal.aborted ? passed : { ...passed, problem };
      if (!signal.aborted && isFailedChange(result)) {
        const asked = new Map([[call.id, call]]);
        target.steps = answeredSteps(target.steps, asked, [result], host.declinedLabel);
      }
    }
    host.answered?.([call], [result]);
  }

  async function review(target: Exchange): Promise<void> {
    const { passed } = target;
    if (!passed || passed.partly || target.request !== null || !isFree(target)) return;
    const { problem: _problem, ...change } = passed;
    await run(target, async (signal) => {
      target.passed = change;
      const request = { pending: null, messages: [], calls: [], review: true as const };
      target.request = { ...request, state: 'loading' };
      changed();
      const [call = unavailableCall(change.call)] = await Promise.race([
        host.prepareCalls([change.call], signal).catch(() => []),
        untilStopped(signal),
      ]);
      if (signal.aborted || host.stillFor?.(change) === false) target.request = null;
      else if (call.unavailable || isDecided(call)) await finish(target, change, call, {}, signal);
      else target.request = { ...request, calls: [call], state: 'asking' };
    });
  }

  async function answerReview(target: Exchange, answer: RequestAnswer): Promise<void> {
    const { passed, request } = target;
    if (!passed || request?.state !== 'asking' || !isFree(target)) return;
    await run(target, async (signal) => {
      target.request = { ...request, state: 'sending' };
      changed();
      await finish(target, passed, request.calls[0], answer, signal);
    });
  }

  return { review, answerReview };
}
