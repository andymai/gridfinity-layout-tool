import type { VercelRequest, VercelResponse } from '@vercel/node';
import { checkRateLimit, getClientIP } from './_lib/rateLimit.js';
import { logger } from './_lib/logger.js';
import { originAllowed } from './_lib/docsAsk/origin.js';
import {
  ErrorCode,
  methodNotAllowed,
  rateLimited,
  sendError,
  serviceUnavailable,
} from './_lib/shared.js';
import {
  DOWN_SECONDS,
  fullRest,
  traceRest,
  traceServer,
  traceServiceUp,
  traceTokenAllowed,
} from './_lib/traceServer.js';
import type { TraceRest } from './_lib/traceServer.js';
import { TRACE_TOKEN_TTL_SECONDS, mintTraceToken } from './_lib/traceToken.js';

/**
 * GET: whether server tracing is on, so the app shows its Labs card and asks
 * before the first upload only while it is, and the rest that holds it now.
 * A rest reports `enabled: false`, so an older page offers nothing.
 *
 * POST: a short-lived token for one GPU trace, and where to send the photo.
 * A refusal for a rest carries it, so the page can say why and until when.
 *
 * The photo goes straight to the trace service, never through this API, so
 * a phone photo is not held to Vercel's body limit. On any refusal the client
 * traces on the device instead.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method === 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    const rest = traceServer() === null ? null : await traceRest();
    return res
      .status(200)
      .json({ enabled: traceServer() !== null && rest === null, ...(rest ? { rest } : {}) });
  }
  if (req.method !== 'POST') return methodNotAllowed(res, 'GET, POST');
  // A page on another site could spend the daily cap from its visitors'
  // browsers, so only this site's own pages get a token.
  if (!originAllowed(req)) return sendError(res, 403, ErrorCode.UNAUTHORIZED, 'Wrong origin');

  const server = traceServer();
  if (!server) return serviceUnavailable(res, 'Server tracing is off.');

  try {
    const rateLimit = await checkRateLimit(getClientIP(req), 'trace.token');
    if (!rateLimit.allowed) {
      return rateLimited(res, rateLimit.retryAfterSeconds, 'Too many traces. Try again later.');
    }
    const rest = await traceRest();
    if (rest) return resting(res, rest);
    if (!(await traceTokenAllowed())) return resting(res, fullRest());
    if (!(await traceServiceUp(server))) {
      return resting(res, {
        reason: 'unavailable',
        until: new Date(Date.now() + DOWN_SECONDS * 1000).toISOString(),
      });
    }
    const now = Math.floor(Date.now() / 1000);
    return res.status(201).json({
      token: mintTraceToken(server.secret, now),
      url: `${server.url}/trace`,
      expiresInSeconds: TRACE_TOKEN_TTL_SECONDS,
    });
  } catch (error) {
    logger.error('Trace token error', {
      error: error instanceof Error ? error.message : String(error),
    });
    return sendError(res, 500, ErrorCode.SERVER_ERROR, 'Failed to create a trace token');
  }
}

function resting(res: VercelResponse, rest: TraceRest): VercelResponse {
  return res
    .status(503)
    .json({ error: 'Server tracing is resting.', code: ErrorCode.SERVICE_UNAVAILABLE, rest });
}
