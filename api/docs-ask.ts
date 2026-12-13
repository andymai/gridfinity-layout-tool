import { randomUUID } from 'crypto';
import Anthropic from '@anthropic-ai/sdk';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { AskCommand } from './_lib/agent/index.js';
import { changesOn, doorAccess, doorOf } from './_lib/docsAsk/access.js';
import { askStatus, rests, takeQuestion } from './_lib/docsAsk/dayLimits.js';
import { doorEffort, runAgent } from './_lib/docsAsk/agent.js';
import type { AgentEvent, AgentProgress, AgentResult } from './_lib/docsAsk/agent.js';
import { resting, roundBudget } from './_lib/docsAsk/budget.js';
import { clientToolsFor, type ClientResult } from './_lib/docsAsk/clientTools.js';
import { condenseChat, keptTurns } from './_lib/docsAsk/condense.js';
import { closedTurn } from './_lib/docsAsk/close.js';
import { handleFeedback } from './_lib/docsAsk/feedback.js';
import { signedCopy } from './_lib/docsAsk/copies.js';
import {
  MAX_CHAT_TURNS,
  TURN_VERSION,
  askRequestSchema,
  awaitedCalls,
  chainHead,
  checkChain,
  compactRequestSchema,
  pendingMessages,
  resumeRequestSchema,
  turnSignature,
  userTurn,
} from './_lib/docsAsk/history.js';
import type { ChatSummary, PendingTurn, StoredTurn } from './_lib/docsAsk/history.js';
import { pendingKey, turnKey } from './_lib/docsAsk/keys.js';
import { claimNonce, nextTrace, pendingCheck, pendingSignature } from './_lib/docsAsk/pending.js';
import { originAllowed } from './_lib/docsAsk/origin.js';
import { noteOf, readPhoto, resumedPhoto } from './_lib/docsAsk/photo.js';
import type { SentPhoto } from './_lib/docsAsk/photo.js';
import { prepareChat, sizeAfter, toolRunner } from './_lib/docsAsk/prepare.js';
import type { PreparedChat } from './_lib/docsAsk/prepare.js';
import { DISCUSSIONS_URL } from './_lib/docsAsk/prompt.js';
import {
  SIZE_BUDGET_TOKENS,
  bodyBytes,
  chatSize,
  messageTokens,
  overBodyCap,
  roundTokens,
} from './_lib/docsAsk/size.js';
import { handleTitle } from './_lib/docsAsk/title.js';
import { toolDefinitions } from './_lib/docsAsk/tools.js';
import type { Door } from './_lib/docsAsk/tools.js';
import { sendAskTrace, sendCompactionTrace } from './_lib/docsAsk/traces.js';
import { logger } from './_lib/logger.js';
import { checkRateLimit, getClientIP, getRedis } from './_lib/rateLimit.js';
import {
  ErrorCode,
  methodNotAllowed,
  rateLimited,
  sendError,
  serviceUnavailable,
} from './_lib/shared.js';

// The function stops at 120 s (vercel.json). A summary call that the reader
// left runs on, so that its true usage is charged, and ends before that limit
// so that its charge still lands.
const SUMMARY_DEADLINE_MS = 100_000;

const tooLong = (res: VercelResponse): VercelResponse =>
  sendError(
    res,
    413,
    ErrorCode.SIZE_LIMIT,
    'The conversation is too long. Condense it or start a new chat.'
  );

const repeated = (res: VercelResponse): VercelResponse =>
  sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'A turn repeats in the chat');

// JSON.stringify leaves U+2028 and U+2029 raw. A reader that splits lines on
// them loses the event, and its turn then fails its signature.
const SEPARATORS = /[\u2028\u2029]/g;
const escapeSeparator = (char: string): string => (char === '\u2028' ? '\\u2028' : '\\u2029');

function writeEvent(res: VercelResponse, event: string, data: unknown): void {
  res.write(
    `event: ${event}\ndata: ${JSON.stringify(data).replace(SEPARATORS, escapeSeparator)}\n\n`
  );
}

type Messages = Parameters<typeof runAgent>[0]['messages'];
type Chat = Extract<PreparedChat, { ok: true }>;

interface TurnRequest {
  readonly door: Door;
  readonly sessionId: string;
  readonly analytics: boolean;
  /** The app door answered a staff account in staff mode. */
  readonly staff: boolean;
  readonly question: string;
  readonly page: string;
  /** The locale the docs answer in, already resolved. */
  readonly locale: string;
  /** A task command from the app panel's command menu. */
  readonly command?: AskCommand;
  /** The photo that the model sees with this turn's question; the turn keeps only its note. */
  readonly photo?: SentPhoto;
  /** The chat before this turn, as the server verified and rebuilt it. */
  readonly chat: Chat;
  /** The summary and turns that the panel sent, before the server verified them. */
  readonly sent: number;
  readonly messages: Messages;
  /** The request's size as the handler counted it, a floor for each round's check. */
  readonly floor: number;
  /** Gives the question back to the asker's day, for a question that no model call answered. */
  readonly giveBack?: () => Promise<void>;
  /** The turn of a request that the reader passed with this question, signed before it. */
  readonly closed?: StoredTurn;
  /** What the turn holds from before a resume. */
  readonly earlier: {
    readonly messages: readonly unknown[];
    readonly results: readonly ClientResult[];
    readonly rounds: number;
    readonly trace?: PendingTurn['trace'];
  };
}

const sentCount = (summary: ChatSummary | undefined, turns: readonly StoredTurn[]): number =>
  turns.length + (summary ? 1 : 0);

function prepare(
  door: Door,
  sessionId: string,
  summary: ChatSummary | undefined,
  turns: readonly StoredTurn[],
  locale: string
): Promise<PreparedChat> {
  return prepareChat({
    turns,
    summary,
    locale,
    door,
    sessionId,
    key: turnKey(door),
    changes: changesOn(door),
  });
}

/**
 * Streams one request of a turn. It ends with done and the signed turn, or,
 * when the model calls a browser tool, with pending: the signed envelope that
 * the panel sends back with the reader's results.
 */
async function streamTurn(res: VercelResponse, turn: TurnRequest): Promise<undefined> {
  const { source, run, tools, head, dropped } = turn.chat;
  const sent: unknown[] = [...turn.earlier.messages];
  const traceId = turn.earlier.trace?.id ?? randomUUID();
  const started = performance.now();
  const abort = new AbortController();
  // The request ended when its body was read; only the response closes when the reader leaves.
  res.on('close', () => {
    if (!res.writableEnded) abort.abort();
  });
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
  });
  writeEvent(res, 'start', {
    traceId,
    corpus: source.corpus.version,
    ...(dropped > 0 ? { dropped } : {}),
  });
  if (turn.closed !== undefined) {
    // The panel holds the messages already, as it does for a done turn.
    const { messages: _held, ...closed } = turn.closed;
    writeEvent(res, 'closed', { turn: closed });
  }

  const progress: AgentProgress = { generations: [], steps: [], links: [] };
  let error: string | null = null;
  let result: AgentResult | null = null;
  try {
    result = await runAgent({
      client: new Anthropic(),
      corpus: source.corpus,
      tools,
      messages: turn.messages,
      locale: turn.locale,
      run,
      send: (event: AgentEvent) => {
        if (event.type === 'message') sent.push(event.content);
        writeEvent(res, event.type, event);
      },
      budget: roundBudget(turn.door),
      progress,
      signal: abort.signal,
      clientTools: clientToolsFor(turn.door),
      effort: doorEffort(turn.door),
      firstRound: turn.earlier.rounds,
      clientResults: turn.earlier.results.length,
      sizeBudget: SIZE_BUDGET_TOKENS,
      sizeFloor: turn.floor,
    });
    const fields = {
      question: turn.question,
      page: turn.page,
      locale: turn.locale,
      ...(turn.command === undefined ? {} : { command: turn.command }),
      ...(turn.photo === undefined ? {} : { photo: noteOf(turn.photo) }),
    };
    const results = turn.earlier.results;
    const tokens = roundTokens(result.generations.at(-1));
    const key = turnKey(turn.door);
    const envelopeKey = pendingKey(turn.door);
    if (result.pending !== null) {
      if (envelopeKey === null) throw new Error('No key to sign a pending turn');
      const seconds = (performance.now() - started) / 1000;
      const pending = {
        ...fields,
        messages: sent,
        results: [...results],
        rounds: result.pending.rounds,
        tokens: tokens ?? turn.floor,
        issuedAt: Date.now(),
        nonce: randomUUID(),
        trace: nextTrace(turn.earlier.trace, traceId, seconds, progress),
      };
      writeEvent(res, 'pending', {
        traceId,
        calls: result.pending.calls,
        pending: { ...pending, signature: pendingSignature(envelopeKey, pending, head) },
      });
    } else {
      // An empty answer, from a refusal, the cap or the size check, must not become history.
      const answered = result.answer.trim() !== '';
      const stored = signedCopy(
        {
          ...fields,
          v: TURN_VERSION,
          messages: sent,
          ...(results.length > 0 ? { results } : {}),
          ...(tokens === undefined ? {} : { tokens }),
        },
        turn.door,
        run
      );
      const signature = key === null || !answered ? null : turnSignature(key, stored, head);
      const { messages: storedMessages, ...rest } = stored;
      writeEvent(res, 'done', {
        traceId,
        stopReason: result.stopReason,
        // A compact copy differs from what streamed, so the panel keeps these messages.
        turn: { ...rest, ...(stored.compact ? { messages: storedMessages } : {}), signature },
        size: sizeAfter(
          turn.chat,
          turn.door,
          signature === null ? null : ({ ...stored, signature } as StoredTurn),
          tokens
        ),
      });
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
    if (!abort.signal.aborted) {
      logger.error('Docs ask failed', {
        error,
        status: caught instanceof Anthropic.APIError ? caught.status : undefined,
      });
      writeEvent(res, 'error', {
        code: caught instanceof Anthropic.RateLimitError ? 'busy' : 'failed',
      });
    }
  } finally {
    res.end();
  }
  // A reader who stopped the answer chose that, so only an answer that the server did not start goes back.
  const unanswered = progress.generations.length === 0 && !abort.signal.aborted;
  if (unanswered) await turn.giveBack?.().catch(() => undefined);
  if (!turn.analytics) return undefined;
  const answer = result?.answer ?? '';
  sendAskTrace({
    traceId,
    door: turn.door,
    sessionId: turn.sessionId,
    question: turn.question,
    page: turn.page,
    locale: turn.locale,
    corpusVersion: source.corpus.version,
    answer,
    steps: progress.steps,
    links: progress.links,
    docGap: answer.includes(DISCUSSIONS_URL),
    latencySeconds: (performance.now() - started) / 1000,
    error: abort.signal.aborted ? 'aborted by the reader' : error,
    generations: progress.generations,
    chat: { sent: turn.sent, dropped },
    photo: turn.photo !== undefined,
    staff: turn.staff,
    earlier: turn.earlier.trace,
    waitsFor: error === null ? result?.pending?.calls.map((call) => call.name) : undefined,
  });
  return undefined;
}

async function handleAsk(
  req: VercelRequest,
  res: VercelResponse,
  staff: boolean
): Promise<VercelResponse | undefined> {
  const door = doorOf((req.body as { door?: unknown } | undefined)?.door);
  const limit = await checkRateLimit(getClientIP(req), door === 'app' ? 'app.ask' : 'docs.ask');
  if (!limit.allowed)
    return rateLimited(res, limit.retryAfterSeconds, 'Too many questions. Try again later.');
  const body = askRequestSchema.safeParse(req.body);
  if (!body.success) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid question');
  if (await resting(door)) return rests(res);
  const { sessionId, question, page, summary, turns, analytics, command, passed } = body.data;
  // Commands and photos come from the app panel; the docs door takes neither.
  if ((command !== undefined || body.data.photo !== undefined) && door !== 'app') {
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid question');
  }
  const photo = body.data.photo && readPhoto(body.data.photo);
  if (photo === null) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid photo');
  // The reply adds a turn, which must still fit for the compact op.
  if (turns.length >= MAX_CHAT_TURNS) return tooLong(res);
  const closed =
    passed && closedTurn({ door, sessionId, summary, turns, pending: passed, now: Date.now() });
  const chat = await prepare(
    door,
    sessionId,
    summary,
    closed ? [...turns, closed] : turns,
    body.data.locale
  );
  if (!chat.ok) return repeated(res);
  const locale = chat.source.locale(body.data.locale);
  const asked = userTurn(chat.source.corpus, question, page, locale, door, command, photo);
  // The model never sees a chat past the budget; the panel condenses it first.
  const floor = chat.tokens + messageTokens(asked);
  if (floor > SIZE_BUDGET_TOKENS) return tooLong(res);
  // The last gate, so a question that another gate refuses does not use the asker's day.
  const giveBack = door !== 'app' || staff ? undefined : await takeQuestion(req);
  if (giveBack === null) return rests(res, 'DAILY_LIMIT');
  return streamTurn(res, {
    door,
    sessionId,
    analytics,
    staff,
    question,
    page,
    locale,
    ...(command === undefined ? {} : { command }),
    ...(photo === undefined ? {} : { photo }),
    chat,
    sent: sentCount(summary, turns),
    messages: [...chat.history, ...asked],
    floor,
    giveBack,
    // A closed turn after a turn that did not verify is dropped with it.
    ...(closed && chat.dropped === 0 ? { closed } : {}),
    earlier: { messages: [], results: [], rounds: 0 },
  });
}

/**
 * Goes on with a turn that waited for the reader's browser. Not counted
 * against the question limit: it continues a question that was counted, and
 * the turn's rounds and the daily spend still cap it.
 */
async function handleResume(
  req: VercelRequest,
  res: VercelResponse,
  staff: boolean
): Promise<VercelResponse | undefined> {
  const body = resumeRequestSchema.safeParse(req.body);
  if (!body.success) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid resume');
  const { door, sessionId, pending, results, summary, turns, analytics } = body.data;
  if (turns.length >= MAX_CHAT_TURNS) return tooLong(res);
  const key = pendingKey(door);
  const chainKey = turnKey(door);
  if (key === null || chainKey === null) return serviceUnavailable(res, 'Ask AI is not available.');
  const chain = checkChain(chainKey, sessionId, summary, turns);
  if (chain.repeated) return repeated(res);
  // The envelope signed the chain that it was asked from; a changed chain cannot go on.
  const head = chainHead(sessionId, summary, turns, chain.dropped);
  const check = pendingCheck(key, pending, Date.now(), head);
  if (check === 'forged')
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid pending turn');
  if (check === 'expired')
    return res.status(410).json({ error: 'This request expired. Ask again.', code: 'EXPIRED' });
  const clientTools = clientToolsFor(door);
  const awaited = awaitedCalls(pending, clientTools);
  const answered = new Set(results.map((result) => result.callId));
  if (
    awaited === null ||
    awaited.length === 0 ||
    answered.size !== results.length ||
    awaited.length !== results.length ||
    awaited.some((call) => !answered.has(call.id))
  ) {
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Give one result for each request');
  }
  const photo = resumedPhoto(body.data.photo, pending.photo);
  if (photo === null) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid photo');
  if (await resting(door)) return rests(res);
  const chat = await prepare(door, sessionId, summary, turns, pending.locale);
  if (!chat.ok) return repeated(res);
  const { source, run } = chat;
  const current = pendingMessages(source.corpus, pending, results, run, clientTools, door, photo);
  if (current === null) {
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'A result does not fit its request');
  }
  const claim = await claimNonce(
    getRedis(),
    pending.nonce,
    process.env.VERCEL_ENV === 'production',
    Date.now()
  );
  if (claim === 'unavailable') return serviceUnavailable(res, 'Ask AI cannot go on right now.');
  if (claim === 'used')
    return res.status(409).json({ error: 'This request already ran.', code: 'USED' });
  return streamTurn(res, {
    door,
    sessionId,
    analytics,
    staff,
    question: pending.question,
    page: pending.page,
    locale: pending.locale,
    ...(pending.command === undefined ? {} : { command: pending.command }),
    ...(photo === undefined ? {} : { photo }),
    chat,
    sent: sentCount(summary, turns),
    messages: [...chat.history, ...current],
    // The envelope signed what the turn's last round read and wrote; the new results follow it.
    floor: Math.max(
      chat.tokens + messageTokens(current),
      pending.tokens + messageTokens(current.slice(-1))
    ),
    earlier: {
      messages: pending.messages,
      results: [...pending.results, ...results],
      rounds: pending.rounds,
      ...(pending.trace === undefined ? {} : { trace: pending.trace }),
    },
  });
}

/**
 * Compaction in place: all but the last KEEP_TURNS signed turns become one
 * summary turn that the model writes and the server signs, so a panel can
 * never send a summary of its own. It runs as its own request, apart from any
 * answer, and counts against its own rate limit and the door's cap. A carry
 * verifies the chat with its own door's key and root, and condenses all of it
 * into a summary for the new chat. The size budget does not gate it: it is
 * what brings a chat back under the budget.
 */
async function handleCompact(
  req: VercelRequest,
  res: VercelResponse,
  staff: boolean
): Promise<VercelResponse> {
  const door = doorOf((req.body as { door?: unknown } | undefined)?.door);
  const bucket = door === 'app' ? 'app.compact' : 'docs.compact';
  const limit = await checkRateLimit(getClientIP(req), bucket);
  if (!limit.allowed)
    return rateLimited(res, limit.retryAfterSeconds, 'Too many requests. Try again later.');
  const body = compactRequestSchema.safeParse(req.body);
  if (!body.success) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid compaction');
  const { sessionId, summary, turns, from } = body.data;
  const origin = from ?? { door, sessionId };
  if (turns.length > MAX_CHAT_TURNS) return tooLong(res);
  const key = turnKey(door);
  const originKey = turnKey(origin.door);
  if (key === null || originKey === null)
    return serviceUnavailable(res, 'Ask AI is not available.');
  if (await resting(door)) return rests(res);
  const chain = checkChain(originKey, origin.sessionId, summary, turns);
  if (chain.repeated) return repeated(res);
  if (chain.dropped > 0 && chain.turns.length === 0 && chain.summary === undefined) {
    return res
      .status(409)
      .json({ error: 'The chat no longer verifies. Start a new chat.', code: 'UNVERIFIED' });
  }
  // A carry, or a chat that lost a turn, condenses all of it: kept turns
  // would no longer line up with the panel's.
  const whole = from !== undefined || chain.dropped > 0;
  const verified = chain.turns;
  // The source chat's tool rounds run again under its own door's rules.
  const { source, run } = await toolRunner(verified, verified.at(-1)?.locale ?? 'en', origin.door);
  const tools = toolDefinitions(source.corpus, changesOn(door), door);
  const localeOf = (locale: string) => source.locale(locale);
  const keep = whole ? 0 : keptTurns(chain, origin.door, run, source.corpus, tools, localeOf);
  if (verified.length <= keep && !(whole && chain.summary)) {
    return res
      .status(409)
      .json({ error: 'The chat has nothing to condense yet.', code: 'NOTHING_TO_CONDENSE' });
  }
  const result = await condenseChat({
    client: new Anthropic(),
    key,
    door: origin.door,
    sessionId,
    corpus: source.corpus,
    run,
    localeOf,
    tools,
    turns: verified,
    keep,
    previous: chain.summary,
    focus: body.data.focus || undefined,
    budget: roundBudget(door),
    signal: AbortSignal.timeout(SUMMARY_DEADLINE_MS),
  });
  if (!result.ok) {
    if (result.reason === 'resting') return rests(res);
    return sendError(res, 502, ErrorCode.SERVER_ERROR, 'Ask AI could not condense the chat.');
  }
  if (body.data.analytics) {
    sendCompactionTrace({
      traceId: randomUUID(),
      door,
      sessionId,
      condensed: result.condensed,
      generation: result.generation,
      staff,
    });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    summary: result.summary,
    turns: result.turns,
    size: chatSize(result.used),
    ...(chain.dropped > 0 ? { dropped: chain.dropped } : {}),
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET' && req.method !== 'POST') return methodNotAllowed(res, 'GET, POST');
  try {
    if (req.method === 'GET') {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(await askStatus(doorOf(req.query.door), req));
    }
    // A caller that staff mode turns away gets the same answer as a door that is off.
    const door = doorOf((req.body as { door?: unknown } | undefined)?.door);
    const access = await doorAccess(door, req);
    if (access === 'closed') return serviceUnavailable(res, 'Ask AI is not available.');
    const staff = access === 'staff';
    if (!originAllowed(req)) return sendError(res, 403, ErrorCode.UNAUTHORIZED, 'Wrong origin');
    const op = (req.body as { op?: unknown } | undefined)?.op;
    // A reply can push a chat past the ask cap; compaction must still take it.
    if (overBodyCap(bodyBytes(req), req.body, op)) return tooLong(res);
    if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
      return sendError(res, 415, ErrorCode.VALIDATION_ERROR, 'Send JSON');
    }
    if (op === 'feedback') return await handleFeedback(req, res);
    if (op === 'resume') return await handleResume(req, res, staff);
    if (op === 'compact') return await handleCompact(req, res, staff);
    if (op === 'title') return await handleTitle(req, res);
    return await handleAsk(req, res, staff);
  } catch (error) {
    logger.error('Docs ask handler error', {
      error: error instanceof Error ? error.message : String(error),
    });
    if (!res.headersSent) return sendError(res, 500, ErrorCode.SERVER_ERROR, 'Ask AI failed');
    res.end();
  }
}
