import { randomUUID } from 'crypto';
import Anthropic from '@anthropic-ai/sdk';
import type { VercelResponse } from '@vercel/node';
import type { AskCommand, OnScreen } from '../agent/index.js';
import { logger } from '../logger.js';
import { DEEP_MODEL, doorEffort, runAgent } from './agent.js';
import type { AgentEvent, AgentProgress, AgentResult } from './agent.js';
import { quickReserveUsd, roundBudget } from './budget.js';
import { clientToolsFor, photoScaleOf, type ClientResult } from './clientTools.js';
import { signedCopy } from './copies.js';
import { failureCode, failureDetail } from './failure.js';
import { TURN_VERSION, turnSignature } from './history.js';
import type { PendingTurn, StoredTurn } from './history.js';
import { pendingKey, turnKey } from './keys.js';
import type { TakeStepUp, TurnLevel } from './levels.js';
import type { Paid } from './paid.js';
import { nextTrace, pendingSignature } from './pending.js';
import { noteOf } from './photo.js';
import type { SentPhoto } from './photo.js';
import { sizeAfter } from './prepare.js';
import type { PanelSent, PreparedChat } from './prepare.js';
import { DISCUSSIONS_URL } from './prompt.js';
import { writeEvent } from './replies.js';
import { SIZE_BUDGET_TOKENS, roundTokens } from './size.js';
import type { Door } from './tools.js';
import { sendAskTrace } from './traces.js';

// The hold ends by itself then, and its credits go back.
const logSettleError = (caught: unknown): void => {
  logger.error('Credits settle failed', { error: String(caught) });
};

export type Messages = Parameters<typeof runAgent>[0]['messages'];
export type Chat = Extract<PreparedChat, { ok: true }>;
export type Asker = Pick<TurnRequest, 'staff' | 'paced' | 'takeStepUp'>;

export interface TurnRequest {
  readonly door: Door;
  readonly sessionId: string;
  readonly analytics: boolean;
  /** The app door answered a staff account in staff mode. */
  readonly staff: boolean;
  /** The day's share of the monthly budget applies; a staff account is not paced. */
  readonly paced: boolean;
  readonly takeStepUp: TakeStepUp;
  readonly question: string;
  readonly page: string;
  /** The locale the docs answer in, already resolved. */
  readonly locale: string;
  /** A task command from the app panel's command menu. */
  readonly command?: AskCommand;
  /** The photo that the model sees with this turn's question; the turn keeps only its note. */
  readonly photo?: SentPhoto;
  readonly onScreen?: OnScreen;
  /** The chat before this turn, as the server verified and rebuilt it. */
  readonly chat: Chat;
  readonly panel: PanelSent;
  readonly messages: Messages;
  /** The request's size as the handler counted it, a floor for each round's check. */
  readonly floor: number;
  /** Gives the question back to the asker's day, for a question that no model call answered. */
  readonly giveBack?: () => Promise<void>;
  /** The level of the first round, for a question that Quick can answer too. */
  readonly level?: TurnLevel;
  /** Credits pay for this question. */
  readonly paid?: Paid;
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

/** A turn that stops for another reason, such as a refusal or the daily cap, can hold text that is no answer. */
const ANSWERED = new Set<string | null>(['end_turn', 'max_tokens']);

/**
 * The credits that a paid request used. A question without an answer costs
 * nothing, and neither does one that Quick answered in the end. A reader who
 * stops the answer after its first words pays for it, or a client could read
 * each answer and leave before its end.
 */
function creditsUsed(
  { paid, earlier }: TurnRequest,
  result: AgentResult | null,
  stopped: boolean,
  wrote: boolean
): number {
  if (paid === undefined) return 0;
  if (result === null) return stopped && (wrote || earlier.rounds > 0) ? paid.credits : 0;
  const answered =
    result.pending !== null || (ANSWERED.has(result.stopReason) && result.answer.trim() !== '');
  return answered && result.level?.on !== 'quick' ? paid.credits : 0;
}

/**
 * Streams one request of a turn. It ends with done and the signed turn, or,
 * when the model calls a browser tool, with pending: the signed envelope that
 * the panel sends back with the reader's results.
 */
export async function streamTurn(res: VercelResponse, turn: TurnRequest): Promise<undefined> {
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
    ...(turn.level === undefined ? {} : { level: turn.level }),
  });
  if (turn.closed !== undefined) {
    // The panel holds the messages already, as it does for a done turn.
    const { messages: _held, ...closed } = turn.closed;
    writeEvent(res, 'closed', { turn: closed });
  }

  const progress: AgentProgress = { generations: [], steps: [], links: [] };
  let error: string | null = null;
  let result: AgentResult | null = null;
  let wrote = false;
  const deep = turn.level?.on === 'deep';
  try {
    result = await runAgent({
      client: new Anthropic(),
      corpus: source.corpus,
      door: turn.door,
      tools,
      messages: turn.messages,
      locale: turn.locale,
      run,
      send: (event: AgentEvent) => {
        if (event.type === 'message') sent.push(event.content);
        if (event.type === 'text') wrote = true;
        writeEvent(res, event.type, event);
      },
      budget: roundBudget(turn.paid === undefined ? turn.door : 'paid', turn.paced),
      ...(deep ? { model: DEEP_MODEL } : {}),
      ...(turn.level === undefined || deep
        ? {}
        : {
            quick: {
              budget: roundBudget('quick', turn.paced, quickReserveUsd),
              start: turn.level,
              takeStepUp: turn.takeStepUp,
            },
          }),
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
      ...(turn.onScreen === undefined ? {} : { onScreen: turn.onScreen }),
    };
    const results = turn.earlier.results;
    const tokens = roundTokens(result.generations.at(-1));
    const key = turnKey(turn.door);
    const envelopeKey = pendingKey(turn.door);
    const level = deep ? turn.level : result.level;
    const leveled = level === undefined ? {} : { level };
    const used = creditsUsed(turn, result, false, wrote);
    const paid = used === 0 ? {} : { paid: used };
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
        ...leveled,
        ...paid,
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
        ...leveled,
        ...paid,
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
    error = failureDetail(caught);
    if (!abort.signal.aborted) {
      logger.error('Docs ask failed', {
        error,
        status: caught instanceof Anthropic.APIError ? caught.status : undefined,
      });
      writeEvent(res, 'error', { code: failureCode(caught) });
    }
  } finally {
    res.end();
  }
  // A reader who stopped the answer chose that, so only an answer that the server did not start goes back.
  const unanswered = progress.generations.length === 0 && !abort.signal.aborted;
  if (unanswered) await turn.giveBack?.().catch(() => undefined);
  const credits = creditsUsed(turn, result, abort.signal.aborted, wrote);
  await turn.paid?.settle(credits).catch(logSettleError);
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
    chat: { ...turn.panel, dropped },
    photo: turn.photo !== undefined,
    photoScale: photoScaleOf(sent, turn.earlier.results),
    onScreen: turn.onScreen,
    level: turn.level && (progress.level ?? turn.level),
    credits: turn.earlier.rounds === 0 ? credits : 0,
    staff: turn.staff,
    earlier: turn.earlier.trace,
    waitsFor: error === null ? result?.pending?.calls.map((call) => call.name) : undefined,
  });
  return undefined;
}
