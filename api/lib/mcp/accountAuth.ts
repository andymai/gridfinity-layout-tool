import type { AuthInfo } from '@modelcontextprotocol/server';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { appOrigin } from '../docsAsk/origin.js';
import { accountAccessFor, accountResource } from '../oauth/metadata.js';
import { OAUTH_SCOPES, readAccessToken } from '../oauth/store.js';
import type { OAuthScope } from '../oauth/store.js';
import { checkRateLimit, getRedis } from '../rateLimit.js';
import { ACCOUNT_READ_TOOL_NAMES } from './accountTools.js';
import { ACCOUNT_WRITE_TOOL_NAMES } from './accountWriteTools.js';
import { refuse } from './door.js';
import { ACCOUNT_EDIT_TOOL_NAMES } from './editTools.js';
import { ACCOUNT_PROPOSAL_TOOL_NAMES } from './proposalTools.js';
import { needsAccess } from './scopeGate.js';

// An access token is `gflt_at_` and 43 base64url characters.
// The bound keeps a long header out of the hash.
const BEARER = /^Bearer ([A-Za-z0-9_-]{20,128})$/i;

/** RFC 9728, 5.1: the challenge names the metadata document, so a client can find the sign-in. */
export function challenge(origin: string, error?: 'invalid_token'): string {
  const metadata = `${origin}/.well-known/oauth-protected-resource/api/mcp/account`;
  return `Bearer resource_metadata="${metadata}"${error ? `, error="${error}"` : ''}`;
}

const TOOLS_OF: readonly (readonly [OAuthScope, readonly string[]])[] = [
  ['library:read', ACCOUNT_READ_TOOL_NAMES],
  ['library:write', [...ACCOUNT_WRITE_TOOL_NAMES, ...ACCOUNT_PROPOSAL_TOOL_NAMES]],
  ['library:edit', ACCOUNT_EDIT_TOOL_NAMES],
];

/** The scope that a `tools/call` message needs. A planning tool and each other method need none. */
export function scopeOfCall(body: unknown): OAuthScope | null {
  const message: unknown = Array.isArray(body) ? body[0] : body;
  if (typeof message !== 'object' || message === null) return null;
  const { method, params } = message as { method?: unknown; params?: unknown };
  if (method !== 'tools/call' || typeof params !== 'object' || params === null) return null;
  const { name } = params as { name?: unknown };
  return TOOLS_OF.find(([, names]) => names.includes(name as string))?.[0] ?? null;
}

/**
 * RFC 6750, 3.1, as the MCP authorization text asks: the scopes that the call
 * needs with the scopes of the grant, so a client that asks again keeps what it has.
 */
export function scopeChallenge(
  origin: string,
  granted: readonly string[],
  needed: OAuthScope
): string {
  const scope = OAUTH_SCOPES.filter((one) => one === needed || granted.includes(one)).join(' ');
  return `Bearer error="insufficient_scope", scope="${scope}", resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp/account", error_description="This tool needs the scope ${needed}"`;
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
  const needed = scopeOfCall(req.body);
  if (needed !== null && !access.scopes.includes(needed)) {
    refuse(res, 403, needsAccess(needed), {
      'WWW-Authenticate': scopeChallenge(origin, access.scopes, needed),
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
