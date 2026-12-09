import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Redis } from 'ioredis';
import { clearConsentBrowserCookie, readConsentBrowserCookie } from '../_lib/cookies.js';
import { appOrigin } from '../_lib/docsAsk/origin.js';
import { logger } from '../_lib/logger.js';
import { accountAccessEnabled, accountAccessFor } from '../_lib/oauth/metadata.js';
import {
  browserCookieTag,
  clientRedirect,
  fromBrowser,
  readPendingRequest,
  takePendingRequest,
} from '../_lib/oauth/request.js';
import type { PendingRequest } from '../_lib/oauth/request.js';
import { OPT_IN_SCOPES, createAuthorizationCode } from '../_lib/oauth/store.js';
import type { OAuthScope } from '../_lib/oauth/store.js';
import { checkRateLimit, getClientIP, getRedis } from '../_lib/rateLimit.js';
import { requireSession } from '../_lib/session.js';
import {
  ErrorCode,
  rateLimited,
  sendError,
  serverError,
  serviceUnavailable,
} from '../_lib/shared.js';

const REQUEST_ID = /^[A-Za-z0-9_-]{43}$/;

function requestId(value: unknown): string | null {
  return typeof value === 'string' && REQUEST_ID.test(value) ? value : null;
}

// A redirect URI can be an app scheme, which has no host to show.
function redirectTarget(redirectUri: string): string {
  const url = new URL(redirectUri);
  return url.host === '' ? url.protocol : url.host;
}

const optionalOf = (request: PendingRequest): OAuthScope[] =>
  request.scopes.filter((scope) => OPT_IN_SCOPES.includes(scope));

/** The scopes of the grant: null for a choice that the request does not offer. */
function grantedScopes(request: PendingRequest, optIn: unknown): readonly OAuthScope[] | null {
  const chosen: unknown[] = optIn === undefined ? [] : Array.isArray(optIn) ? optIn : [null];
  const optional = optionalOf(request);
  if (!chosen.every((scope) => optional.some((offered) => offered === scope))) return null;
  return request.scopes.filter((scope) => !optional.includes(scope) || chosen.includes(scope));
}

async function requestOfBrowser(
  redis: Redis,
  req: VercelRequest,
  id: string | null
): Promise<PendingRequest | null> {
  if (id === null) return null;
  const request = await readPendingRequest(redis, id);
  const cookie = readConsentBrowserCookie(req, browserCookieTag(id));
  return request !== null && fromBrowser(request, cookie) ? request : null;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<VercelResponse | undefined> {
  if (req.method === 'OPTIONS') return res.status(204).end();
  res.setHeader('Cache-Control', 'no-store');
  if (!accountAccessEnabled()) return serviceUnavailable(res);
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return sendError(res, 405, ErrorCode.METHOD_NOT_ALLOWED);
  }
  try {
    // By address first: the session check reads Redis for each cookie, a bad one too.
    const byAddress = await checkRateLimit(getClientIP(req), 'oauth.consent');
    if (!byAddress.allowed) return rateLimited(res, byAddress.retryAfterSeconds);
    const session = await requireSession(req, res);
    if (!session) return undefined;
    // Only this endpoint makes a code, so an account outside the staff stage gets no grant.
    if (!accountAccessFor(session.userId)) return serviceUnavailable(res);
    const limit = await checkRateLimit(session.userId, 'oauth.consent');
    if (!limit.allowed) return rateLimited(res, limit.retryAfterSeconds);
    const redis = getRedis();
    if (redis === null) return serviceUnavailable(res);

    if (req.method === 'GET') {
      const request = await requestOfBrowser(redis, req, requestId(req.query.request));
      if (request === null) return sendError(res, 404, ErrorCode.NOT_FOUND);
      return res.status(200).json({
        clientName: request.clientName,
        clientHost: request.clientHost,
        redirectTarget: redirectTarget(request.redirectUri),
        scopes: request.scopes,
        optional: optionalOf(request),
      });
    }

    const contentType = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') {
      return sendError(res, 415, ErrorCode.VALIDATION_ERROR);
    }
    const body = req.body as
      | { request?: unknown; approve?: unknown; optIn?: unknown }
      | null
      | undefined;
    const id = requestId(body?.request);
    if (id === null || typeof body?.approve !== 'boolean') {
      return sendError(res, 400, ErrorCode.VALIDATION_ERROR);
    }
    const origin = appOrigin();
    const request = await requestOfBrowser(redis, req, id);
    if (request === null) return sendError(res, 404, ErrorCode.NOT_FOUND);
    if (!body.approve) {
      if ((await takePendingRequest(redis, id)) === null) {
        return sendError(res, 404, ErrorCode.NOT_FOUND);
      }
      clearConsentBrowserCookie(res, browserCookieTag(id));
      return res
        .status(200)
        .json({ redirectTo: clientRedirect(request, origin, { error: 'access_denied' }) });
    }
    const scopes = grantedScopes(request, body.optIn);
    if (scopes === null || scopes.length === 0) {
      return sendError(res, 400, ErrorCode.VALIDATION_ERROR);
    }
    // The code comes before the take, so a failed write leaves the request for a retry.
    // When two approvals overlap, only the one that takes the request sends its code out.
    // The other code stays unknown and expires.
    const code = await createAuthorizationCode(redis, {
      userId: session.userId,
      clientId: request.clientId,
      clientName: request.clientName,
      redirectUri: request.redirectUri,
      scopes,
      resource: request.resource,
      codeChallenge: request.codeChallenge,
    });
    if ((await takePendingRequest(redis, id)) === null) {
      return sendError(res, 404, ErrorCode.NOT_FOUND);
    }
    clearConsentBrowserCookie(res, browserCookieTag(id));
    return res.status(200).json({ redirectTo: clientRedirect(request, origin, { code }) });
  } catch (error) {
    logger.error('oauth/consent failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return serverError(res);
  }
}
