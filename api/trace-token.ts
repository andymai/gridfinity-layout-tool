import type { VercelRequest, VercelResponse } from '@vercel/node';
import { capFromEnv, countToday } from './_lib/dailyCount.js';
import { checkRateLimit, getClientIP } from './_lib/rateLimit.js';
import { logger } from './_lib/logger.js';
import { originAllowed } from './_lib/docsAsk/origin.js';
import { traceTokensKey } from './_lib/redisKeys.js';
import {
  ErrorCode,
  methodNotAllowed,
  rateLimited,
  sendError,
  serviceUnavailable,
} from './_lib/shared.js';
import { TRACE_TOKEN_TTL_SECONDS, mintTraceToken } from './_lib/traceToken.js';

const DEFAULT_DAILY_CAP = 2_000;

interface TraceServer {
  readonly url: string;
  readonly secret: string;
}

/** The trace service, or null while it is switched off or not configured. */
function traceServer(): TraceServer | null {
  const url = process.env.TRACE_SERVER_URL;
  const secret = process.env.TRACE_TOKEN_SECRET;
  if (process.env.TRACE_SERVER_ENABLED !== 'true' || !url || !secret) return null;
  return { url: url.replace(/\/+$/, ''), secret };
}

/**
 * GET: whether server tracing is on, so the app shows its Labs card and asks
 * before the first upload only while it is.
 *
 * POST: a short-lived token for one GPU trace, and where to send the photo.
 *
 * The photo goes straight to the trace service, never through this API, so
 * a phone photo is not held to Vercel's body limit. On any refusal the client
 * traces on the device instead.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method === 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ enabled: traceServer() !== null });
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
    const cap = capFromEnv(process.env.TRACE_DAILY_CAP, DEFAULT_DAILY_CAP);
    if ((await countToday(traceTokensKey, 'Trace')) > cap) {
      return serviceUnavailable(res, 'Server tracing is busy today.');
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
