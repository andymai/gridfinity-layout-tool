import type { VercelRequest, VercelResponse } from '@vercel/node';
import { appOrigin } from '../lib/docsAsk/origin.js';
import { logger } from '../lib/logger.js';
import { accountAccessEnabled, accountResource } from '../lib/oauth/metadata.js';
import { OAUTH_SCOPES, exchangeCode, refreshTokens } from '../lib/oauth/store.js';
import type { OAuthScope, TokenResult } from '../lib/oauth/store.js';
import { checkRateLimit, getClientIP, getRedis } from '../lib/rateLimit.js';

type TokenError =
  | 'invalid_request'
  | 'invalid_grant'
  | 'invalid_scope'
  | 'invalid_target'
  | 'unsupported_grant_type'
  | 'temporarily_unavailable'
  | 'server_error';

function refuse(res: VercelResponse, status: number, error: TokenError): VercelResponse {
  return res.status(status).json({ error });
}

const PARAMETERS = [
  'grant_type',
  'client_id',
  'code',
  'redirect_uri',
  'code_verifier',
  'refresh_token',
  'scope',
  'resource',
] as const;
type Parameters = Partial<Record<(typeof PARAMETERS)[number], string>>;

// A parameter that comes two times is an array, and RFC 6749 refuses a repeat. To read it
// as absent would drop a `scope` or a `resource` that the client sent.
function parametersOf(body: unknown): Parameters | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const parameters: Parameters = {};
  for (const name of PARAMETERS) {
    const value: unknown = (body as Record<string, unknown>)[name];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.includes('\0')) return null;
    parameters[name] = value;
  }
  return parameters;
}

function scopesOf(value: string | undefined): readonly OAuthScope[] | null | undefined {
  if (value === undefined) return undefined;
  const scopes = value.split(' ').filter(Boolean);
  const known: readonly string[] = OAUTH_SCOPES;
  if (scopes.length === 0 || !scopes.every((scope) => known.includes(scope))) return null;
  return scopes as OAuthScope[];
}

/**
 * The OAuth token endpoint, for public clients: a code with its PKCE verifier, or a refresh
 * token, gets an access token for the account MCP endpoint.
 */
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<VercelResponse> {
  if (req.method === 'OPTIONS') return res.status(204).end();
  res.setHeader('Cache-Control', 'no-store');
  if (!accountAccessEnabled()) return refuse(res, 503, 'temporarily_unavailable');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return refuse(res, 405, 'invalid_request');
  }
  const contentType = (req.headers['content-type'] ?? '').split(';')[0].trim();
  if (contentType.toLowerCase() !== 'application/x-www-form-urlencoded') {
    return refuse(res, 415, 'invalid_request');
  }
  try {
    const limit = await checkRateLimit(getClientIP(req), 'oauth.token');
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds ?? 60));
      return refuse(res, 429, 'temporarily_unavailable');
    }
    const redis = getRedis();
    if (redis === null) return refuse(res, 503, 'temporarily_unavailable');

    const parameters = parametersOf(req.body);
    if (parameters === null) return refuse(res, 400, 'invalid_request');
    const { grant_type: grantType, client_id: clientId, resource } = parameters;
    if (grantType !== 'authorization_code' && grantType !== 'refresh_token') {
      return refuse(res, 400, grantType ? 'unsupported_grant_type' : 'invalid_request');
    }
    // Before either grant, so that a refusal does not use a refresh token up.
    if (resource !== undefined && resource !== accountResource(appOrigin())) {
      return refuse(res, 400, 'invalid_target');
    }
    let result: TokenResult;
    if (grantType === 'authorization_code') {
      const { code, redirect_uri: redirectUri, code_verifier: codeVerifier } = parameters;
      if (!clientId || !code || !redirectUri || !codeVerifier) {
        return refuse(res, 400, 'invalid_request');
      }
      result = await exchangeCode(redis, { code, clientId, redirectUri, codeVerifier, resource });
    } else {
      const refreshToken = parameters.refresh_token;
      if (!clientId || !refreshToken) return refuse(res, 400, 'invalid_request');
      const scopes = scopesOf(parameters.scope);
      if (scopes === null) return refuse(res, 400, 'invalid_scope');
      result = await refreshTokens(redis, { refreshToken, clientId, scopes });
    }
    if (!result.ok) return refuse(res, 400, result.error);
    res.setHeader('Pragma', 'no-cache');
    return res.status(200).json({
      access_token: result.tokens.accessToken,
      token_type: 'Bearer',
      expires_in: result.tokens.expiresIn,
      refresh_token: result.tokens.refreshToken,
      scope: result.tokens.scopes.join(' '),
    });
  } catch (error) {
    logger.error('oauth/token failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return refuse(res, 500, 'server_error');
  }
}
