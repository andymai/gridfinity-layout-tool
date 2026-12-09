import type { VercelRequest, VercelResponse } from '@vercel/node';
import { isOk } from '../_lib/agent/index.js';
import { logger } from '../_lib/logger.js';
import { redisProposals } from '../_lib/mcp/proposalStore.js';
import { checkRateLimit, getClientIP } from '../_lib/rateLimit.js';
import { requireSession } from '../_lib/session.js';
import {
  ErrorCode,
  rateLimited,
  sendError,
  serverError,
  serviceUnavailable,
} from '../_lib/shared.js';

const PROPOSAL_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// No check of the account access switch: a maker can decline a proposal while the
// switch is off, as with a grant.
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<VercelResponse | undefined> {
  if (req.method === 'OPTIONS') return res.status(204).end();
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return sendError(res, 405, ErrorCode.METHOD_NOT_ALLOWED);
  }
  try {
    // By address first: the session check reads Redis for each cookie, a bad one too.
    const byAddress = await checkRateLimit(getClientIP(req), 'oauth.proposals');
    if (!byAddress.allowed) return rateLimited(res, byAddress.retryAfterSeconds);
    const session = await requireSession(req, res);
    if (!session) return undefined;
    const limit = await checkRateLimit(session.userId, 'oauth.proposals');
    if (!limit.allowed) return rateLimited(res, limit.retryAfterSeconds);

    if (req.method === 'GET') {
      const proposals = await redisProposals.list(session.userId);
      if (proposals === null) return serviceUnavailable(res);
      return res.status(200).json({ proposals });
    }

    const contentType = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') {
      return sendError(res, 415, ErrorCode.VALIDATION_ERROR);
    }
    const { id, status } = (req.body ?? {}) as { id?: unknown; status?: unknown };
    if (
      typeof id !== 'string' ||
      !PROPOSAL_ID.test(id) ||
      (status !== 'applied' && status !== 'declined')
    ) {
      return sendError(res, 400, ErrorCode.VALIDATION_ERROR);
    }
    const decided = await redisProposals.decide(session.userId, id, status);
    if (isOk(decided)) return res.status(204).end();
    return decided.error === 'unavailable'
      ? serviceUnavailable(res)
      : sendError(res, 404, ErrorCode.NOT_FOUND);
  } catch (error) {
    logger.error('oauth/proposals failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return serverError(res);
  }
}
