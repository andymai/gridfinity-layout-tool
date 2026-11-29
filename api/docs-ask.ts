import { createHmac, randomUUID } from 'crypto';
import Anthropic from '@anthropic-ai/sdk';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { AskCommand } from './lib/agent/index.js';
import { runAgent } from './lib/docsAsk/agent.js';
import type { AgentEvent, AgentProgress, AgentResult } from './lib/docsAsk/agent.js';
import { resting, roundBudget } from './lib/docsAsk/budget.js';
import { clientToolsFor } from './lib/docsAsk/clientTools.js';
import type { ClientResult } from './lib/docsAsk/clientTools.js';
import { KEEP_TURNS } from './lib/docsAsk/compact.js';
import { condenseChat } from './lib/docsAsk/condense.js';
import { signedCopy } from './lib/docsAsk/copies.js';
import {
  MAX_CHAT_TURNS,
  TURN_VERSION,
  askRequestSchema,
  awaitedCalls,
  chainHead,
  checkChain,
  compactRequestSchema,
  feedbackRequestSchema,
  pendingMessages,
  rebuildMessages,
  resumeRequestSchema,
  turnSignature,
  userTurn,
} from './lib/docsAsk/history.js';
import type { ChatSummary, StoredTurn } from './lib/docsAsk/history.js';
import { claimNonce, pendingCheck, pendingSignature } from './lib/docsAsk/pending.js';
import { prepareChat, toolRunner } from './lib/docsAsk/prepare.js';
import type { PreparedChat } from './lib/docsAsk/prepare.js';
import { DISCUSSIONS_URL } from './lib/docsAsk/prompt.js';
import {
  MAX_BODY_BYTES,
  MAX_COMPACT_BODY_BYTES,
  SIZE_BUDGET_TOKENS,
  chatSize,
  estimateTokens,
  messageTokens,
  requestTokens,
  roundTokens,
} from './lib/docsAsk/size.js';
import { toolDefinitions } from './lib/docsAsk/tools.js';
import type { Door } from './lib/docsAsk/tools.js';
import { sendAskFeedback, sendAskTrace, sendCompactionTrace } from './lib/docsAsk/traces.js';
import { logger } from './lib/logger.js';
import { checkRateLimit, getClientIP, getRedis } from './lib/rateLimit.js';
import {
  ErrorCode,
  methodNotAllowed,
  rateLimited,
  sendError,
  serviceUnavailable,
} from './lib/shared.js';

// Each door has its own switch: Ask AI in the app stays off until it is set.
function enabled(door: Door): boolean {
  const flag =
    door === 'app' ? process.env.APP_ASSISTANT_ENABLED : process.env.DOCS_ASSISTANT_ENABLED;
  return flag === 'true' && Boolean(process.env.ANTHROPIC_API_KEY);
}

function doorOf(value: unknown): Door {
  return value === 'app' ? 'app' : 'docs';
}

// The browser panel is same-origin, so a request from another site is a
// script spending this site's budget. Comparing with Host and not with a
// fixed list lets every domain of one deployment in, branch aliases too.
function originAllowed(req: VercelRequest): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  if (process.env.VERCEL_ENV !== 'production' && /^http:\/\/localhost(:\d+)?$/.test(origin))
    return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function derivedKey(purpose: string): string | null {
  const salt = process.env.TOKEN_SALT;
  return salt ? createHmac('sha256', salt).update(purpose).digest('hex') : null;
}

// A key for each door, so a turn signed for one door does not replay in the
// other, where its tools and its context differ.
const turnKey = (door: Door): string | null =>
  derivedKey(door === 'app' ? 'app-ask turn signature' : 'docs-ask turn signature');
const pendingKey = (door: Door): string | null =>
  derivedKey(door === 'app' ? 'app-ask pending signature' : 'docs-ask pending signature');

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

const resting429 = (res: VercelResponse): VercelResponse =>
  res.status(429).json({ error: 'Ask AI is off until tomorrow', code: 'RESTING' });

const repeated = (res: VercelResponse): VercelResponse =>
  sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'A turn repeats in the chat');

// The docs hand changes to the app, so they offer them only while the app door is on.
const changesOn = (door: Door): boolean => door === 'app' || enabled('app');

function bodyBytes(req: VercelRequest): number {
  const declared = Number(req.headers['content-length'] ?? 0);
  return Math.max(declared, Buffer.byteLength(JSON.stringify(req.body ?? null)));
}

function lastText(messages: readonly unknown[]): string {
  const last = messages.at(-1);
  return (Array.isArray(last) ? (last as { type?: unknown; text?: unknown }[]) : [])
    .flatMap((block) =>
      block.type === 'text' && typeof block.text === 'string' ? [block.text] : []
    )
    .join('');
}

function writeEvent(res: VercelResponse, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function handleStatus(req: VercelRequest, res: VercelResponse): Promise<VercelResponse> {
  res.setHeader('Cache-Control', 'no-store');
  const door = doorOf(req.query.door);
  if (!enabled(door)) return res.status(200).json({ enabled: false, resting: false });
  return res.status(200).json({ enabled: true, resting: await resting(door) });
}

async function handleFeedback(req: VercelRequest, res: VercelResponse): Promise<VercelResponse> {
  const limit = await checkRateLimit(getClientIP(req), 'docs.feedback');
  if (!limit.allowed) return rateLimited(res, limit.retryAfterSeconds);
  const body = feedbackRequestSchema.safeParse(req.body);
  if (!body.success) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid feedback');
  if (body.data.analytics) sendAskFeedback(body.data.sessionId, body.data.traceId, body.data.value);
  return res.status(204).end();
}

type Messages = Parameters<typeof runAgent>[0]['messages'];
type Chat = Extract<PreparedChat, { ok: true }>;

interface TurnRequest {
  readonly door: Door;
  readonly sessionId: string;
  readonly analytics: boolean;
  readonly question: string;
  readonly page: string;
  /** The locale the docs answer in, already resolved. */
  readonly locale: string;
  /** A task command from the app panel's command menu. */
  readonly command?: AskCommand;
  /** The chat before this turn, as the server verified and rebuilt it. */
  readonly chat: Chat;
  readonly messages: Messages;
  /** The request's size as the handler counted it, a floor for each round's check. */
  readonly floor: number;
  /** What the turn holds from before a resume. */
  readonly earlier: {
    readonly messages: readonly unknown[];
    readonly results: readonly ClientResult[];
    readonly rounds: number;
  };
}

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

/** The chat's size after this turn, counted the way the next question's check counts it. */
function sizeAfter(turn: TurnRequest, stored: StoredTurn | null, tokens: number | undefined) {
  const { chat } = turn;
  if (stored === null) return chatSize(chat.tokens);
  const next = rebuildMessages(
    chat.source.corpus,
    [stored],
    chat.run,
    chat.source.locale,
    () => true,
    clientToolsFor(turn.door),
    turn.door
  );
  const counted = requestTokens(chat.source.corpus, chat.tools, [...chat.history, ...next]);
  return chatSize(Math.max(tokens ?? 0, counted));
}

/**
 * Streams one request of a turn. It ends with done and the signed turn, or,
 * when the model calls a browser tool, with pending: the signed envelope that
 * the panel sends back with the reader's results.
 */
async function streamTurn(res: VercelResponse, turn: TurnRequest): Promise<undefined> {
  const { source, run, tools, head, dropped } = turn.chat;
  const sent: unknown[] = [...turn.earlier.messages];
  const traceId = randomUUID();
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

  const progress: AgentProgress = { generations: [], steps: [], links: [] };
  const notices = new Set<string>();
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
        if (event.type === 'notice') notices.add(event.code);
        writeEvent(res, event.type, event);
      },
      budget: roundBudget(turn.door),
      progress,
      signal: abort.signal,
      clientTools: clientToolsFor(turn.door),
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
    };
    const results = turn.earlier.results;
    const tokens = roundTokens(result.generations.at(-1));
    const key = turnKey(turn.door);
    const envelopeKey = pendingKey(turn.door);
    if (result.pending !== null) {
      if (envelopeKey === null) throw new Error('No key to sign a pending turn');
      const pending = {
        ...fields,
        messages: sent,
        results: [...results],
        rounds: result.pending.rounds,
        tokens: tokens ?? turn.floor,
        issuedAt: Date.now(),
        nonce: randomUUID(),
      };
      writeEvent(res, 'pending', {
        traceId,
        calls: result.pending.calls,
        pending: { ...pending, signature: pendingSignature(envelopeKey, pending, head) },
      });
    } else {
      // An empty answer, from a refusal or the cap, must not become history. A
      // turn that the size check stopped ends with the answer that it has so far.
      const answer = notices.has('tooLong') ? lastText(sent) : result.answer;
      const answered = answer.trim() !== '';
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
          turn,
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
  });
  return undefined;
}

async function handleAsk(
  req: VercelRequest,
  res: VercelResponse
): Promise<VercelResponse | undefined> {
  const door = doorOf((req.body as { door?: unknown } | undefined)?.door);
  const limit = await checkRateLimit(getClientIP(req), door === 'app' ? 'app.ask' : 'docs.ask');
  if (!limit.allowed)
    return rateLimited(res, limit.retryAfterSeconds, 'Too many questions. Try again later.');
  const body = askRequestSchema.safeParse(req.body);
  if (!body.success) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid question');
  if (await resting(door)) return resting429(res);
  const { sessionId, question, page, summary, turns, analytics, command } = body.data;
  // Commands come from the app panel's menu; the docs door takes none, so its requests stay as they were.
  if (command !== undefined && door !== 'app') {
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid question');
  }
  // The reply adds a turn, which must still fit for the compact op.
  if (turns.length >= MAX_CHAT_TURNS) return tooLong(res);
  const chat = await prepare(door, sessionId, summary, turns, body.data.locale);
  if (!chat.ok) return repeated(res);
  const locale = chat.source.locale(body.data.locale);
  const asked = userTurn(chat.source.corpus, question, page, locale, door, command);
  // The model never sees a chat past the budget; the panel condenses it first.
  const floor = chat.tokens + estimateTokens(asked);
  if (floor > SIZE_BUDGET_TOKENS) return tooLong(res);
  return streamTurn(res, {
    door,
    sessionId,
    analytics,
    question,
    page,
    locale,
    ...(command === undefined ? {} : { command }),
    chat,
    messages: [...chat.history, ...asked],
    floor,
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
  res: VercelResponse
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
  const awaited = awaitedCalls(pending, clientToolsFor(door));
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
  if (await resting(door)) return resting429(res);
  const chat = await prepare(door, sessionId, summary, turns, pending.locale);
  if (!chat.ok) return repeated(res);
  const { source, run } = chat;
  const current = pendingMessages(source.corpus, pending, results, run, clientToolsFor(door), door);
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
    question: pending.question,
    page: pending.page,
    locale: pending.locale,
    ...(pending.command === undefined ? {} : { command: pending.command }),
    chat,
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
async function handleCompact(req: VercelRequest, res: VercelResponse): Promise<VercelResponse> {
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
  if (await resting(door)) return resting429(res);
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
  const keep = whole ? 0 : KEEP_TURNS;
  if (chain.turns.length <= keep && !(whole && chain.summary)) {
    return res
      .status(409)
      .json({ error: 'The chat has nothing to condense yet.', code: 'NOTHING_TO_CONDENSE' });
  }
  const verified = chain.turns;
  const { source, run } = await toolRunner(verified, verified.at(-1)?.locale ?? 'en');
  const result = await condenseChat({
    client: new Anthropic(),
    key,
    door: origin.door,
    sessionId,
    corpus: source.corpus,
    run,
    localeOf: (locale: string) => source.locale(locale),
    tools: toolDefinitions(source.corpus, changesOn(door), door),
    turns: verified,
    keep,
    previous: chain.summary,
    focus: body.data.focus || undefined,
    budget: roundBudget(door),
    signal: AbortSignal.timeout(SUMMARY_DEADLINE_MS),
  });
  if (!result.ok) {
    if (result.reason === 'resting') return resting429(res);
    return sendError(res, 502, ErrorCode.SERVER_ERROR, 'Ask AI could not condense the chat.');
  }
  if (body.data.analytics) {
    sendCompactionTrace({
      traceId: randomUUID(),
      door,
      sessionId,
      condensed: result.condensed,
      generation: result.generation,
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
    if (req.method === 'GET') return await handleStatus(req, res);
    if (!enabled(doorOf((req.body as { door?: unknown } | undefined)?.door))) {
      return serviceUnavailable(res, 'Ask AI is not available.');
    }
    if (!originAllowed(req)) return sendError(res, 403, ErrorCode.UNAUTHORIZED, 'Wrong origin');
    const op = (req.body as { op?: unknown } | undefined)?.op;
    // A reply can push a chat past the ask cap; compaction must still take it.
    if (bodyBytes(req) > (op === 'compact' ? MAX_COMPACT_BODY_BYTES : MAX_BODY_BYTES))
      return tooLong(res);
    if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
      return sendError(res, 415, ErrorCode.VALIDATION_ERROR, 'Send JSON');
    }
    if (op === 'feedback') return await handleFeedback(req, res);
    if (op === 'resume') return await handleResume(req, res);
    if (op === 'compact') return await handleCompact(req, res);
    return await handleAsk(req, res);
  } catch (error) {
    logger.error('Docs ask handler error', {
      error: error instanceof Error ? error.message : String(error),
    });
    if (!res.headersSent) return sendError(res, 500, ErrorCode.SERVER_ERROR, 'Ask AI failed');
    res.end();
  }
}
