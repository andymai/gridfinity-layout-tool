import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sessionAccessKey } from '../_lib/accountDeletion.js';
import { MAKER_IN_APP, appVersionOf, isOk } from '../_lib/agent/index.js';
import { logger } from '../_lib/logger.js';
import { accountStore } from '../_lib/mcp/accountStore.js';
import type { SaveRefusal } from '../_lib/mcp/accountStore.js';
import { VERSION_LIMITS, redisVersions } from '../_lib/mcp/versionStore.js';
import { checkRateLimit, getClientIP } from '../_lib/rateLimit.js';
import { requireSession } from '../_lib/session.js';
import type { ErrorCodeType } from '../_lib/shared.js';
import {
  ErrorCode,
  rateLimited,
  sendError,
  serverError,
  serviceUnavailable,
} from '../_lib/shared.js';

const VERSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// 409 for each refusal that the state of the item gives: the app reads `reason` and `detail`.
// The message of the store names tools of an assistant, so it stays on the server.
const CONFLICT = [409, ErrorCode.VALIDATION_ERROR] as const;
const REFUSAL: Record<SaveRefusal, readonly [number, ErrorCodeType]> = {
  gone: [404, ErrorCode.NOT_FOUND],
  unavailable: [503, ErrorCode.SERVICE_UNAVAILABLE],
  rate: [429, ErrorCode.RATE_LIMITED],
  changed: CONFLICT,
  refused: CONFLICT,
  quota: CONFLICT,
  invalid: CONFLICT,
};

/**
 * GET  /api/oauth/versions            the copies that the server keeps of the account's items
 * POST /api/oauth/versions  { id }    puts one item back as a copy has it
 *
 * No check of the account access switch: a maker can undo the change of an
 * assistant while the switch is off, as with a grant.
 */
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
    const byAddress = await checkRateLimit(getClientIP(req), 'oauth.versions');
    if (!byAddress.allowed) return rateLimited(res, byAddress.retryAfterSeconds);
    const session = await requireSession(req, res);
    if (!session) return undefined;
    const limit = await checkRateLimit(session.userId, 'oauth.versions');
    if (!limit.allowed) return rateLimited(res, limit.retryAfterSeconds);

    if (req.method === 'GET') {
      const versions = await redisVersions.list(session.userId);
      if (versions === null) return serviceUnavailable(res);
      return res
        .status(200)
        .json({ versions: versions.map(appVersionOf), keptDays: VERSION_LIMITS.KEPT_DAYS });
    }

    const contentType = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') {
      return sendError(res, 415, ErrorCode.VALIDATION_ERROR);
    }
    const { id } = (req.body ?? {}) as { id?: unknown };
    if (typeof id !== 'string' || !VERSION_ID.test(id)) {
      return sendError(res, 400, ErrorCode.VALIDATION_ERROR);
    }
    const store = accountStore(redisVersions, sessionAccessKey(req));
    const restored = await store.restoreVersion(session.userId, id, MAKER_IN_APP);
    if (isOk(restored)) {
      const { report } = restored.value;
      return res
        .status(200)
        .json({ kind: report.kind, itemId: restored.value.id, name: report.name });
    }
    const { reason, detail } = restored.error;
    const [status, code] = REFUSAL[reason];
    return res
      .status(status)
      .json({ error: code, code, reason, ...(detail === undefined ? {} : { detail }) });
  } catch (error) {
    logger.error('oauth/versions failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return serverError(res);
  }
}
