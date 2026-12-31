import type { AskOrigin } from '@/agent/contract/askFacts';
import { askCommand } from '@/agent/contract/commands';
import type { AskCommand } from '@/agent/contract/commands';
import { READ_PHOTO_OUTLINES } from '@/agent/contract/photoOutlines';
import { feedbackDetail, type FeedbackDetail } from '@/agent/contract/feedback';
import {
  answerText,
  appliedChanges,
  changeCalls,
  checkLead,
  changedLayout,
  hasToolCall,
  isPlanView,
  reportWent,
  sharedData,
  wroteChange,
} from './history';
import type { Conversation, StoredTurn } from './history';
import { isFailedChange } from '@/agent/client/failedChange';
import { restOf } from './rest';
import type {
  BrowserCall,
  CallResult,
  AskPhoto,
  AskedPart,
  CompactEnd,
  Door,
  Exchange,
  NoticeCode,
  PreparedCall,
  ReaderRequest,
  RequestAnswer,
  SessionHost,
  SessionState,
  Step,
} from './sessionTypes';

/** Every op names the door, so the door's own switch covers feedback too. */
export function poster(
  endpoint: string,
  door: Door | undefined
): (body: Record<string, unknown>, signal?: AbortSignal) => Promise<Response> {
  const named = door === 'app' ? { door: 'app' } : {};
  return (body, signal) =>
    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, ...named }),
      signal,
    });
}

export function isLive(exchange: Exchange): boolean {
  return exchange.status === 'waiting' || exchange.status === 'streaming';
}

/**
 * Live, or the browser still prepares a card, such as a read that searches for
 * minutes, or runs the reader's answer to one, such as an Apply that waits for
 * its build. Stop ends each.
 */
export const isWorking = (exchange: Exchange): boolean =>
  isLive(exchange) ||
  exchange.request?.state === 'sending' ||
  exchange.request?.state === 'loading';

/** The question of a UTC day after whose answer Ask AI names its budget. */
export const COST_LINE_FROM = 3;

export const thanksLineDue = (exchange: Exchange): boolean =>
  exchange.status === 'done' && exchange.notice === null && exchange.appliedHere === true;

export const costLineDue = (exchange: Exchange): boolean =>
  exchange.status === 'done' &&
  exchange.notice === null &&
  (exchange.askedToday ?? 0) >= COST_LINE_FROM;

export const STREAM_NOTICES: ReadonlySet<string> = new Set([
  'refusal',
  'truncated',
  'unfinished',
  'resting',
  'tooLong',
]);

export function noteStart(
  target: Exchange,
  askedAt: AskedPart | undefined,
  origin: AskOrigin | undefined,
  /** The number of this question today, where the host counts. */
  count: 'retried' | number | undefined
): void {
  if (askedAt) target.askedAt = askedAt;
  if (origin) target.origin = origin;
  if (count === 'retried') target.retried = true;
  else if (count !== undefined) target.askedToday = count;
}

export function noteRest(
  state: Pick<SessionState, 'resting' | 'rest'>,
  body: unknown,
  target?: Exchange
): void {
  const rest = restOf(body);
  // Quick still answers after Standard refused a try with more effort, and a
  // free level can still answer after a refusal of a paid question.
  if (rest === null || target?.asked?.stepUp === true) return;
  if (target?.asked?.credits !== undefined) return;
  state.resting = true;
  state.rest = rest;
}

export function errorNotice(status: number, code: unknown): NoticeCode {
  if (code === 'RESTING') return 'resting';
  if (code === 'DAILY_LIMIT') return 'dailyLimit';
  if (code === 'NO_CREDITS') return 'noCredits';
  if (code === 'SUPPORTERS_ONLY') return 'supportersOnly';
  if (code === 'ALLOWANCE_USED') return 'allowanceUsed';
  if (status === 429) return 'rateLimited';
  if (status === 413) return 'tooLong';
  if (code === 'busy') return 'busy';
  if (code === 'unavailable') return 'unavailable';
  if ((status >= 400 && status < 500) || status === 503) return 'unavailable';
  return status >= 500 ? 'serverFailed' : 'failed';
}

export const cutStreamNotice = (): NoticeCode =>
  typeof navigator !== 'undefined' && !navigator.onLine ? 'failed' : 'serverFailed';

export function compactFailure(body: unknown): CompactEnd {
  const { code, kind } = (body ?? {}) as { code?: unknown; kind?: unknown };
  if (kind === 'busy') return 'busy';
  if (code === 'RATE_LIMITED') return 'limited';
  if (kind === 'unavailable' || code === 'SERVICE_UNAVAILABLE') return 'unavailable';
  return 'serverFailed';
}

/**
 * Stop ends a request that the browser still prepares, as it ends a stream. It
 * gives the last one, whose envelope the next question carries for the server
 * to close.
 */
export function dropLoading(exchanges: readonly Exchange[]): PassedRequest | null {
  let held: PassedRequest | null = null;
  for (const target of exchanges) {
    if (target.request?.state !== 'loading') continue;
    if (target.request.review) {
      // A review has no envelope, and its change goes back to its row.
      target.request = null;
      continue;
    }
    held = { target, request: target.request };
    dropRequest(target);
  }
  return held;
}

export function dropRequest(target: Exchange): void {
  target.status = 'stopped';
  target.request = null;
  target.steps = target.steps.map((step) =>
    step.state === 'waiting' ? { ...step, state: 'error' } : step
  );
}

export async function failed(
  state: Pick<SessionState, 'resting' | 'rest'>,
  target: Exchange,
  response: Response,
  expired: boolean,
  said?: SessionHost['said']
): Promise<NoticeCode> {
  const body = (await response.json().catch(() => null)) as {
    code?: unknown;
    backAt?: unknown;
  } | null;
  said?.(body);
  noteRest(state, body, target);
  const code =
    expired && response.status === 410 ? 'expired' : errorNotice(response.status, body?.code);
  const at = typeof body?.backAt === 'string' ? Date.parse(body.backAt) : Number.NaN;
  const notice = code === 'allowanceUsed' && !Number.isFinite(at) ? 'allowanceOver' : code;
  if (notice === 'allowanceUsed') target.moreAt = at;
  target.status = 'error';
  target.notice = notice;
  return notice;
}

/**
 * Whether the envelope of a resume that ended can go to the server again. Changes that applied
 * without their answer get their own words. `gone`: the server never takes the envelope again.
 */
export function goesAgain(target: Exchange, gone: boolean): boolean {
  const { applied, notice, status } = target;
  if (notice === 'allowanceUsed') return true;
  if (!applied || status === 'done' || status === 'asking') return false;
  target.status = 'error';
  target.notice = gone ? 'appliedNoAnswer' : 'appliedRetry';
  return !gone;
}

/** A photo as the server takes it, in an ask and in each resume of its turn. */
export const photoField = (photo: AskPhoto | undefined) =>
  photo === undefined ? {} : { photo: { mediaType: 'image/jpeg', data: photo.data } };

/** The calls of a waiting turn. The call that reads the turn's photo takes the turn's ticket to trace it. */
export function callsOf(calls: unknown, ticket?: unknown): BrowserCall[] {
  return (Array.isArray(calls) ? calls : [])
    .filter(isCall)
    .map((call) =>
      ticket !== undefined && call.name === READ_PHOTO_OUTLINES ? { ...call, ticket } : call
    );
}

export function isCall(value: unknown): value is BrowserCall {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { id?: unknown }).id === 'string' &&
    typeof (value as { name?: unknown }).name === 'string'
  );
}

/** Whether a call goes back whatever the reader does, so it needs no answer. */
export const isDecided = (call: PreparedCall): boolean =>
  (call.settled !== undefined && !call.unavailable) || call.outdated === true;

/** A try that ended with nothing to read. */
export const gaveNothing = ({ status, text }: Exchange): boolean =>
  status === 'error' || status === 'stopped' || (status === 'done' && text === '');

/** The last question that went to the server, which is the one that Retry asks again. */
export const lastSent = (exchanges: readonly Exchange[]): Exchange | undefined =>
  exchanges.findLast((item) => !item.local);

/** Puts a step, a plan or text of the stream into the answer that it belongs to. */
export function noteEvent(target: Exchange, event: string, payload: Record<string, unknown>): void {
  if (event === 'step') {
    const step = payload as unknown as Step;
    const at = target.steps.findIndex((s) => s.id === step.id);
    // A call starting ends the round's narration; the answer comes after the call.
    if (at < 0 && step.state === 'running') target.text = '';
    if (at < 0) target.steps.push(step);
    else target.steps.splice(at, 1, step);
  } else if (event === 'plan' && isPlanView(payload.plan)) {
    target.plans[payload.plan.handle] = payload.plan;
  } else if (event === 'text' && typeof payload.text === 'string') {
    target.text += payload.text;
  } else if (event === 'redo' && Array.isArray(payload.steps)) {
    const gone = new Set<unknown>(payload.steps);
    target.text = '';
    target.steps = target.steps.filter((step) => !gone.has(step.id));
  }
}

/** The end of a message of the model, the last one in `messages`. */
export function noteMessage(target: Exchange, messages: readonly unknown[]): void {
  // Text before a tool call is not the answer; the next round writes it.
  if (hasToolCall(messages.at(-1))) target.text = '';
  Object.assign(target, checkLead(target.command, messages));
}

/** A question with the answer that the app gave itself. */
export const localExchange = (
  id: number,
  question: string,
  page: string,
  text: string
): Exchange => ({ ...exchange(id, question, page), text, status: 'done', local: true });

/** A request of the stream, while the host prepares its calls. */
export const loadingRequest = (
  pending: unknown,
  messages: readonly unknown[]
): NonNullable<Exchange['request']> => ({
  pending,
  messages: [...messages],
  calls: [],
  state: 'loading',
});

export const unavailableCall = (call: BrowserCall): PreparedCall => ({
  id: call.id,
  title: '',
  preview: null,
  data: null,
  unavailable: true,
});

/** The turn that a done event signed. The server's compact copy, when it sends one, is what it signed. */
export function signedTurn(
  turn: Record<string, unknown>,
  signature: string,
  streamed: readonly unknown[]
): StoredTurn {
  return {
    question: String(turn.question),
    page: String(turn.page),
    locale: String(turn.locale),
    signature,
    messages: Array.isArray(turn.messages) ? (turn.messages as unknown[]) : [...streamed],
    ...(Array.isArray(turn.results) ? { results: turn.results as unknown[] } : {}),
    ...(typeof turn.v === 'number' ? { v: turn.v } : {}),
    ...(turn.compact === true ? { compact: true as const } : {}),
    ...(typeof turn.tokens === 'number' ? { tokens: turn.tokens } : {}),
  };
}

/**
 * A signed turn with what this page keeps beside it. The turn goes back
 * whole, as the server signed it, so a field that a newer server adds
 * survives a page that an older deploy loaded.
 */
export function keptTurn(
  target: Exchange,
  turn: Record<string, unknown>,
  signature: string,
  streamed: readonly unknown[]
): StoredTurn {
  return {
    ...turn,
    ...signedTurn(turn, signature, streamed),
    ...(target.personal ? { personal: true as const } : {}),
    ...(target.traceId ? { traceId: target.traceId } : {}),
    ...(target.level ? { level: target.level } : {}),
    ...(target.paid ? { paid: target.paid } : {}),
    ...(Object.keys(target.plans).length > 0 ? { plans: { ...target.plans } } : {}),
  };
}

/** A request that the reader passed with a new question, which carries its envelope. */
export interface PassedRequest {
  readonly target: Exchange;
  readonly request: ReaderRequest;
}

export const sendable = (turns: readonly StoredTurn[]): unknown[] =>
  turns.map(
    ({
      traceId: _local,
      plans: _drawn,
      personal: _private,
      level: _answered,
      paid: _used,
      ...turn
    }) => turn
  );

export function exchange(
  id: number,
  question: string,
  page: string,
  command?: AskCommand,
  photo?: AskPhoto
): Exchange {
  return {
    id,
    question,
    page,
    ...(command === undefined ? {} : { command }),
    ...(photo === undefined ? {} : { photo }),
    text: '',
    thinking: '',
    steps: [],
    plans: {},
    status: 'waiting',
    request: null,
    personal: false,
    notice: null,
    applied: false,
    traceId: null,
    feedback: null,
    stored: false,
  };
}

/**
 * What a feedback call sends: a new vote, or the reason and the note of the
 * thumbs down that the answer holds. A reason alone is never a vote. Null: nothing.
 */
/** Whether the server took a request. */
export const arrived = (request: Promise<Response>): Promise<boolean> =>
  request.then(
    (response) => response.ok,
    () => false
  );

export function feedbackToSend(
  target: Exchange,
  value: 1 | -1,
  detail?: FeedbackDetail
): { readonly traceId: string; readonly why?: FeedbackDetail } | null {
  const { traceId } = target;
  if (!traceId) return null;
  if (!detail) return target.feedback === value ? null : { traceId };
  const why = feedbackDetail(detail);
  return why && value === -1 && target.feedback === -1 ? { traceId, why } : null;
}

export function settleSteps(current: Exchange): void {
  current.steps = current.steps.map((step) =>
    step.state === 'running' ? { ...step, state: 'error' } : step
  );
}

// A stored command that no longer parses asks again as a plain question.
function storedCommand(value: unknown): AskCommand | undefined {
  const parsed = askCommand.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** What a stored chat shows after a reload: the condensed exchanges, then the kept turns. */
export function restoredExchanges(
  chat: Conversation,
  nextId: () => number
): { earlier: Exchange[]; exchanges: Exchange[] } {
  // Shared data stays in the model's context for the rest of the chat.
  let shared = chat.summary?.shared === true;
  const earlier = (chat.earlier ?? []).map((turn) => ({
    ...exchange(nextId(), turn.question, turn.page ?? ''),
    text: turn.text,
    ...(turn.lead === undefined ? {} : { lead: turn.lead }),
    plans: { ...turn.plans },
    personal: turn.personal === true,
    status: 'done' as const,
  }));
  const exchanges = chat.turns.map((turn) => ({
    ...exchange(nextId(), turn.question, turn.page, storedCommand(turn.command)),
    ...(turn.photo === undefined ? {} : { photoGone: true as const }),
    text: answerText(turn),
    ...checkLead(storedCommand(turn.command), turn.messages),
    steps: changeCalls(turn).map(({ id, summary, decided, failed: isFailed, rename }) => ({
      id,
      kind: 'change' as const,
      state: isFailed ? ('error' as const) : ('done' as const),
      label: summary,
      ...(decided === undefined ? {} : { decided }),
      ...(rename === undefined ? {} : { rename }),
    })),
    plans: { ...turn.plans },
    personal: (shared ||= sharedData(turn)),
    applied: appliedChanges(turn),
    traceId: turn.traceId ?? null,
    ...(turn.level === undefined ? {} : { level: turn.level }),
    ...(turn.paid === undefined ? {} : { paid: turn.paid }),
    status: 'done' as const,
    stored: true,
  }));
  return { earlier, exchanges };
}

/** What the browser sends for one call. A call that it could not run goes as unavailable either way. */
export async function resultOf(
  call: PreparedCall,
  answer: RequestAnswer,
  { apply, applyFailed }: Pick<SessionHost, 'apply' | 'applyFailed'>,
  signal: AbortSignal
): Promise<CallResult> {
  if (call.settled !== undefined) return { callId: call.id, status: 'shared', data: call.settled };
  if (call.outdated === true) return { callId: call.id, status: 'outdated' };
  if (call.unavailable) return { callId: call.id, status: 'unavailable' };
  const change = call.kind === 'change';
  const answered = change ? answer.changes : answer.reads;
  if (answered !== true && !(change && answered === 'alternative')) {
    return { callId: call.id, status: 'declined' };
  }
  if (!change) return { callId: call.id, status: 'shared', data: call.data };
  if (apply === undefined) return { callId: call.id, status: 'unavailable' };
  const run = answered === 'alternative' ? { ...call, alternative: true as const } : call;
  try {
    return { callId: call.id, status: 'shared', data: await apply(run, signal) };
  } catch (caught) {
    if (!signal.aborted) {
      applyFailed?.(caught instanceof Error ? caught : new Error(String(caught)));
    }
    return { callId: call.id, status: 'failed' };
  }
}

export function markAnswered(
  target: Exchange,
  calls: readonly PreparedCall[],
  results: readonly CallResult[],
  declinedLabel: (call: PreparedCall) => string
): void {
  const asked = new Map(calls.map((call) => [call.id, call]));
  target.steps = answeredSteps(target.steps, asked, results, declinedLabel);
  if (results.some((result) => result.status === 'shared')) target.personal = true;
  const changes = results.flatMap((result) =>
    asked.get(result.callId)?.kind === 'change' && result.status === 'shared' ? [result.data] : []
  );
  if (changes.some((data) => changedLayout(data))) target.applied = true;
  if (changes.some((data) => wroteChange(data))) target.appliedHere = true;
  if (changes.some((data) => reportWent(data))) {
    target.applied = true;
    target.reported = true;
  }
}

export const resultsOf = (
  calls: readonly PreparedCall[],
  answer: RequestAnswer,
  host: Pick<SessionHost, 'apply' | 'applyFailed'>,
  signal: AbortSignal
): Promise<CallResult[]> => Promise.all(calls.map((call) => resultOf(call, answer, host, signal)));

const NO_PICTURE: readonly unknown[] = ['noPhoto', 'failed', 'limit'];

function gaveNoPicture(result: CallResult): boolean {
  if (result.status !== 'shared') return false;
  return NO_PICTURE.includes((result.data as { outcome?: unknown } | null)?.outcome);
}

export function answeredSteps(
  steps: readonly Step[],
  asked: ReadonlyMap<string, PreparedCall>,
  results: readonly CallResult[],
  declinedLabel: (call: PreparedCall) => string
): Step[] {
  const declined = new Set(
    results.filter((result) => result.status === 'declined').map((result) => result.callId)
  );
  const empty = new Set(results.filter(gaveNoPicture).map((result) => result.callId));
  const failedChanges = new Set(results.filter(isFailedChange).map((result) => result.callId));
  return steps.map((step) => {
    const call = asked.get(step.id);
    if (call === undefined) return step;
    const isFailed = step.kind === 'change' && failedChanges.has(step.id);
    if (isFailed || empty.has(step.id)) return { ...step, state: 'error' };
    if (!declined.has(step.id)) return { ...step, state: 'done' };
    // The host's label replaces the server's, key and values with it.
    const { key: _key, vars: _vars, ...rest } = step;
    return { ...rest, state: 'done', label: declinedLabel(call) };
  });
}

const NETWORK_FAILURE_MESSAGES = [
  'Load failed',
  'Failed to fetch',
  'NetworkError when attempting to fetch resource',
];

export function isNetworkFailure(caught: unknown): boolean {
  return (
    caught instanceof TypeError &&
    NETWORK_FAILURE_MESSAGES.some((message) => caught.message.startsWith(message))
  );
}

/** Ends a turn that failed for no cause that the reader gave, such as a broken stream. */
export function markBroken(target: Exchange, caught: unknown, lost?: (error: Error) => void): void {
  target.status = 'error';
  target.notice = errorNotice(0, null);
  if (isNetworkFailure(caught)) return;
  lost?.(caught instanceof Error ? caught : new Error(String(caught)));
}
