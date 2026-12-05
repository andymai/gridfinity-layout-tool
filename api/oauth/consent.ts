import type { VercelRequest, VercelResponse } from '@vercel/node';
import { appOrigin } from '../lib/docsAsk/origin.js';
import { logger } from '../lib/logger.js';
import { accountAccessEnabled } from '../lib/oauth/metadata.js';
import { clientRedirect, readPendingRequest, takePendingRequest } from '../lib/oauth/request.js';
import { createAuthorizationCode } from '../lib/oauth/store.js';
import { checkRateLimit, getRedis } from '../lib/rateLimit.js';
import { requireSession } from '../lib/session.js';
import {
  ErrorCode,
  rateLimited,
  sendError,
  serverError,
  serviceUnavailable,
} from '../lib/shared.js';

const REQUEST_ID = /^[A-Za-z0-9_-]{43}$/;

function requestId(value: unknown): string | null {
  return typeof value === 'string' && REQUEST_ID.test(value) ? value : null;
}

// A redirect URI can be an app scheme, which has no host to show.
function redirectTarget(redirectUri: string): string {
  const url = new URL(redirectUri);
  return url.host === '' ? url.protocol : url.host;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<VercelResponse | undefined> {
  res.setHeader('Cache-Control', 'no-store');
  if (!accountAccessEnabled()) return serviceUnavailable(res);
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return sendError(res, 405, ErrorCode.METHOD_NOT_ALLOWED);
  }
  try {
    const session = await requireSession(req, res);
    if (!session) return undefined;
    const limit = await checkRateLimit(session.userId, 'oauth.consent');
    if (!limit.allowed) return rateLimited(res, limit.retryAfterSeconds);
    const redis = getRedis();
    if (redis === null) return serviceUnavailable(res);

    if (req.method === 'GET') {
      const id = requestId(req.query.request);
      const request = id === null ? null : await readPendingRequest(redis, id);
      if (request === null) return sendError(res, 404, ErrorCode.NOT_FOUND);
      return res.status(200).json({
        clientName: request.clientName,
        clientHost: request.clientHost,
        redirectTarget: redirectTarget(request.redirectUri),
        scopes: request.scopes,
      });
    }

    const contentType = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') {
      return sendError(res, 415, ErrorCode.VALIDATION_ERROR);
    }
    const body = req.body as { request?: unknown; approve?: unknown } | null | undefined;
    const id = requestId(body?.request);
    if (id === null || typeof body?.approve !== 'boolean') {
      return sendError(res, 400, ErrorCode.VALIDATION_ERROR);
    }
    const origin = appOrigin();
    if (!body.approve) {
      const denied = await takePendingRequest(redis, id);
      if (denied === null) return sendError(res, 404, ErrorCode.NOT_FOUND);
      return res
        .status(200)
        .json({ redirectTo: clientRedirect(denied, origin, { error: 'access_denied' }) });
    }
    const request = await readPendingRequest(redis, id);
    if (request === null) return sendError(res, 404, ErrorCode.NOT_FOUND);
    // The code comes before the take, so a failed write leaves the request for a retry.
    // When two approvals overlap, only the one that takes the request sends its code out.
    // The other code stays unknown and expires.
    const code = await createAuthorizationCode(redis, {
      userId: session.userId,
      clientId: request.clientId,
      clientName: request.clientName,
      redirectUri: request.redirectUri,
      scopes: request.scopes,
      resource: request.resource,
      codeChallenge: request.codeChallenge,
    });
    if ((await takePendingRequest(redis, id)) === null) {
      return sendError(res, 404, ErrorCode.NOT_FOUND);
    }
    return res.status(200).json({ redirectTo: clientRedirect(request, origin, { code }) });
  } catch (error) {
    logger.error('oauth/consent failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return serverError(res);
  }
}
