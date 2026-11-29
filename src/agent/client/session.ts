import {
  MAX_TURNS,
  answerText,
  appliedChanges,
  changeCalls,
  changedLayout,
  hasToolCall,
  isPlanView,
  loadConversation,
  messageText,
  newConversation,
  saveConversation,
  commandShares,
  sharedData,
  withTurn,
  withoutLastTurn,
} from './history';
import { askCommand } from '@/agent/contract/commands';
import type { AskCommand } from '@/agent/contract/commands';
import type { Conversation, StoredTurn } from './history';
import { readEvents } from './stream';
import type {
  BrowserCall,
  CallResult,
  Exchange,
  NoticeCode,
  PreparedCall,
  RequestAnswer,
  Session,
  SessionHost,
  Step,
} from './sessionTypes';

export type {
  BrowserCall,
  CallResult,
  Door,
  Exchange,
  NoticeCode,
  PreparedCall,
  ReaderRequest,
  RequestAnswer,
  Session,
  SessionHost,
  SessionState,
  Step,
  StepKind,
} from './sessionTypes';

const statusOf = (exchange: Exchange): Exchange['status'] => exchange.status;

export function isLive(exchange: Exchange): boolean {
  return exchange.status === 'waiting' || exchange.status === 'streaming';
}

const STREAM_NOTICES: ReadonlySet<string> = new Set(['refusal', 'truncated', 'resting']);

function errorNotice(status: number, code: unknown): NoticeCode {
  if (code === 'RESTING') return 'resting';
  if (status === 429) return 'rateLimited';
  if (status === 413) return 'tooLong';
  if (code === 'busy') return 'busy';
  return 'failed';
}

function isCall(value: unknown): value is BrowserCall {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { id?: unknown }).id === 'string' &&
    typeof (value as { name?: unknown }).name === 'string'
  );
}

const sendable = (turns: readonly StoredTurn[]): unknown[] =>
  turns.map(({ traceId: _local, plans: _drawn, ...turn }) => turn);

function exchange(id: number, question: string, page: string, command?: AskCommand): Exchange {
  return {
    id,
    question,
    page,
    ...(command === undefined ? {} : { command }),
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

// A stored command that no longer parses asks again as a plain question.
function storedCommand(value: unknown): AskCommand | undefined {
  const parsed = askCommand.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function settleSteps(current: Exchange): void {
  current.steps = current.steps.map((step) =>
    step.state === 'running' ? { ...step, state: 'error' } : step
  );
}

/**
 * The Ask AI session that both panels run: it sends questions and the reader's
 * answers to browser calls, reads the stream into the state, and keeps the
 * signed turns in sessionStorage. It knows no framework: a Vue panel passes a
 * reactive state, a React panel a plain one and a `changed` hook.
 */
export function createSession(host: SessionHost): Session {
  const { state, changed } = host;
  let conversation: Conversation | null = null;
  let controller: AbortController | null = null;
  let nextId = 1;
  // A request that needs no decision, held until the request that brought it ends.
  // An answer that arrives while the stream that asked is still open waits
  // for that stream to settle, because one request runs at a time.
  let queued: { readonly target: Exchange; readonly answer: RequestAnswer } | null = null;
  // Stop and New chat end every preparation and queued resume that is still
  // out, so none can restart the model or answer into another chat.
  let generation = 0;
  const door = host.door === 'app' ? { door: 'app' } : {};

  // Every op names the door, so the door's own switch covers feedback too.
  const post = (body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> =>
    fetch(host.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, ...door }),
      signal,
    });

  const inChat = (target: Exchange): boolean => state.exchanges.includes(target);

  // A resume whose changes applied but whose answer failed, kept so that
  // Retry can send it again without applying or asking anything again.
  interface Resume {
    readonly pending: unknown;
    readonly results: readonly CallResult[];
    readonly messages: readonly unknown[];
  }
  const unanswered = new Map<number, Resume>();

  function chat(): Conversation {
    conversation ??= loadConversation(host.storage(), host.storageKey, host.newId);
    return conversation;
  }

  function keep(next: Conversation): void {
    conversation = next;
    state.full = next.turns.length >= MAX_TURNS;
    saveConversation(host.storage(), host.storageKey, next);
  }

  // The state's own copy, which a reactive panel tracks; not the object pushed.
  function push(question: string, page: string, command?: AskCommand): Exchange {
    state.exchanges.push(exchange(nextId++, question, page, command));
    return state.exchanges[state.exchanges.length - 1];
  }

  async function prepare(current: Exchange, calls: unknown[]): Promise<void> {
    const started = generation;
    const asked = calls.filter(isCall);
    let prepared: PreparedCall[];
    try {
      prepared = await host.prepareCalls(asked);
    } catch {
      prepared = asked.map((call) => ({
        id: call.id,
        title: '',
        preview: null,
        data: null,
        unavailable: true,
      }));
    }
    if (started !== generation || !inChat(current)) return;
    const request = current.request;
    if (request === null || request.state !== 'loading') return;
    request.calls = prepared;
    request.state = 'asking';
    changed();
    if (prepared.length > 0 && prepared.every((call) => call.settled !== undefined)) {
      void answerRequest(current, {});
    }
  }

  /** Reads one response stream into the exchange: a whole turn, or the rest of one after a resume. */
  async function consume(
    current: Exchange,
    body: ReadableStream<Uint8Array>,
    messages: unknown[]
  ): Promise<void> {
    current.status = 'streaming';
    changed();
    let roundEnded = false;
    for await (const { event, data } of readEvents(body)) {
      const payload = data as Record<string, unknown>;
      if (event === 'start') {
        current.traceId = typeof payload.traceId === 'string' ? payload.traceId : null;
      } else if (event === 'step') {
        const step = payload as unknown as Step;
        const at = current.steps.findIndex((s) => s.id === step.id);
        if (at < 0) current.steps.push(step);
        else current.steps.splice(at, 1, step);
      } else if (event === 'plan' && isPlanView(payload.plan)) {
        current.plans[payload.plan.handle] = payload.plan;
      } else if (event === 'thinking' && typeof payload.text === 'string') {
        if (roundEnded && current.thinking) current.thinking += '\n\n';
        roundEnded = false;
        current.thinking += payload.text;
      } else if (event === 'text' && typeof payload.text === 'string') {
        current.text += payload.text;
      } else if (event === 'message') {
        messages.push(payload.content);
        roundEnded = true;
        // Text before a tool call is not the answer; the next round writes it.
        if (hasToolCall(payload.content)) current.text = '';
      } else if (event === 'notice' && typeof payload.code === 'string') {
        current.notice = STREAM_NOTICES.has(payload.code) ? (payload.code as NoticeCode) : null;
        if (payload.code === 'resting') state.resting = true;
      } else if (event === 'error') {
        current.status = 'error';
        current.notice = errorNotice(500, payload.code);
      } else if (event === 'pending') {
        current.status = 'asking';
        current.request = {
          pending: payload.pending,
          messages: [...messages],
          calls: [],
          state: 'loading',
        };
        void prepare(current, Array.isArray(payload.calls) ? payload.calls : []);
      } else if (event === 'done') {
        current.status = 'done';
        // A reload shows only the last message, so the live view does too.
        if (messages.length > 0) current.text = messageText(messages.at(-1));
        const turn = payload.turn as Record<string, unknown> | undefined;
        if (turn && typeof turn.signature === 'string') {
          keep(
            // The turn goes back whole, as the server signed it, so a field that a newer
            // server adds survives a page that an older deploy loaded.
            withTurn(chat(), {
              ...turn,
              question: String(turn.question),
              page: String(turn.page),
              locale: String(turn.locale),
              signature: turn.signature,
              messages,
              ...(current.traceId ? { traceId: current.traceId } : {}),
              ...(Object.keys(current.plans).length > 0 ? { plans: { ...current.plans } } : {}),
            })
          );
          current.stored = true;
        }
      }
      changed();
    }
    if (current.status === 'streaming') {
      current.status = 'error';
      current.notice = errorNotice(500, null);
      changed();
    }
  }

  // A new question leaves an unanswered request behind: the server never
  // hears back, and its envelope expires.
  function abandonRequests(): void {
    for (const earlier of state.exchanges) {
      if (earlier.status === 'asking') dropRequest(earlier);
    }
  }

  function dropRequest(target: Exchange): void {
    target.status = 'stopped';
    target.request = null;
    target.steps = target.steps.map((step) =>
      step.state === 'waiting' ? { ...step, state: 'error' } : step
    );
  }

  async function failed(target: Exchange, response: Response, expired: boolean): Promise<void> {
    const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
    if (body?.code === 'RESTING') state.resting = true;
    target.status = 'error';
    target.notice =
      expired && response.status === 410 ? 'expired' : errorNotice(response.status, body?.code);
  }

  function settle(target: Exchange): void {
    settleSteps(target);
    controller = null;
    changed();
    const next = queued;
    queued = null;
    if (next !== null) void answerRequest(next.target, next.answer);
  }

  async function ask(question: string, page: string, command?: AskCommand): Promise<void> {
    const text = question.trim();
    if (!text || controller) return;
    abandonRequests();
    const current = push(text, page, command);
    const { analytics, locale } = host.settings();
    const before = chat();
    // The server sends earlier turns back to the model, the reader's data with them.
    current.personal =
      commandShares(command) ||
      before.turns.some(sharedData) ||
      state.exchanges.some((earlier) => earlier.personal);
    const abort = new AbortController();
    controller = abort;
    changed();
    try {
      const response = await post(
        {
          op: 'ask',
          sessionId: before.sessionId,
          question: text,
          page,
          locale,
          turns: sendable(before.turns),
          ...(command === undefined ? {} : { command }),
          analytics,
        },
        abort.signal
      );
      if (!response.ok || !response.body) {
        await failed(current, response, false);
        return;
      }
      await consume(current, response.body, []);
    } catch {
      // A stopped question takes no answer for a request that it had asked.
      if (abort.signal.aborted) dropRequest(current);
      else current.status = 'error';
      if (current.status === 'error') current.notice = errorNotice(0, null);
    } finally {
      settle(current);
    }
  }

  async function answerRequest(target: Exchange, answer: RequestAnswer): Promise<void> {
    const request = target.request;
    if (
      request === null ||
      request.state !== 'asking' ||
      target.status !== 'asking' ||
      !inChat(target)
    ) {
      return;
    }
    if (controller) {
      queued = { target, answer };
      return;
    }
    request.state = 'sending';
    const abort = new AbortController();
    controller = abort;
    changed();
    const results = await Promise.all(request.calls.map((call) => resultOf(call, answer)));
    const declined = new Set(
      results.filter((result) => result.status === 'declined').map((result) => result.callId)
    );
    const asked = new Map(request.calls.map((call) => [call.id, call]));
    target.steps = target.steps.map((step) => {
      const call = asked.get(step.id);
      if (call === undefined) return step;
      if (!declined.has(step.id)) return { ...step, state: 'done' };
      // The host's label replaces the server's, key and values with it.
      const { key: _key, vars: _vars, ...rest } = step;
      return { ...rest, state: 'done', label: host.declinedLabel(call) };
    });
    if (results.some((result) => result.status === 'shared')) target.personal = true;
    const appliedNow = results.some(
      (result) =>
        asked.get(result.callId)?.kind === 'change' &&
        result.status === 'shared' &&
        changedLayout(result.data)
    );
    if (appliedNow) target.applied = true;
    await resume(target, { pending: request.pending, results, messages: request.messages }, abort);
  }

  async function resume(target: Exchange, sent: Resume, abort: AbortController): Promise<void> {
    target.status = 'waiting';
    target.notice = null;
    const { analytics } = host.settings();
    const before = chat();
    changed();
    let gone = false;
    try {
      const response = await post(
        {
          op: 'resume',
          sessionId: before.sessionId,
          pending: sent.pending,
          results: sent.results,
          turns: sendable(before.turns),
          analytics,
        },
        abort.signal
      );
      target.request = null;
      if (!response.ok || !response.body) {
        await failed(target, response, true);
        // Expired or already used: this envelope can never answer.
        gone = response.status === 410 || response.status === 409;
        return;
      }
      unanswered.delete(target.id);
      await consume(target, response.body, [...sent.messages]);
    } catch {
      target.request = null;
      target.status = abort.signal.aborted ? 'stopped' : 'error';
      if (target.status === 'error') target.notice = errorNotice(0, null);
    } finally {
      // consume() moves the status on, which narrowing in this function cannot see.
      const ended = statusOf(target);
      if (target.applied && ended !== 'done' && ended !== 'asking') {
        if (gone) unanswered.delete(target.id);
        else unanswered.set(target.id, sent);
        target.status = 'error';
        target.notice = gone ? 'appliedNoAnswer' : 'appliedRetry';
      }
      settle(target);
    }
  }

  // A call that this browser could not run goes as unavailable either way.
  async function resultOf(call: PreparedCall, answer: RequestAnswer): Promise<CallResult> {
    if (call.settled !== undefined)
      return { callId: call.id, status: 'shared', data: call.settled };
    if (call.unavailable) return { callId: call.id, status: 'unavailable' };
    const change = call.kind === 'change';
    if ((change ? answer.changes : answer.reads) !== true) {
      return { callId: call.id, status: 'declined' };
    }
    if (!change) return { callId: call.id, status: 'shared', data: call.data };
    if (host.apply === undefined) return { callId: call.id, status: 'unavailable' };
    try {
      return { callId: call.id, status: 'shared', data: await host.apply(call) };
    } catch {
      return { callId: call.id, status: 'unavailable' };
    }
  }

  function stop(): void {
    generation++;
    queued = null;
    controller?.abort();
  }

  function restore(): void {
    if (state.exchanges.length > 0) return;
    const restored = chat();
    state.full = restored.turns.length >= MAX_TURNS;
    // Shared data stays in the model's context for the rest of the chat.
    let shared = false;
    state.exchanges = restored.turns.map((turn) => ({
      ...exchange(nextId++, turn.question, turn.page, storedCommand(turn.command)),
      text: answerText(turn),
      steps: changeCalls(turn).map(({ id, summary }) => ({
        id,
        kind: 'change' as const,
        state: 'done' as const,
        label: summary,
      })),
      plans: { ...turn.plans },
      personal: (shared ||= sharedData(turn)),
      applied: appliedChanges(turn),
      traceId: turn.traceId ?? null,
      status: 'done' as const,
      stored: true,
    }));
    changed();
  }

  async function retry(page: string): Promise<void> {
    const last = state.exchanges.at(-1);
    if (!last || controller) return;
    const sent = unanswered.get(last.id);
    if (sent) {
      const abort = new AbortController();
      controller = abort;
      await resume(last, sent, abort);
      return;
    }
    // Its question asked again could propose the same changes again.
    if (last.applied) return;
    if (last.stored) keep(withoutLastTurn(chat()));
    state.exchanges.pop();
    await ask(last.question, page, last.command);
  }

  function newChat(): void {
    stop();
    unanswered.clear();
    keep(newConversation(host.newId));
    state.exchanges = [];
    changed();
  }

  function sendFeedback(target: Exchange, value: 1 | -1): void {
    if (!target.traceId || target.feedback === value) return;
    target.feedback = value;
    changed();
    const { analytics } = host.settings();
    void post({
      op: 'feedback',
      sessionId: chat().sessionId,
      traceId: target.traceId,
      value,
      analytics,
    }).catch(() => undefined);
  }

  return {
    restore,
    ask,
    answerRequest,
    stop,
    retry,
    newChat,
    sendFeedback,
    busy: () => controller !== null,
  };
}
