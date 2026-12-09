import type { VercelRequest, VercelResponse } from '@vercel/node';
import { logger } from '../_lib/logger.js';
import { listGrants, revokeGrant } from '../_lib/oauth/store.js';
import { checkRateLimit, getClientIP, getRedis } from '../_lib/rateLimit.js';
import { requireSession } from '../_lib/session.js';
import {
  ErrorCode,
  rateLimited,
  sendError,
  serverError,
  serviceUnavailable,
} from '../_lib/shared.js';

const GRANT_ID = /^[0-9a-f]{32}$/;

function hostOf(clientId: string): string {
  try {
    return new URL(clientId).host;
  } catch {
    return '';
  }
}

// No check of the account access switch: a maker can end a grant while the switch is off,
// and the grant is then gone when the switch turns on again.
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<VercelResponse | undefined> {
  if (req.method === 'OPTIONS') return res.status(204).end();
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'GET, DELETE, OPTIONS');
    return sendError(res, 405, ErrorCode.METHOD_NOT_ALLOWED);
  }
  try {
    // By address first: the session check reads Redis for each cookie, a bad one too.
    const byAddress = await checkRateLimit(getClientIP(req), 'oauth.grants');
    if (!byAddress.allowed) return rateLimited(res, byAddress.retryAfterSeconds);
    const session = await requireSession(req, res);
    if (!session) return undefined;
    const limit = await checkRateLimit(session.userId, 'oauth.grants');
    if (!limit.allowed) return rateLimited(res, limit.retryAfterSeconds);
    const redis = getRedis();
    if (redis === null) return serviceUnavailable(res);

    if (req.method === 'GET') {
      const grants = await listGrants(redis, session.userId);
      return res.status(200).json({
        grants: grants.map((grant) => ({
          id: grant.id,
          clientName: grant.clientName,
          clientHost: hostOf(grant.clientId),
          scopes: grant.scopes,
          createdAt: grant.createdAt,
        })),
      });
    }

    const { id } = req.query;
    if (typeof id !== 'string' || !GRANT_ID.test(id)) {
      return sendError(res, 400, ErrorCode.VALIDATION_ERROR);
    }
    if (!(await revokeGrant(redis, session.userId, id))) {
      return sendError(res, 404, ErrorCode.NOT_FOUND);
    }
    return res.status(204).end();
  } catch (error) {
    logger.error('oauth/grants failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return serverError(res);
  }
}
