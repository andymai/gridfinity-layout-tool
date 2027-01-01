import {
  compactFields,
  askFields,
  canCondense,
  chatFields,
  chatFill,
  condensesFirst,
  reportedSize,
  condensedOf,
  moveEarlier,
} from './condense';
import {
  condensed,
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
import type { AskOrigin } from '@/agent/contract/askFacts';
import type { AskCommand } from '@/agent/contract/commands';
import type { FeedbackDetail } from '@/agent/contract/feedback';
import {
  STREAM_NOTICES,
  compactFailure,
  dropLoading,
  dropRequest,
  cutStreamNotice,
  errorNotice,
  exchange,
  markAnswered,
  markBroken,
  arrived,
  failed,
  feedbackToSend,
  gaveNothing,
  goesAgain,
  noteRest,
  noteStart,
  photoField,
  poster,
  callsOf,
  isDecided,
  keptTurn,
  lastSent,
  loadingRequest,
  localExchange,
  noteEvent,
  noteMessage,
  restoredExchanges,
  resultsOf,
  settleSteps,
  unavailableCall,
} from './exchange';
import type { PassedRequest } from './exchange';
import { takeFirstRead } from '@/agent/client/firstRead';
import { noteCreditsBack, noteLevel } from './level';
import { picturesField, takePictures, type HeldPictures } from '@/agent/client/pictures';
import { followReasoning } from './reasoning';
import { readEvents } from './stream';
import { traceFields } from './askFacts';
import { createReviews, passRequests } from './review';
import type {
  AskedPart,
  AskPhoto,
  CompactEnd,
  Exchange,
  HeldResume,
  NoticeCode,
  PreparedCall,
  RequestAnswer,
  Session,
  SessionHost,
} from './sessionTypes';

type Say = NonNullable<SessionHost['said']>;

export type * from './sessionTypes';

export { costLineDue, isLive, isWorking, lastSent, thanksLineDue } from './exchange';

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
  const canCompact = (): boolean => !busy() && canCondense(chat().turns.length, state.fill);

  // Condensing signs the chain again, which moves the head that a waiting
  // request or a saved envelope signed, so neither can go on after it.
  function abandonOpen(): void {
    queued = null;
    pass();
    for (const id of unanswered.keys()) {
      const target = state.exchanges.find((item) => item.id === id);
      if (target?.applied) target.notice = 'appliedNoAnswer';
    }
    unanswered.clear();
  }

  async function condense(focus: string | undefined, signal: AbortSignal): Promise<CompactEnd> {
    const started = generation;
    abandonOpen();
    const before = chat();
    const { analytics } = host.settings();
    state.compacting = true;
    changed();
    try {
      const response = await post({ ...compactFields(before, focus), analytics }, signal);
      const body: unknown = await response.json().catch(() => null);
      if (started !== generation || chat() !== before) return 'ended';
      noteRest(state, body);
      if (response.status === 409 && (body as { code?: unknown } | null)?.code === 'UNVERIFIED') {
        restart(before.turns.length + (before.summary ? 1 : 0));
        return 'ended';
      }
      const next = response.ok ? condensedOf(body) : null;
      if (next === null) return state.resting ? 'ended' : compactFailure(body);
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
    const abort = (controller = new AbortController());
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

  async function prepare(current: Exchange, calls: unknown, ticket?: unknown): Promise<void> {
    const started = generation;
    const asked = callsOf(calls, ticket);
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
    if (prepared.length > 0 && prepared.every(isDecided)) void answerRequest(current, {});
  }

  /** `host.said` for a request that starts now, which says nothing once the account is another one. */
  function sayFor(): Say {
    const asked = host.account?.();
    return (body) => {
      if (asked === undefined || host.account?.() === asked) host.said?.(body);
    };
  }

  /** Reads one response stream into the exchange: a whole turn, or the rest of one after a resume. */
  async function consume(
    current: Exchange,
    body: ReadableStream<Uint8Array>,
    messages: unknown[],
    say: Say,
    passed: PassedRequest | null = null
  ): Promise<void> {
    current.status = 'streaming';
    changed();
    const reasoning = followReasoning(current);
    let overBudget = false;
    for await (const { event, data } of readEvents(body)) {
      const payload = data as Record<string, unknown>;
      if (!reasoning(event, payload)) continue;
      noteLevel(current, event, payload, host);
      if (event === 'start') {
        current.traceId = typeof payload.traceId === 'string' ? payload.traceId : null;
        if (typeof payload.dropped === 'number' && payload.dropped > 0) {
          restart(payload.dropped);
          current.notice = 'earlierDropped';
        }
      } else if (event === 'message') {
        messages.push(payload.content);
        noteMessage(current, messages);
      } else if (event === 'notice' && typeof payload.code === 'string') {
        current.notice = STREAM_NOTICES.has(payload.code) ? (payload.code as NoticeCode) : null;
        noteRest(state, payload, current);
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
        current.request = loadingRequest(payload.pending, messages);
        void prepare(current, payload.calls, payload.photoTrace);
      } else if (event === 'done') {
        say(payload);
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
      } else {
        noteEvent(current, event, payload);
      }
      changed();
    }
    if (current.status === 'streaming') {
      current.status = 'error';
      current.notice = cutStreamNotice();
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
    askedAt?: AskedPart,
    origin?: AskOrigin,
    again?: 'retry' | 'moreEffort'
  ): Promise<boolean> {
    const text = question.trim();
    if (!text || controller) return false;
    // With the page, before any wait, so a tool switch meanwhile cannot pair them wrongly.
    const onScreen = host.onScreen?.();
    // Before any wait too, so the question goes for the price that the reader saw.
    const level = host.levelFor?.({ page, photo }, again === 'moreEffort');
    const started = generation;
    if (condensesFirst(chat().turns.length, state.fill, level?.level)) await compact();
    // New chat during the compaction ends this question too.
    if (busy() || started !== generation) return false;
    const passed = pass();
    const current = push(text, page, command, photo);
    if (level) current.asked = level;
    noteStart(current, askedAt, origin, again ? 'retried' : host.countQuestion?.());
    const { analytics, locale } = host.settings();
    const before = chat();
    current.personal = askShares(before, state.exchanges, command, photo);
    const abort = (controller = new AbortController());
    changed();
    const send = (): Promise<Response> => {
      const now = chat();
      return post(
        {
          ...askFields(now, current, locale),
          // JSON drops it when undefined. A Retry asks again, so it reads the screen as it is then.
          onScreen,
          // Condensing moves the head that the envelope signed.
          ...(passed && now === before ? { passed: passed.request.pending } : {}),
          ...traced(analytics, current),
        },
        abort.signal
      );
    };
    const say = sayFor();
    try {
      const reading = takeFirstRead(host, before, current, abort.signal);
      if (reading) await reading;
      let response = await send();
      // A chat that grew past the budget in one turn condenses, and the question goes again once.
      if (
        response.status === 413 &&
        chat().turns.length > 0 &&
        (await condense(undefined, abort.signal)) === 'done'
      )
        response = await send();
      if (!response.ok || !response.body) {
        await failed(state, current, response, false, say);
        return true;
      }
      await consume(current, response.body, [], say, passed);
    } catch (caught) {
      // A stopped question takes no answer for a request that it had asked.
      if (abort.signal.aborted) dropRequest(current);
      else markBroken(current, caught, host.lost);
    } finally {
      settle(current);
    }
    return true;
  }

  function answerHere(question: string, page: string, text: string): boolean {
    if (busy()) return false;
    state.exchanges.push(localExchange(nextId++, question.trim(), page, text));
    changed();
    return true;
  }

  const { review, answerReview } = createReviews({
    host,
    changed,
    busy,
    claim: () => (controller = new AbortController()).signal,
    settle,
  });

  async function answerRequest(target: Exchange, answer: RequestAnswer): Promise<void> {
    const request = target.request;
    if (request?.review) return answerReview(target, answer);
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
      await resultsOf(request.calls, answer, host, abort.signal)
    );
    markAnswered(target, request.calls, results, host.declinedLabel);
    host.answered?.(request.calls, results);
    await resume(target, { pending: request.pending, results, messages: request.messages }, abort);
  }

  async function resume(target: Exchange, sent: HeldResume, abort: AbortController): Promise<void> {
    target.status = 'waiting';
    target.notice = null;
    delete target.moreAt;
    const { analytics } = host.settings();
    const before = chat();
    changed();
    let gone = false;
    const say = sayFor();
    try {
      const response = await post(
        {
          op: 'resume',
          ...chatFields(before),
          pending: sent.pending,
          ...photoField(target.photo),
          ...picturesField(pictures.get(target.id)),
          results: sent.results,
          ...traced(analytics, target),
        },
        abort.signal
      );
      target.request = null;
      if (!response.ok || !response.body) {
        const notice = await failed(state, target, response, true, say);
        // Expired, already used, or with nothing that will pay for it: this envelope can never answer.
        gone = response.status === 410 || response.status === 409 || notice === 'allowanceOver';
        return;
      }
      unanswered.delete(target.id);
      await consume(target, response.body, [...sent.messages], say);
    } catch (caught) {
      target.request = null;
      if (abort.signal.aborted) target.status = 'stopped';
      else markBroken(target, caught, host.lost);
    } finally {
      if (goesAgain(target, gone)) unanswered.set(target.id, sent);
      else if (gone) unanswered.delete(target.id);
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
    refresh?: (command: AskCommand) => Promise<AskCommand | null>,
    moreEffort = false
  ): Promise<NoticeCode | null> {
    const last = lastSent(state.exchanges);
    if (!last || controller) return null;
    const sent = unanswered.get(last.id);
    if (sent) {
      last.retried = true;
      controller = new AbortController();
      await resume(last, sent, controller);
      return null;
    }
    // Its question asked again could propose the same changes again, or go without its photo.
    if (last.applied || last.photoGone) return null;
    const command = last.command && refresh ? await refresh(last.command) : last.command;
    if (command === null || lastSent(state.exchanges) !== last || busy()) return null;
    const before = chat();
    const without = last.stored ? withoutLastTurn(before) : before;
    if (last.stored) keep(without);
    state.exchanges.splice(state.exchanges.indexOf(last), 1);
    const { question, photo, askedAt, origin } = last;
    const again = moreEffort ? 'moreEffort' : 'retry';
    const took = await ask(question, page, command, photo, askedAt, origin, again);
    // In a chat that changed meanwhile, the old turn no longer fits the signed ones.
    if (!moreEffort || chat() !== without) return null;
    const tried = took ? lastSent(state.exchanges) : undefined;
    if (tried && !gaveNothing(tried)) return null;
    keep(before);
    if (tried) state.exchanges.splice(state.exchanges.indexOf(tried), 1);
    state.exchanges.push(last);
    changed();
    return tried?.notice ?? null;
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
      delete target.creditsBack;
      changed();
    }
    const { analytics } = host.settings();
    const { sessionId } = chat();
    const { traceId, why } = sending;
    const sent = post({ op: 'feedback', sessionId, traceId, value, analytics, ...why });
    if (why || value === 1 || !target.paid) return arrived(sent);
    return arrived(sent.then((response) => noteCreditsBack(target, response, changed)));
  }

  return {
    restore,
    ask,
    answerHere,
    answerRequest,
    review,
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
