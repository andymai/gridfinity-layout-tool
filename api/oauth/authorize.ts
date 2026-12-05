import type { VercelRequest, VercelResponse } from '@vercel/node';
import { setConsentBrowserCookie } from '../lib/cookies.js';
import { appOrigin } from '../lib/docsAsk/origin.js';
import { logger } from '../lib/logger.js';
import { redirectUriAllowed, resolveClient } from '../lib/oauth/client.js';
import { accountAccessEnabled, accountResource } from '../lib/oauth/metadata.js';
import {
  STATE_MAX_LENGTH,
  browserCookieTag,
  browserSecret,
  createPendingRequest,
  isCodeChallenge,
  parseScopes,
} from '../lib/oauth/request.js';
import { hashSecret } from '../lib/oauth/store.js';
import { checkRateLimit, getClientIP, getRedis } from '../lib/rateLimit.js';

type PageError =
  | 'unavailable'
  | 'rate_limited'
  | 'invalid_client'
  | 'invalid_redirect'
  | 'invalid_request'
  | 'unsupported_response_type'
  | 'invalid_target'
  | 'invalid_scope';

// No error goes to the redirect URI from here. Each host can publish a client document, so
// a redirect with no answer from the maker would make this endpoint an open redirect
// (RFC 9700, section 4.11). The app's page shows the error.
function toPage(res: VercelResponse, params: Record<string, string>): VercelResponse {
  const url = new URL('/connect', appOrigin());
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  res.setHeader('Cache-Control', 'no-store');
  return res.redirect(302, url.href);
}

const pageError = (res: VercelResponse, error: PageError): VercelResponse => toPage(res, { error });

function one(req: VercelRequest, name: string): string | undefined | null {
  const query: Partial<Record<string, string | string[]>> = req.query;
  const value = query[name];
  if (value === undefined) return undefined;
  return typeof value === 'string' && !value.includes('\0') ? value : null;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<VercelResponse> {
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!accountAccessEnabled()) return pageError(res, 'unavailable');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    return res.status(405).json({ error: 'invalid_request' });
  }
  try {
    const limit = await checkRateLimit(getClientIP(req), 'oauth.authorize');
    if (!limit.allowed) return pageError(res, 'rate_limited');
    const redis = getRedis();
    if (redis === null) return pageError(res, 'unavailable');

    const clientId = one(req, 'client_id');
    if (!clientId) return pageError(res, 'invalid_client');
    const resolved = await resolveClient(redis, clientId);
    if (!resolved.ok) return pageError(res, 'invalid_client');
    const { client } = resolved;
    const redirectUri = one(req, 'redirect_uri');
    if (!redirectUri || !redirectUriAllowed(client, redirectUri)) {
      return pageError(res, 'invalid_redirect');
    }

    const origin = appOrigin();
    const refuse = (error: PageError): VercelResponse => pageError(res, error);
    const state = one(req, 'state');
    if (state === null || (state !== undefined && state.length > STATE_MAX_LENGTH)) {
      return refuse('invalid_request');
    }
    const responseType = one(req, 'response_type');
    if (!responseType) return refuse('invalid_request');
    if (responseType !== 'code') return refuse('unsupported_response_type');
    const codeChallenge = one(req, 'code_challenge');
    if (
      !codeChallenge ||
      !isCodeChallenge(codeChallenge) ||
      one(req, 'code_challenge_method') !== 'S256'
    ) {
      return refuse('invalid_request');
    }
    const resource = one(req, 'resource');
    if (resource === null) return refuse('invalid_request');
    if (resource !== undefined && resource !== accountResource(origin)) {
      return refuse('invalid_target');
    }
    const scope = one(req, 'scope');
    if (scope === null) return refuse('invalid_request');
    // A request with no scope gets the read scope only, never the write scope.
    const scopes = scope === undefined ? (['library:read'] as const) : parseScopes(scope);
    if (scopes === null) return refuse('invalid_scope');

    const browser = browserSecret();
    const request = await createPendingRequest(redis, {
      clientId,
      clientName: client.name,
      clientHost: client.host,
      redirectUri,
      scopes,
      resource: accountResource(origin),
      codeChallenge,
      state,
      browser: hashSecret(browser),
    });
    setConsentBrowserCookie(res, browserCookieTag(request), browser);
    return toPage(res, { request });
  } catch (error) {
    logger.error('oauth/authorize failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return pageError(res, 'unavailable');
  }
}
