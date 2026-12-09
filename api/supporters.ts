import type { VercelRequest, VercelResponse } from '@vercel/node';
import { checkRateLimit, getClientIP, getRedis } from './_lib/rateLimit.js';
import { logger } from './_lib/logger.js';
import {
  rateLimited,
  serviceUnavailable,
  ErrorCode,
  methodNotAllowed,
  sendError,
} from './_lib/shared.js';
import { readSupporters } from './_lib/supporters.js';

/**
 * Public supporter list for the /supporters page.
 *
 * Returns display names, join dates, and public messages — never emails or
 * amounts. Cached at the edge because the payload changes at most a few times a
 * day, so the origin only sees cache misses.
 *
 * Any failure returns a non-200 on purpose: the client keeps its bundled
 * fallback list, so a stale page beats an empty baseplate.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return methodNotAllowed(res, 'GET');

  try {
    const rateLimit = await checkRateLimit(getClientIP(req), 'supporters.read');
    if (!rateLimit.allowed) {
      return rateLimited(res, rateLimit.retryAfterSeconds, 'Too many requests.');
    }

    const redis = getRedis();
    if (!redis) {
      return serviceUnavailable(res, 'Supporter list unavailable.');
    }

    const payload = await readSupporters(redis);
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=600');
    return res.status(200).json(payload);
  } catch (error) {
    logger.error('Supporters read error', {
      error: error instanceof Error ? error.message : String(error),
    });
    return sendError(res, 500, ErrorCode.SERVER_ERROR, 'Failed to read supporters.');
  }
}
