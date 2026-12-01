import type { VercelRequest, VercelResponse } from '@vercel/node';
import { checkRateLimit, getClientIP, getRedis } from './lib/rateLimit.js';
import { logger } from './lib/logger.js';
import { traceTokensKey } from './lib/redisKeys.js';
import {
  ErrorCode,
  methodNotAllowed,
  rateLimited,
  sendError,
  serviceUnavailable,
} from './lib/shared.js';
import { TRACE_TOKEN_TTL_SECONDS, mintTraceToken } from './lib/traceToken.js';

const DEFAULT_DAILY_CAP = 2_000;
const DAY_SECONDS = 24 * 60 * 60;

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

function dailyCap(): number {
  const cap = Number(process.env.TRACE_DAILY_CAP);
  return Number.isFinite(cap) && cap > 0 ? cap : DEFAULT_DAILY_CAP;
}

/**
 * Counts this token against the day's cap. Without Redis, or when Redis
 * fails, production counts as over the cap: the cap bounds the GPU bill.
 */
async function countToday(): Promise<number> {
  const closed = process.env.VERCEL_ENV === 'production' ? Number.POSITIVE_INFINITY : 1;
  const redis = getRedis();
  if (!redis) return closed;
  const key = traceTokensKey(new Date().toISOString().slice(0, 10));
  try {
    const results = await redis
      .multi()
      .incr(key)
      .expire(key, DAY_SECONDS * 2)
      .exec();
    const count = Number(results?.[0]?.[1]);
    return Number.isFinite(count) ? count : closed;
  } catch (error) {
    logger.error('Trace daily count failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return closed;
  }
}

/**
 * POST: a short-lived token for one GPU trace, and where to send the photo.
 *
 * The photo goes straight to the trace service, never through this API, so
 * a phone photo is not held to Vercel's body limit. Any 503 tells the client
 * to trace on the device instead.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return methodNotAllowed(res, 'POST');

  const server = traceServer();
  if (!server) return serviceUnavailable(res, 'Server tracing is off.');

  try {
    const rateLimit = await checkRateLimit(getClientIP(req), 'trace.token');
    if (!rateLimit.allowed) {
      return rateLimited(res, rateLimit.retryAfterSeconds, 'Too many traces. Try again later.');
    }
    if ((await countToday()) > dailyCap()) {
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
