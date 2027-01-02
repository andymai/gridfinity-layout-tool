import type { VercelRequest, VercelResponse } from '@vercel/node';
import { isPrepareFailure } from '../agent/index.js';
import { getRedis } from '../rateLimit.js';
import { ErrorCode, sendError, serviceUnavailable } from '../shared.js';
import { allowanceUsedBody, resumedAllowance } from './allowance.js';
import { clientToolsFor } from './clientTools.js';
import type { ClientResult, ClientTools } from './clientTools.js';
import { rests } from './dayLimits.js';
import {
  MAX_CHAT_TURNS,
  awaitedCalls,
  chainHead,
  checkChain,
  pendingMessages,
  resumeRequestSchema,
} from './history.js';
import { pendingKey, turnKey } from './keys.js';
import { keepLowered, quickShare } from './levels.js';
import type { TurnLevel } from './levels.js';
import { resumedPayment } from './paid.js';
import type { MoneyPool } from './spend.js';
import { claimNonce, pendingCheck, releaseNonce } from './pending.js';
import { resumedPhoto } from './photo.js';
import { picturesById } from './picture.js';
import { panelSent, prepareFor, withWholeDocs } from './prepare.js';
import { repeated, tooLong } from './replies.js';
import { messageTokens } from './size.js';
import { answerPool } from './spare.js';
import { streamTurn } from './streamTurn.js';
import type { Asker } from './streamTurn.js';
import { sendAskRefusal } from './traces.js';

/** An error of the app is not a bad change of the model, so a stronger model would not help. */
function refusedChange(result: ClientResult): boolean {
  if (result.status !== 'shared') return false;
  const data = result.data as { readonly outcome?: unknown; readonly reason?: unknown } | null;
  return data?.outcome === 'refused' && !isPrepareFailure(data.reason);
}

function eachChangeApplied(
  calls: readonly { readonly id: string; readonly name: string }[],
  results: readonly ClientResult[],
  clientTools: ClientTools
): boolean {
  const changes = calls.filter((call) => clientTools.get(call.name)?.kind === 'change');
  const applied = changes.filter(({ id }) => {
    const result = results.find(({ callId }) => callId === id);
    if (result?.status !== 'shared') return false;
    const data = result.data as { readonly outcome?: unknown } | null;
    return data?.outcome === 'applied';
  });
  return changes.length > 0 && applied.length === changes.length;
}

/**
 * The level that a waiting turn goes on with. A change of Quick that the app
 * refused goes to Standard, while Standard has money.
 */
async function resumedLevel(
  level: TurnLevel | undefined,
  results: readonly ClientResult[],
  pool: MoneyPool,
  takeStepUp: Asker['takeStepUp']
): Promise<TurnLevel | undefined> {
  if (level?.on !== 'quick' || pool !== 'app' || !results.some(refusedChange)) return level;
  return (await takeStepUp()) === null
    ? level
    : keepLowered({ on: 'standard', stepUp: 'refused' }, level);
}

const expired = (res: VercelResponse): VercelResponse =>
  res.status(410).json({ error: 'This request expired. Ask again.', code: 'EXPIRED' });

/**
 * Goes on with a turn that waited for the reader's browser. Not counted
 * against the question limit: it continues a question that was counted, and
 * the turn's rounds and the daily spend still cap it.
 */
export async function handleResume(
  req: VercelRequest,
  res: VercelResponse,
  who: Asker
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
  if (check === 'expired') return expired(res);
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
  const pictures = picturesById(body.data.pictures);
  if (photo === null || pictures === null)
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid photo or picture');
  const leveled =
    pending.level?.on === 'deep' || pending.level?.lowered !== undefined || quickShare() !== null;
  const waited = leveled ? pending.level : undefined;
  const pool = pending.paid === undefined ? await answerPool(door, who.paced) : 'paid';
  if (pool === null || (pool === 'quick' && waited === undefined)) {
    if (analytics) sendAskRefusal({ code: 'resting', door, staff: who.staff, resumed: true });
    return rests(res);
  }
  const prepared = await prepareFor(door, sessionId, summary, turns, pending.locale);
  if (!prepared.ok) return repeated(res);
  // The form that the ask chose, also after a step up, so the turn's thinking and its cache still fit.
  const chat = pending.wholeDocs ? withWholeDocs(prepared, door) : prepared;
  const { source, run } = chat;
  const current = pendingMessages(
    source.corpus,
    pending,
    results,
    run,
    clientTools,
    door,
    photo,
    pictures
  );
  if (current === null) {
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'A result does not fit its request');
  }
  const { paid } = pending;
  const allowance = paid?.allowance ? await resumedAllowance(req, paid) : undefined;
  // Another account must not go on with it, or its calls would have no charge.
  if (allowance === null) return expired(res);
  const claim = await claimNonce(
    getRedis(),
    pending.nonce,
    process.env.VERCEL_ENV === 'production',
    Date.now()
  );
  if (claim === 'unavailable') return serviceUnavailable(res, 'Ask AI cannot go on right now.');
  if (claim === 'used')
    return res.status(409).json({ error: 'This request already ran.', code: 'USED' });
  const use = pending.level?.on === 'deep' ? 'deep' : 'standard';
  // After the claim, so an envelope that comes twice takes one hold.
  const held = await allowance?.take(use);
  if (held === null) {
    // No model call was made, so the turn can go on when the allowance is back.
    await releaseNonce(getRedis(), pending.nonce).catch(() => undefined);
    if (analytics) sendAskRefusal({ code: 'allowanceUsed', door, staff: who.staff, resumed: true });
    return res.status(429).json(await allowanceUsedBody(req, use, 'standard'));
  }
  // After the claim, so an envelope that comes twice counts one time.
  const level = await resumedLevel(waited, results, pool, who.takeStepUp);
  return streamTurn(res, {
    door,
    sessionId,
    analytics,
    ...who,
    question: pending.question,
    page: pending.page,
    locale: pending.locale,
    ...(pending.command === undefined ? {} : { command: pending.command }),
    ...(photo === undefined ? {} : { photo }),
    ...(pending.onScreen === undefined ? {} : { onScreen: pending.onScreen }),
    chat,
    ...(level === undefined ? {} : { level }),
    ...(paid === undefined ? {} : { paid: held ?? (await resumedPayment(req, paid)) }),
    panel: panelSent(body.data),
    messages: [...chat.history, ...current],
    // The envelope signed what the turn's last round read and wrote; the new results follow it.
    floor: Math.max(
      chat.tokens + messageTokens(current),
      pending.tokens + messageTokens(current.slice(-1))
    ),
    earlier: {
      messages: pending.messages,
      results: [...pending.results, ...results],
      changesApplied: eachChangeApplied(awaited, results, clientTools),
      rounds: pending.rounds,
      ...(pending.trace === undefined ? {} : { trace: pending.trace }),
    },
  });
}
