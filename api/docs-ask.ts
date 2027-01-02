import { waitUntil } from '@vercel/functions';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { bodyBytes } from './_lib/bodyBytes.js';
import { economy } from './_lib/credits/economy.js';
import { doorAccess, doorOf, staffAccount } from './_lib/docsAsk/access.js';
import { allowancePayer, supporterField } from './_lib/docsAsk/allowance.js';
import {
  admit,
  askStatus,
  freeLeft,
  levelAsk,
  openLevels,
  questionsADay,
  restBody,
  takeStepUp,
  withPass,
} from './_lib/docsAsk/dayLimits.js';
import { closedTurn } from './_lib/docsAsk/close.js';
import { handleCompact } from './_lib/docsAsk/compactTurn.js';
import { failureDetail } from './_lib/docsAsk/failure.js';
import { handleFeedback, handleReport } from './_lib/docsAsk/feedback.js';
import { clientToolsFor } from './_lib/docsAsk/clientTools.js';
import {
  MAX_CHAT_TURNS,
  askRequestSchema,
  pendingMessages,
  userTurn,
} from './_lib/docsAsk/history.js';
import { originAllowed } from './_lib/docsAsk/origin.js';
import { payerOf } from './_lib/docsAsk/paid.js';
import { readPhoto } from './_lib/docsAsk/photo.js';
import { panelSent, prepareFor, withWholeDocs } from './_lib/docsAsk/prepare.js';
import { noCredits, repeated, supportersOnly, tooLong } from './_lib/docsAsk/replies.js';
import { handleResume } from './_lib/docsAsk/resumeTurn.js';
import { sentRead } from './_lib/docsAsk/sentRead.js';
import { SIZE_BUDGET_TOKENS, messageTokens, overBodyCap } from './_lib/docsAsk/size.js';
import { streamTurn } from './_lib/docsAsk/streamTurn.js';
import type { Asker } from './_lib/docsAsk/streamTurn.js';
import { handleTitle } from './_lib/docsAsk/title.js';
import { sendAskRefusal } from './_lib/docsAsk/traces.js';
import type { AskRefusal } from './_lib/docsAsk/traces.js';
import { logger } from './_lib/logger.js';
import { checkRateLimit, getClientIP } from './_lib/rateLimit.js';
import {
  ErrorCode,
  methodNotAllowed,
  rateLimited,
  sendError,
  serviceUnavailable,
} from './_lib/shared.js';

async function handleAsk(
  req: VercelRequest,
  res: VercelResponse,
  who: Asker
): Promise<VercelResponse | undefined> {
  const door = doorOf((req.body as { door?: unknown } | undefined)?.door);
  const limit = await checkRateLimit(getClientIP(req), door === 'app' ? 'app.ask' : 'docs.ask');
  if (!limit.allowed)
    return rateLimited(res, limit.retryAfterSeconds, 'Too many questions. Try again later.');
  const body = askRequestSchema.safeParse(req.body);
  if (!body.success) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid question');
  const { sessionId, question, page, summary, turns, analytics, command, passed, onScreen } =
    body.data;
  const refused = (code: AskRefusal['code'], reply: VercelResponse): VercelResponse => {
    if (analytics) sendAskRefusal({ code, door, staff: who.staff, level: body.data.level });
    return reply;
  };
  const refusedDeep = (): VercelResponse =>
    economy() === 'v2'
      ? refused('supportersOnly', supportersOnly(res))
      : refused('noCredits', noCredits(res));
  const rested = async (code: 'RESTING' | 'DAILY_LIMIT', most?: number): Promise<VercelResponse> =>
    refused(
      code === 'RESTING' ? 'resting' : 'dailyLimit',
      res.status(429).json(withPass(restBody(code, most), await who.supporter()))
    );
  const leveled = levelAsk(door, body.data);
  const allowance = door === 'app' ? await allowancePayer(req) : null;
  const levels = await openLevels(door, leveled, who.paced, allowance !== null);
  const payer = await payerOf(req, door, body.data, who.paced);
  if (levels.length === 0 && allowance === null && (payer === null || payer === 'resting')) {
    return leveled?.wanted === 'deep' && payer === null ? refusedDeep() : rested('RESTING');
  }
  const panelFields = [command, body.data.photo, onScreen, body.data.read];
  if (door !== 'app' && panelFields.some((field) => field !== undefined)) {
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid question');
  }
  const photo = body.data.photo && readPhoto(body.data.photo);
  if (photo === null) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid photo');
  // The reply adds a turn, which must still fit for the compact op.
  if (turns.length >= MAX_CHAT_TURNS) return refused('tooLong', tooLong(res));
  const closed =
    passed && closedTurn({ door, sessionId, summary, turns, pending: passed, now: Date.now() });
  const prepared = await prepareFor(
    door,
    sessionId,
    summary,
    closed ? [...turns, closed] : turns,
    body.data.locale
  );
  if (!prepared.ok) return repeated(res);
  const locale = prepared.source.locale(body.data.locale);
  const { corpus } = prepared.source;
  const read = body.data.read && sentRead(body.data.read);
  const messages = read ? [[read.call]] : [];
  const results = read ? [read.result] : [];
  const open = { question, page, locale, command, onScreen, messages, results: [] };
  const asked = read
    ? pendingMessages(corpus, open, results, prepared.run, clientToolsFor(door), door, photo)
    : userTurn(corpus, question, page, locale, door, command, photo, onScreen);
  if (asked === null) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid read');
  // The model never sees a chat past the budget; the panel condenses it first.
  const askedTokens = messageTokens(asked);
  if (prepared.tokens + askedTokens > SIZE_BUDGET_TOKENS) return refused('tooLong', tooLong(res));
  // The last gate, so a question that another gate refuses does not use the asker's day.
  const paying = payer === 'resting' ? null : payer;
  const admitted = door === 'app' ? await admit(req, leveled, levels, paying, allowance) : {};
  if (admitted === null) {
    if (leveled?.wanted === 'deep' && allowance === null) return refusedDeep();
    if (levels.length === 0) return rested('RESTING');
    return rested('DAILY_LIMIT', questionsADay(leveled));
  }
  const quick = admitted.level?.on === 'quick';
  const chat = quick ? withWholeDocs(prepared, door, askedTokens) : prepared;
  return streamTurn(res, {
    door,
    sessionId,
    analytics,
    ...who,
    question,
    page,
    locale,
    ...(command === undefined ? {} : { command }),
    ...(photo === undefined ? {} : { photo }),
    ...(onScreen === undefined ? {} : { onScreen }),
    chat,
    panel: panelSent(body.data),
    messages: [...chat.history, ...asked],
    floor: chat.tokens + askedTokens,
    wanted: body.data.level,
    ...admitted,
    left: door === 'app' ? await freeLeft(req).catch(() => null) : null,
    // A closed turn after a turn that did not verify is dropped with it.
    ...(closed && chat.dropped === 0 ? { closed } : {}),
    ...(read === undefined ? {} : { read }),
    earlier: { messages, results, rounds: 0 },
  });
}

async function respond(
  req: VercelRequest,
  res: VercelResponse
): Promise<VercelResponse | undefined> {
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
    const staff = await staffAccount(req);
    const who = {
      staff,
      paced: !staff,
      takeStepUp: () => takeStepUp(req),
      supporter: async () => (door === 'app' ? supporterField(req, 'standard') : {}),
    };
    if (!originAllowed(req)) return sendError(res, 403, ErrorCode.UNAUTHORIZED, 'Wrong origin');
    const op = (req.body as { op?: unknown } | undefined)?.op;
    // A reply can push a chat past the ask cap; compaction must still take it.
    if (overBodyCap(bodyBytes(req), req.body, op)) return tooLong(res);
    if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
      return sendError(res, 415, ErrorCode.VALIDATION_ERROR, 'Send JSON');
    }
    if (op === 'feedback') return await handleFeedback(req, res);
    if (op === 'report') return await handleReport(req, res);
    if (op === 'resume') return await handleResume(req, res, who);
    if (op === 'compact') return await handleCompact(req, res, who);
    if (op === 'title') return await handleTitle(req, res, who.paced);
    return await handleAsk(req, res, who);
  } catch (error) {
    logger.error('Docs ask handler error', {
      error: failureDetail(error),
    });
    if (!res.headersSent) return sendError(res, 500, ErrorCode.SERVER_ERROR, 'Ask AI failed');
    res.end();
  }
  return undefined;
}

/**
 * The host can end this function as soon as the reader leaves
 * (`supportsCancellation` in vercel.json). Every operation can still have a
 * charge, a payment or a trace to record then, so each one runs to its end.
 */
export default function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<VercelResponse | undefined> {
  const work = respond(req, res);
  waitUntil(work);
  return work;
}
