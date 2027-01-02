import { randomUUID } from 'crypto';
import Anthropic from '@anthropic-ai/sdk';
import type { VercelResponse } from '@vercel/node';
import { READ_PHOTO_OUTLINES } from '../agent/index.js';
import type { AskCommand, OnScreen } from '../agent/index.js';
import { issueTicket } from '../photoTrace/ticket.js';
import { logger } from '../logger.js';
import { DEEP_MODEL, runAgent } from './agent.js';
import type { AgentEvent, AgentProgress, AgentResult } from './agent.js';
import type { SupporterField } from './allowance.js';
import { quickReserveUsd, roundBudget } from './budget.js';
import { clientToolsFor, photoScaleOf, type ClientResult } from './clientTools.js';
import { signedCopy } from './copies.js';
import type { FreeLeft } from './dayLimits.js';
import { failureCode, failureDetail, refusedContent } from './failure.js';
import { TURN_VERSION, turnSignature } from './history.js';
import type { PendingTurn, StoredTurn } from './history.js';
import { pendingKey, turnKey } from './keys.js';
import { keepLowered, quickShare } from './levels.js';
import type { Level, TakeStepUp, TurnLevel } from './levels.js';
import { paidEnd, paidMoney } from './paid.js';
import type { Paid } from './paid.js';
import { nextTrace, pendingSignature } from './pending.js';
import { noteOf } from './photo.js';
import type { SentPhoto } from './photo.js';
import { sizeAfter } from './prepare.js';
import type { PanelSent, ReadyChat } from './prepare.js';
import { DISCUSSIONS_URL } from './prompt.js';
import { writeEvent } from './replies.js';
import { sentReadStep } from './sentRead.js';
import type { SentRead } from './sentRead.js';
import { SIZE_BUDGET_TOKENS, roundTokens } from './size.js';
import { spareFor } from './spare.js';
import type { Door } from './tools.js';
import { sendAskRefusal, sendAskTrace } from './traces.js';
import type { NoticeCode } from './traces.js';

// The hold ends by itself then, and its credits go back.
const logSettleError = (caught: unknown): undefined => {
  logger.error('Credits settle failed', { error: String(caught) });
  return undefined;
};

export type Messages = Parameters<typeof runAgent>[0]['messages'];
export type Asker = Pick<TurnRequest, 'staff' | 'paced' | 'takeStepUp' | 'supporter'>;

export interface TurnRequest {
  readonly door: Door;
  readonly sessionId: string;
  readonly analytics: boolean;
  /** The asker is an account in `APP_ASSISTANT_STAFF`, at either door, whether or not staff mode is on. */
  readonly staff: boolean;
  /** The day's share of the monthly budget applies; a staff account is not paced. */
  readonly paced: boolean;
  readonly takeStepUp: TakeStepUp;
  /** What the response tells of the asker's pass, after the charges so far. */
  readonly supporter: () => Promise<SupporterField>;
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
  readonly chat: ReadyChat;
  readonly panel: PanelSent;
  readonly messages: Messages;
  /** The request's size as the handler counted it, a floor for each round's check. */
  readonly floor: number;
  /** Gives the question back to the asker's day, for a question that no model call answered. */
  readonly giveBack?: () => Promise<void>;
  /** The level of the first round, for a question that Quick can answer too. */
  readonly level?: TurnLevel;
  /** What the asker has left after this question. Only the request that counted it has this. */
  readonly left?: FreeLeft | null;
  readonly wanted?: Level | undefined;
  /** Credits or an allowance pays for this question. */
  readonly paid?: Paid;
  /** The turn of a request that the reader passed with this question, signed before it. */
  readonly closed?: StoredTurn;
  readonly read?: SentRead;
  readonly earlier: {
    readonly messages: readonly unknown[];
    readonly results: readonly ClientResult[];
    readonly changesApplied?: boolean;
    readonly rounds: number;
    readonly trace?: PendingTurn['trace'];
  };
}

/**
 * Streams one request of a turn. It ends with done and the signed turn, or,
 * when the model calls a browser tool, with pending: the signed envelope that
 * the panel sends back with the reader's results.
 */
export async function streamTurn(res: VercelResponse, turn: TurnRequest): Promise<undefined> {
  const { source, run, tools, head, dropped } = turn.chat;
  const sent: unknown[] = [...turn.earlier.messages];
  // The id of the hold, so a thumbs down on the answer finds the credits that paid for it.
  const traceId = turn.earlier.trace?.id ?? turn.paid?.id ?? randomUUID();
  const started = performance.now();
  const abort = new AbortController();
  // The request ended when its body was read; only the response closes when the reader leaves.
  res.on('close', () => {
    if (!res.writableEnded) abort.abort();
  });
  // A reader who left during the gates closed it before the listener.
  if (res.destroyed) abort.abort();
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
    ...(turn.left ? { left: turn.left } : {}),
  });
  if (turn.closed !== undefined) {
    // The panel holds the messages already, as it does for a done turn.
    const { messages: _held, ...closed } = turn.closed;
    writeEvent(res, 'closed', { turn: closed });
  }

  const progress: AgentProgress = { generations: [], steps: [], links: [] };
  if (turn.read !== undefined) {
    const step = sentReadStep(turn.read, clientToolsFor(turn.door));
    writeEvent(res, 'message', { type: 'message', content: [turn.read.call] });
    writeEvent(res, 'step', step);
    progress.steps.push(step.label);
  }
  let error: string | null = null;
  let result: AgentResult | null = null;
  let wrote = false;
  let notice: NoticeCode | undefined;
  let refused = false;
  const seen = () => ({
    resumed: turn.earlier.rounds > 0,
    stopped: abort.signal.aborted,
    wrote,
    rested: notice === 'resting',
    refused,
  });
  let settling: Promise<number | undefined> | undefined;
  const settle = () =>
    (settling ??= turn.paid?.settle(paidEnd(result, seen())).catch(logSettleError));
  let handing: Promise<void> | undefined;
  // Before the last event, because the panel can read the balance and the count as soon as it has that one.
  const handBack = () =>
    (handing ??= (async () => {
      await settle();
      // A reader who stopped the answer chose that, so only an answer that the server did not start goes back.
      if (progress.generations.length > 0 || abort.signal.aborted) return;
      await turn.giveBack?.().catch(() => undefined);
    })());
  const deep = turn.level?.on === 'deep';
  try {
    const own = paidMoney(turn.paid);
    const spare = own ? null : await spareFor(turn.paced);
    const budget = roundBudget(own ? 'paid' : turn.door, turn.paced);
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
        if (event.type === 'notice') notice = event.code;
        writeEvent(res, event.type, event);
      },
      budget: turn.paid?.meter?.(budget) ?? budget,
      ...(spare === null ? {} : { spare }),
      ...(deep ? { model: DEEP_MODEL } : {}),
      ...(turn.level === undefined || deep || quickShare() === null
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
      firstRound: turn.earlier.rounds,
      clientResults: turn.earlier.results.length,
      changesApplied: turn.earlier.changesApplied,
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
    const level = deep ? turn.level : keepLowered(result.level, turn.level);
    const leveled = level === undefined ? {} : { level };
    if (result.pending !== null) {
      if (envelopeKey === null) throw new Error('No key to sign a pending turn');
      const seconds = (performance.now() - started) / 1000;
      const paid = paidEnd(result, seen()) === 'waits' ? turn.paid : undefined;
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
        ...(turn.chat.wholeDocs === undefined ? {} : { wholeDocs: turn.chat.wholeDocs }),
        ...(paid === undefined
          ? {}
          : {
              paid: {
                id: paid.id,
                credits: paid.credits,
                by: paid.by,
                ...(paid.allowance ? { allowance: paid.allowance } : {}),
              },
            }),
      };
      // The browser reads the photo's outlines for this turn, and a model may trace it there as
      // part of the question. The endpoint decides whether it does. A Quick question costs less
      // than the trace, and a day holds many more of them.
      const photoTrace =
        turn.door === 'app' &&
        turn.photo !== undefined &&
        level?.on !== 'quick' &&
        result.pending.calls.some((call) => call.name === READ_PHOTO_OUTLINES)
          ? issueTicket({
              sha256: turn.photo.sha256,
              turn: pending.trace.id,
              paid: paidMoney(paid),
              ...(paid?.allowance ? { by: paid.by } : {}),
            })
          : null;
      writeEvent(res, 'pending', {
        traceId,
        calls: result.pending.calls,
        pending: { ...pending, signature: pendingSignature(envelopeKey, pending, head) },
        ...(photoTrace === null ? {} : { photoTrace }),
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
      await handBack();
      const used = await settle();
      const size = sizeAfter(
        turn.chat,
        turn.door,
        signature === null ? null : ({ ...stored, signature } as StoredTurn),
        tokens
      );
      writeEvent(res, 'done', {
        traceId,
        stopReason: result.stopReason,
        ...leveled,
        ...(used ? { paid: used } : {}),
        ...(await turn.supporter()),
        // A compact copy differs from what streamed, so the panel keeps these messages.
        turn: { ...rest, ...(stored.compact ? { messages: storedMessages } : {}), signature },
        size: progress.sizeLimit ? { ...size, used: Math.max(size.used, size.budget) } : size,
      });
    }
  } catch (caught) {
    error = failureDetail(caught);
    refused = refusedContent(caught);
    if (!abort.signal.aborted) {
      logger.error('Docs ask failed', {
        error,
        status: caught instanceof Anthropic.APIError ? caught.status : undefined,
      });
      await handBack();
      writeEvent(res, 'error', { code: failureCode(caught) });
    }
  } finally {
    await handBack();
    res.end();
  }
  if (!turn.analytics) return undefined;
  const { rested, resumed } = seen();
  if (rested && progress.level === undefined) {
    sendAskRefusal({
      code: 'resting',
      door: turn.door,
      staff: turn.staff,
      ...(resumed ? { resumed } : {}),
      ...(turn.wanted === undefined ? {} : { level: turn.wanted }),
    });
  }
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
    notice,
    generations: progress.generations,
    unfinishedUsd: progress.unfinishedUsd,
    sizeLimit: progress.sizeLimit,
    chat: { ...turn.panel, dropped },
    photo: turn.photo !== undefined,
    photoScale: photoScaleOf(sent, turn.earlier.results),
    onScreen: turn.onScreen,
    level: deep ? turn.level : turn.level && (progress.level ?? turn.level),
    // The first request of a turn names them, so a trace of its resume does not count them again.
    credits: turn.earlier.rounds === 0 ? await settle() : undefined,
    staff: turn.staff,
    earlier: turn.earlier.trace,
    waitsFor: error === null ? result?.pending?.calls.map((call) => call.name) : undefined,
  });
  return undefined;
}
