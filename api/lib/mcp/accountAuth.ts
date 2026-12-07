import type { AuthInfo } from '@modelcontextprotocol/server';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { appOrigin } from '../docsAsk/origin.js';
import { accountAccessFor, accountResource } from '../oauth/metadata.js';
import { readAccessToken } from '../oauth/store.js';
import { checkRateLimit, getRedis } from '../rateLimit.js';
import { refuse } from './door.js';

// An access token is `gflt_at_` and 43 base64url characters.
// The bound keeps a long header out of the hash.
const BEARER = /^Bearer ([A-Za-z0-9_-]{20,128})$/i;

/** RFC 9728, 5.1: the challenge names the metadata document, so a client can find the sign-in. */
export function challenge(origin: string, error?: 'invalid_token'): string {
  const metadata = `${origin}/.well-known/oauth-protected-resource/api/mcp/account`;
  return `Bearer resource_metadata="${metadata}"${error ? `, error="${error}"` : ''}`;
}

export async function authorizeAccount(
  req: VercelRequest,
  res: VercelResponse
): Promise<AuthInfo | null> {
  const origin = appOrigin();
  const header = req.headers.authorization;
  if (header === undefined) {
    refuse(res, 401, 'Sign in to use this server.', { 'WWW-Authenticate': challenge(origin) });
    return null;
  }
  const invalid = (): null => {
    refuse(res, 401, 'The access token is not valid. Sign in again.', {
      'WWW-Authenticate': challenge(origin, 'invalid_token'),
    });
    return null;
  };
  const token = BEARER.exec(header)?.[1];
  if (token === undefined) return invalid();
  const redis = getRedis();
  if (redis === null) {
    refuse(res, 503, 'Account access is not available at this time.');
    return null;
  }
  const access = await readAccessToken(redis, token, accountResource(origin));
  if (access === null) return invalid();
  // A grant from before the staff stage, or of an account that left the staff list, stays shut.
  if (!accountAccessFor(access.userId)) {
    refuse(res, 503, 'Account access is not available at this time.');
    return null;
  }
  const limit = await checkRateLimit(access.userId, 'mcp.account');
  if (!limit.allowed) {
    refuse(res, 429, 'Too many calls. Try again later.', {
      'Retry-After': String(limit.retryAfterSeconds ?? 60),
    });
    return null;
  }
  return {
    token,
    clientId: access.clientId,
    scopes: [...access.scopes],
    extra: { userId: access.userId, grantId: access.grantId, clientName: access.clientName },
  };
}
