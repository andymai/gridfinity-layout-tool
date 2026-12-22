import {
  AUTO_COMPACT_FILL,
  AUTO_COMPACT_TURNS,
  KEEP_TURNS,
  MAX_FOCUS_CHARS,
  chatFill,
  reportedSize,
  condensedOf,
  moveEarlier,
  summaryField,
} from './condense';
import {
  condensed,
  hasToolCall,
  isPlanView,
  loadConversation,
  messageText,
  newConversation,
  restarted,
  saveConversation,
  askShares,
  withTurn,
  withoutLastTurn,
  type Conversation,
} from './history';
import type { AskCommand } from '@/agent/contract/commands';
import type { FeedbackDetail } from '@/agent/contract/feedback';
import {
  STREAM_NOTICES,
  dropLoading,
  dropRequest,
  errorNotice,
  exchange,
  markAnswered,
  markBroken,
  arrived,
  failed,
  feedbackToSend,
  noteRest,
  photoField,
  poster,
  isCall,
  keptTurn,
  passRequests,
  restoredExchanges,
  resultOf,
  sendable,
  settleSteps,
  statusOf,
  unavailableCall,
} from './exchange';
import type { PassedRequest } from './exchange';
import { picturesField, takePictures } from './pictures';
import type { HeldPictures } from './pictures';
import { readEvents } from './stream';
import { traceFields } from './askFacts';
import type {
  AskPhoto,
  CompactEnd,
  Exchange,
  HeldResume,
  NoticeCode,
  PreparedCall,
  RequestAnswer,
  Session,
  SessionHost,
  Step,
} from './sessionTypes';

export type * from './sessionTypes';

export { costLineDue, isLive, isWorking, thanksLineDue } from './exchange';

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
  // An answer that arrives while the stream that asked is still open waits
  // for that stream to settle, because one request runs at a time.
  let queued: { readonly target: Exchange; readonly answer: RequestAnswer } | null = null;
  // Stop and New chat end every preparation and queued resume that is still
  // out, so none can restart the model or answer into another chat.
  let generation = 0;
  // A read can run for minutes, such as the cause search, so Stop ends its work too;
  // an abort after a read ends does nothing.
  let preparing: AbortController | null = null;
  // A read that Stop ended keeps its envelope, so the next question closes its
  // turn, with an Apply from earlier in it.
  let stopped: PassedRequest | null = null;
  const post = poster(host.endpoint, host.door);
  const traced = (analytics: boolean, target: Exchange) =>
    traceFields(analytics, host.newId, state.exchanges, target);

  const inChat = (target: Exchange): boolean => state.exchanges.includes(target);

  const unanswered = new Map<number, HeldResume>();
  const pictures: HeldPictures = new Map();

  function chat(): Conversation {
    conversation ??= loadConversation(host.storage(), host.storageKey, host.newId);
    return conversation;
  }

  function keep(next: Conversation, changed = true): void {
    conversation = next;
    state.fill = chatFill(next);
    saveConversation(host.storage(), host.storageKey, next);
    if (changed) host.kept?.(next);
  }

  // A full chat of a few huge turns condenses too: the server keeps fewer of them.
  const condensable = (): boolean => {
    const turns = chat().turns.length;
    return turns > KEEP_TURNS || (turns > 0 && (state.fill ?? 0) > AUTO_COMPACT_FILL);
  };

  // The server could not verify the chat, so it starts a new chain. The
  // answers so far stay readable behind the divider.
  function restart(dropped: number): void {
    moveEarlier(state, Infinity);
    keep(restarted(chat()));
    host.dropped?.(dropped);
  }
  // A function, so a check after an await reads the controller as it is then.
  const busy = (): boolean => controller !== null;
  // A request that goes ends the read that prepares it too.
  const pass = (): PassedRequest | null => {
    preparing?.abort();
    const held = stopped && inChat(stopped.target) ? stopped : null;
    stopped = null;
    return passRequests(state.exchanges) ?? held;
  };
  const canCompact = (): boolean => !busy() && condensable();

  // Condensing signs the chain again, which moves the head that a waiting
  // request or a saved envelope signed, so neither can go on after it.
  function abandonOpen(): void {
    queued = null;
    pass();
    for (const id of unanswered.keys()) {
      const target = state.exchanges.find((item) => item.id === id);
      if (target) target.notice = 'appliedNoAnswer';
    }
    unanswered.clear();
  }

  async function condense(focus: string | undefined, signal: AbortSignal): Promise<CompactEnd> {
    const started = generation;
    abandonOpen();
    const before = chat();
    const { analytics } = host.settings();
    const wanted = focus?.trim().slice(0, MAX_FOCUS_CHARS);
    state.compacting = true;
    changed();
    try {
      const response = await post(
        {
          op: 'compact',
          sessionId: before.sessionId,
          ...summaryField(before),
          turns: sendable(before.turns),
          ...(wanted ? { focus: wanted } : {}),
          analytics,
        },
        signal
      );
      const body: unknown = await response.json().catch(() => null);
      if (started !== generation || chat() !== before) return 'ended';
      noteRest(state, body);
      if (response.status === 409 && (body as { code?: unknown } | null)?.code === 'UNVERIFIED') {
        restart(before.turns.length + (before.summary ? 1 : 0));
        return 'ended';
      }
      const next = response.ok ? condensedOf(body) : null;
      if (next === null) return state.resting ? 'ended' : 'failed';
      const lost = (body as { dropped?: unknown }).dropped;
      if (typeof lost === 'number' && lost > 0) host.dropped?.(lost);
      moveEarlier(state, before.turns.length - next.turns.length);
      keep(condensed(before, next));
      return 'done';
    } catch {
      return signal.aborted ? 'ended' : 'failed';
    } finally {
      state.compacting = false;
      changed();
    }
  }

  async function compact(focus?: string): Promise<CompactEnd> {
    if (!canCompact()) return 'none';
    const abort = new AbortController();
    controller = abort;
    try {
      return await condense(focus, abort.signal);
    } finally {
      controller = null;
      changed();
    }
  }

  // The state's own copy, which a reactive panel tracks; not the object pushed.
  function push(question: string, page: string, command?: AskCommand, photo?: AskPhoto): Exchange {
    // A new question passes each earlier request, so no earlier turn resumes.
    pictures.clear();
    state.exchanges.push(exchange(nextId++, question, page, command, photo));
    return state.exchanges[state.exchanges.length - 1];
  }

  async function prepare(current: Exchange, calls: unknown[]): Promise<void> {
    const started = generation;
    const asked = calls.filter(isCall);
    const abort = new AbortController();
    preparing = abort;
    let prepared: PreparedCall[];
    try {
      prepared = await host.prepareCalls(asked, abort.signal);
    } catch {
      prepared = asked.map(unavailableCall);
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
    messages: unknown[],
    passed: PassedRequest | null = null
  ): Promise<void> {
    current.status = 'streaming';
    changed();
    let roundEnded = false;
    let overBudget = false;
    for await (const { event, data } of readEvents(body)) {
      const payload = data as Record<string, unknown>;
      if (event === 'start') {
        current.traceId = typeof payload.traceId === 'string' ? payload.traceId : null;
        if (typeof payload.dropped === 'number' && payload.dropped > 0) {
          restart(payload.dropped);
          current.notice = 'earlierDropped';
        }
      } else if (event === 'step') {
        const step = payload as unknown as Step;
        const at = current.steps.findIndex((s) => s.id === step.id);
        // A call starting ends the round's narration; the answer comes after the call.
        if (at < 0 && step.state === 'running') current.text = '';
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
        noteRest(state, payload);
        if (payload.code === 'tooLong') overBudget = true;
      } else if (event === 'error') {
        current.status = 'error';
        current.notice = errorNotice(500, payload.code);
      } else if (event === 'closed' && passed) {
        // The server signed the passed request's turn, which comes before this one.
        const turn = payload.turn as Record<string, unknown> | undefined;
        if (turn && typeof turn.signature === 'string') {
          const { target, request } = passed;
          keep(withTurn(chat(), keptTurn(target, turn, turn.signature, request.messages)));
          target.stored = true;
        }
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
        const size = reportedSize(payload.size, overBudget);
        const sized = (next: Conversation): Conversation => (size ? { ...next, size } : next);
        if (turn && typeof turn.signature === 'string') {
          keep(sized(withTurn(chat(), keptTurn(current, turn, turn.signature, messages))));
          current.stored = true;
        } else if (size) {
          keep(sized(chat()));
        }
      }
      changed();
    }
    if (current.status === 'streaming') {
      current.status = 'error';
      current.notice = errorNotice(500, null);
      host.lost?.(new Error('The answer stream ended with no done event'));
      changed();
    }
  }

  function settle(target: Exchange): void {
    settleSteps(target);
    controller = null;
    changed();
    const next = queued;
    queued = null;
    if (next !== null) void answerRequest(next.target, next.answer);
  }

  async function ask(
    question: string,
    page: string,
    command?: AskCommand,
    photo?: AskPhoto,
    retried = false
  ): Promise<boolean> {
    const text = question.trim();
    if (!text || controller) return false;
    // With the page, before any wait, so a tool switch meanwhile cannot pair them wrongly.
    const onScreen = host.onScreen?.();
    const full = (state.fill ?? 0) > AUTO_COMPACT_FILL || chat().turns.length >= AUTO_COMPACT_TURNS;
    const started = generation;
    if (full) await compact();
    // New chat during the compaction ends this question too.
    if (busy() || started !== generation) return false;
    const passed = pass();
    const current = push(text, page, command, photo);
    if (retried) current.retried = true;
    else if (host.countQuestion) current.askedToday = host.countQuestion();
    const { analytics, locale } = host.settings();
    const before = chat();
    current.personal = askShares(before, state.exchanges, command, photo);
    const abort = new AbortController();
    controller = abort;
    changed();
    const send = (): Promise<Response> => {
      const now = chat();
      return post(
        {
          op: 'ask',
          sessionId: now.sessionId,
          question: text,
          page,
          locale,
          ...summaryField(now),
          turns: sendable(now.turns),
          ...(command === undefined ? {} : { command }),
          ...photoField(photo),
          // JSON drops it when undefined. A Retry asks again, so it reads the screen as it is then.
          onScreen,
          // Condensing moves the head that the envelope signed.
          ...(passed && now === before ? { passed: passed.request.pending } : {}),
          ...traced(analytics, current),
        },
        abort.signal
      );
    };
    try {
      let response = await send();
      // A chat that grew past the budget in one turn condenses, and the question goes again once.
      if (
        response.status === 413 &&
        chat().turns.length > 0 &&
        (await condense(undefined, abort.signal)) === 'done'
      )
        response = await send();
      if (!response.ok || !response.body) {
        await failed(state, current, response, false);
        return true;
      }
      await consume(current, response.body, [], passed);
    } catch (caught) {
      // A stopped question takes no answer for a request that it had asked.
      if (abort.signal.aborted) dropRequest(current);
      else markBroken(current, caught, host.lost);
    } finally {
      settle(current);
    }
    return true;
  }

  async function answerRequest(target: Exchange, answer: RequestAnswer): Promise<void> {
    const request = target.request;
    if (request?.state !== 'asking' || target.status !== 'asking' || !inChat(target)) return;
    if (controller) {
      queued = { target, answer };
      return;
    }
    request.state = 'sending';
    const abort = new AbortController();
    controller = abort;
    changed();
    const results = takePictures(
      pictures,
      target.id,
      request.calls,
      await Promise.all(
        request.calls.map((call) => resultOf(call, answer, host.apply, abort.signal))
      )
    );
    markAnswered(target, request.calls, results, host.declinedLabel);
    await resume(target, { pending: request.pending, results, messages: request.messages }, abort);
  }

  async function resume(target: Exchange, sent: HeldResume, abort: AbortController): Promise<void> {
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
          ...photoField(target.photo),
          ...picturesField(pictures.get(target.id)),
          results: sent.results,
          ...summaryField(before),
          turns: sendable(before.turns),
          ...traced(analytics, target),
        },
        abort.signal
      );
      target.request = null;
      if (!response.ok || !response.body) {
        await failed(state, target, response, true);
        // Expired or already used: this envelope can never answer.
        gone = response.status === 410 || response.status === 409;
        return;
      }
      unanswered.delete(target.id);
      await consume(target, response.body, [...sent.messages]);
    } catch (caught) {
      target.request = null;
      if (abort.signal.aborted) target.status = 'stopped';
      else markBroken(target, caught, host.lost);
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

  function stop(): void {
    generation++;
    queued = null;
    controller?.abort();
    preparing?.abort();
    const held = dropLoading(state.exchanges);
    if (held) {
      stopped = held;
      changed();
    }
  }

  function show(shownChat: Conversation): void {
    state.fill = chatFill(shownChat);
    const shown = restoredExchanges(shownChat, () => nextId++);
    state.earlier = shown.earlier;
    state.exchanges = shown.exchanges;
    changed();
  }

  function restore(): void {
    if (state.exchanges.length === 0) show(chat());
  }

  async function retry(
    page: string,
    refresh?: (command: AskCommand) => Promise<AskCommand | null>
  ): Promise<void> {
    const last = state.exchanges.at(-1);
    if (!last || controller) return;
    const sent = unanswered.get(last.id);
    if (sent) {
      last.retried = true;
      controller = new AbortController();
      await resume(last, sent, controller);
      return;
    }
    // Its question asked again could propose the same changes again, or go without its photo.
    if (last.applied || last.photoGone) return;
    const command = last.command && refresh ? await refresh(last.command) : last.command;
    if (command === null || state.exchanges.at(-1) !== last || busy()) return;
    if (last.stored) keep(withoutLastTurn(chat()));
    state.exchanges.pop();
    await ask(last.question, page, command, last.photo, true);
  }

  function open(next: Conversation): void {
    stop();
    unanswered.clear();
    pictures.clear();
    keep(next, false);
    show(next);
  }

  const newChat = (): void => open(newConversation(host.newId));

  function sendFeedback(
    target: Exchange,
    value: 1 | -1,
    detail?: FeedbackDetail
  ): Promise<boolean> {
    const sending = feedbackToSend(target, value, detail);
    if (!sending) return Promise.resolve(false);
    if (!sending.why) {
      target.feedback = value;
      changed();
    }
    const { analytics } = host.settings();
    const { sessionId } = chat();
    const { traceId, why } = sending;
    return arrived(post({ op: 'feedback', sessionId, traceId, value, analytics, ...why }));
  }

  return {
    restore,
    ask,
    answerRequest,
    stop,
    retry,
    newChat,
    open,
    chatId: () => chat().sessionId,
    compact,
    canCompact,
    sendFeedback,
    busy,
  };
}
