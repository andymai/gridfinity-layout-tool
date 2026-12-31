import { randomUUID } from 'crypto';
import Anthropic from '@anthropic-ai/sdk';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { bodyBytes } from './_lib/bodyBytes.js';
import { FREE, economy } from './_lib/credits/economy.js';
import { staffAccount } from './_lib/docsAsk/access.js';
import { addressGroup } from './_lib/docsAsk/address.js';
import {
  allowancePayer,
  allowanceUsedBody,
  resumedAllowance,
  supporterField,
} from './_lib/docsAsk/allowance.js';
import type { AllowancePayer } from './_lib/docsAsk/allowance.js';
import { roundBudget } from './_lib/docsAsk/budget.js';
import { admit, openLevels, questionsADay, restBody, rests } from './_lib/docsAsk/dayLimits.js';
import type { Admitted } from './_lib/docsAsk/dayLimits.js';
import { originAllowed } from './_lib/docsAsk/origin.js';
import { creditStatus, payerOf } from './_lib/docsAsk/paid.js';
import type { Paid, Payer } from './_lib/docsAsk/paid.js';
import { photoSchema, readPhoto } from './_lib/docsAsk/photo.js';
import type { SentPhoto } from './_lib/docsAsk/photo.js';
import { spareFor } from './_lib/docsAsk/spare.js';
import type { Account } from './_lib/docsAsk/spare.js';
import { logger } from './_lib/logger.js';
import { photoTraceAccess } from './_lib/photoTrace/access.js';
import { freeTracesLeft, takeTrace } from './_lib/photoTrace/freeTraces.js';
import { checkTicket, claimTicket, releaseTicket, ticketSchema } from './_lib/photoTrace/ticket.js';
import type { TraceTicket } from './_lib/photoTrace/ticket.js';
import { traceCeilingUsd, tracePhoto } from './_lib/photoTrace/trace.js';
import type { TraceCall, Traced } from './_lib/photoTrace/trace.js';
import { checkRateLimit, getClientIP, getRedis } from './_lib/rateLimit.js';
import { captureServerEvent } from './_lib/serverEvents.js';
import {
  ErrorCode,
  methodNotAllowed,
  rateLimited,
  sendError,
  serverError,
  serviceUnavailable,
} from './_lib/shared.js';

// The photo is at most 1.5 MB, and base64 makes it a third longer.
const MAX_BODY_BYTES = 2.2 * 1024 * 1024;

const requestSchema = z
  .object({
    photo: photoSchema,
    /** The credits that the maker agreed to spend, as the panel showed the price. */
    credits: z.number().int().min(0).max(100).optional(),
    analytics: z.boolean().optional(),
    /** From a question of Ask AI that waits: the trace is part of that question. */
    ticket: ticketSchema.optional(),
  })
  .strict();

async function accountsFor(
  paid: boolean,
  paced: boolean,
  meter?: Paid['meter']
): Promise<Account[]> {
  if (paid) {
    const budget = roundBudget('paid', paced, traceCeilingUsd);
    return [{ client: new Anthropic(), budget: meter?.(budget) ?? budget }];
  }
  // Not freeAccounts: with Standard at rest it would pay from the budget of Quick.
  const spare = await spareFor(paced, traceCeilingUsd);
  const own = { client: new Anthropic(), budget: roundBudget('app', paced, traceCeilingUsd) };
  return spare === null ? [own] : [spare, own];
}

/** `unusable`: a call was charged and left no trace. A photo can cause it, so it has a daily count. */
// The hold ends by itself after 15 minutes, and its credits go back. The trace is still good.
const logSettleError = (caught: unknown): number => {
  logger.error('Photo trace credits settle failed', { error: String(caught) });
  return 0;
};

type End = 'used' | 'empty' | 'unusable' | 'failed';

const endOf = (traced: Traced): End => {
  if (!traced.ok) return traced.call || traced.charged ? 'unusable' : 'failed';
  return traced.trace.tools.length === 0 ? 'empty' : 'used';
};

async function settle(req: VercelRequest, admitted: Admitted, end: End): Promise<number> {
  if (admitted.paid !== undefined) {
    // A trace that cost a call and left no tool ends like a question that the reader dropped:
    // free a few times a day.
    return admitted.paid
      .settle(end === 'used' ? 'used' : end === 'failed' ? 'failed' : 'dropped')
      .catch(logSettleError);
  }
  if (end === 'used') return 0;
  // A photo that left no tool still cost a call, so only a few a day give the question back.
  const back =
    end === 'failed' ||
    // By the group that the asker's day counts on, so a new address of one /64 is no new count.
    (await checkRateLimit(addressGroup(getClientIP(req)), 'app.photoTraceEmpty')).allowed;
  if (back) await admitted.giveBack?.();
  return 0;
}

/** What a response of `v2` tells of the asker: the pass, and the free traces that are left. */
async function traceStatus(req: VercelRequest): Promise<Record<string, unknown>> {
  if (economy() === 'v1') return {};
  // A count that cannot be read must not lose a good trace.
  const left = freeTracesLeft(req).catch((caught: unknown) => {
    logger.error('Free traces read failed', { error: String(caught) });
    return null;
  });
  const [field, freeTraces] = await Promise.all([supporterField(req, 'trace'), left]);
  return { ...field, ...(freeTraces === null ? {} : { freeTraces }) };
}

const accountCredits = (req: VercelRequest, paced: boolean): Promise<Record<string, unknown>> =>
  creditStatus(req, paced).catch((caught: unknown) => {
    logger.error('Photo trace credits read failed', { error: String(caught) });
    return {};
  });

/** What the status tells of the asker. With `v2` also the credits that an account still holds. */
async function askerStatus(req: VercelRequest): Promise<Record<string, unknown>> {
  if (economy() === 'v1') return {};
  const credits = await accountCredits(req, !(await staffAccount(req)));
  return { ...(await traceStatus(req)), ...credits };
}

/** Who pays for a trace with `v2`: a free trace, then the allowance, then the credits that the maker agreed to use. */
async function admitTrace(
  req: VercelRequest,
  freeMoney: boolean,
  allowance: AllowancePayer | null,
  payer: Payer | null
): Promise<Admitted | null> {
  const giveBack = freeMoney ? await takeTrace(req) : null;
  if (giveBack !== null) return { giveBack };
  const own = (await allowance?.take('trace')) ?? null;
  if (own !== null) return { paid: own };
  const paid = (await payer?.take()) ?? null;
  return paid && { paid };
}

const dayIsFull = (): Record<string, unknown> =>
  economy() === 'v2'
    ? { ...restBody('DAILY_LIMIT', FREE.tracesADay), error: 'No free trace left today' }
    : restBody('DAILY_LIMIT', questionsADay(null));

function sendTrace(
  traceId: string,
  call: TraceCall,
  seen: {
    readonly end: End;
    readonly tools: number;
    readonly scale: boolean;
    readonly staff: boolean;
    readonly credits: number;
  }
): void {
  const shared = { $ai_trace_id: traceId, docs_ask_staff: seen.staff };
  captureServerEvent('$ai_generation', traceId, {
    ...shared,
    $ai_span_id: call.spanId,
    $ai_parent_id: traceId,
    $ai_provider: 'anthropic',
    $ai_model: call.model,
    $ai_stream: false,
    $ai_input_tokens: call.inputTokens,
    $ai_output_tokens: call.outputTokens,
    $ai_total_cost_usd: call.costUsd,
    $ai_cost_passthrough: true,
    $ai_latency: call.latencySeconds,
    ...(call.spare ? { docs_ask_spare: true } : {}),
  });
  captureServerEvent('$ai_trace', traceId, {
    ...shared,
    $ai_span_name: 'photo-trace',
    $ai_latency: call.latencySeconds,
    $ai_is_error: seen.end === 'unusable',
    photo_trace_end: seen.end,
    photo_trace_tools: seen.tools,
    photo_trace_scale: seen.scale,
    photo_trace_credits: seen.credits,
    photo_trace_stop: call.stopReason,
    docs_ask_cost_usd: call.costUsd,
  });
}

/**
 * The trace of a question's photo, as part of that question. The question was
 * counted or paid when it was asked, so this takes nothing from the asker.
 */
async function traceForQuestion(
  req: VercelRequest,
  res: VercelResponse,
  photo: SentPhoto,
  ticket: TraceTicket,
  analytics: boolean
): Promise<VercelResponse> {
  if (checkTicket(ticket, photo.sha256, Date.now()) !== 'ok') {
    return sendError(res, 403, ErrorCode.UNAUTHORIZED, 'No question waits for this photo');
  }
  const { turn: id, by } = ticket;
  const allowance =
    by === undefined
      ? undefined
      : await resumedAllowance(req, { id, by, credits: 0, allowance: true });
  if (allowance === null) {
    return sendError(res, 403, ErrorCode.UNAUTHORIZED, 'Another account asked this question');
  }
  const staff = await staffAccount(req);
  const paced = !staff;
  // Before the claim, so the question can trace when the budget is back.
  if (!ticket.paid && (await openLevels('app', null, paced)).length === 0) {
    return res.status(429).json(restBody('RESTING'));
  }
  const claim = await claimTicket(
    getRedis(),
    ticket.turn,
    process.env.VERCEL_ENV === 'production',
    Date.now()
  );
  if (claim === 'unavailable') return serviceUnavailable(res, 'The AI trace is not available.');
  if (claim === 'used') {
    return res.status(409).json({ error: 'This question traced its photo.', code: 'USED' });
  }
  // No model call was made, so the question keeps its trace for later.
  const release = () => releaseTicket(getRedis(), ticket.turn).catch(() => undefined);
  const own = await allowance?.take('trace');
  if (own === null) {
    await release();
    return res.status(429).json(await allowanceUsedBody(req, 'trace', 'trace'));
  }
  let traced: Traced;
  try {
    traced = await tracePhoto(await accountsFor(ticket.paid, paced, own?.meter), photo);
  } finally {
    await own?.settle('used').catch(logSettleError);
  }
  if (analytics && traced.call !== undefined) {
    sendTrace(ticket.turn, traced.call, {
      end: endOf(traced),
      tools: traced.ok ? traced.trace.tools.length : 0,
      scale: traced.ok && traced.trace.scale !== null,
      staff,
      credits: 0,
    });
  }
  if (!traced.ok) {
    if (traced.reason === 'resting') {
      await release();
      return ticket.paid ? rests(res) : res.status(429).json(restBody('RESTING'));
    }
    return res.status(502).json({ error: 'The AI trace failed.', code: ErrorCode.SERVER_ERROR });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ traceId: ticket.turn, ...traced.trace, credits: 0 });
}

async function trace(req: VercelRequest, res: VercelResponse): Promise<VercelResponse> {
  if (!originAllowed(req)) return sendError(res, 403, ErrorCode.UNAUTHORIZED, 'Wrong origin');
  if (bodyBytes(req) > MAX_BODY_BYTES) {
    return sendError(res, 413, ErrorCode.VALIDATION_ERROR, 'The photo is too large');
  }
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
    return sendError(res, 415, ErrorCode.VALIDATION_ERROR, 'Send JSON');
  }
  const limit = await checkRateLimit(getClientIP(req), 'app.photoTrace');
  if (!limit.allowed) return rateLimited(res, limit.retryAfterSeconds);
  const body = requestSchema.safeParse(req.body);
  const photo = body.success ? readPhoto(body.data.photo) : null;
  if (!body.success || photo === null) {
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid photo trace request');
  }
  if (body.data.ticket !== undefined) {
    return traceForQuestion(req, res, photo, body.data.ticket, body.data.analytics === true);
  }
  const staff = await staffAccount(req);
  const paced = !staff;
  const levels = await openLevels('app', null, paced);
  const payer = await payerOf(req, 'app', { credits: body.data.credits }, paced);
  const paying = payer === 'resting' ? null : payer;
  const allowance = await allowancePayer(req);
  // With the account's credits, so the window can offer a trace for one.
  const refuse = async (status: 402 | 429, body: Record<string, unknown>) =>
    res
      .status(status)
      .json({ ...body, ...(await accountCredits(req, paced)), ...(await traceStatus(req)) });
  if (levels.length === 0 && paying === null && allowance === null) {
    return refuse(429, restBody('RESTING'));
  }
  // The last gate, so a trace that another gate refuses does not use the maker's day.
  const admitted =
    economy() === 'v2'
      ? await admitTrace(req, levels.length > 0, allowance, paying)
      : await admit(req, null, levels, paying);
  if (admitted === null) {
    if (paying !== null) return refuse(402, { error: 'Not enough credits', code: 'NO_CREDITS' });
    return refuse(429, levels.length === 0 ? restBody('RESTING') : dayIsFull());
  }
  let traced: Traced;
  try {
    const { paid } = admitted;
    traced = await tracePhoto(await accountsFor(paid !== undefined, paced, paid?.meter), photo);
  } catch (caught) {
    await settle(req, admitted, 'failed');
    throw caught;
  }
  const end = endOf(traced);
  const credits = await settle(req, admitted, end);
  const traceId = admitted.paid?.id ?? randomUUID();
  if (body.data.analytics === true && traced.call !== undefined) {
    sendTrace(traceId, traced.call, {
      end,
      tools: traced.ok ? traced.trace.tools.length : 0,
      scale: traced.ok && traced.trace.scale !== null,
      staff,
      credits,
    });
  }
  if (!traced.ok) {
    if (traced.reason === 'resting') {
      // After a paid trace, the paid budget is what rests, so there is no credit to offer.
      return admitted.paid === undefined
        ? refuse(429, restBody('RESTING'))
        : res.status(429).json({ ...restBody('RESTING'), ...(await traceStatus(req)) });
    }
    // A reply that could not be used is still charged once the day's free drops are used.
    return res.status(502).json({
      error: 'The AI trace failed.',
      code: ErrorCode.SERVER_ERROR,
      ...(credits > 0 ? { charged: credits } : {}),
      ...(await traceStatus(req)),
    });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ traceId, ...traced.trace, credits, ...(await traceStatus(req)) });
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<VercelResponse> {
  if (req.method !== 'GET' && req.method !== 'POST') return methodNotAllowed(res, 'GET, POST');
  try {
    const access = await photoTraceAccess(req);
    if (req.method === 'GET') {
      res.setHeader('Cache-Control', 'no-store');
      const enabled = access !== 'closed';
      return res.status(200).json({ enabled, ...(enabled ? await askerStatus(req) : {}) });
    }
    // A caller that staff mode turns away gets the same answer as a switch that is off.
    if (access === 'closed') return serviceUnavailable(res, 'The AI trace is not available.');
    return await trace(req, res);
  } catch (caught) {
    logger.error('Photo trace endpoint failed', { error: String(caught) });
    return serverError(res);
  }
}
