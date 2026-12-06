import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Redis } from 'ioredis';
import {
  oauthAccessKey,
  oauthCodeKey,
  oauthDeadGrantKey,
  oauthGrantKey,
  oauthRefreshKey,
  oauthUsedKey,
  userOauthGrantsKey,
  userProfileKey,
} from '../redisKeys.js';

export const OAUTH_SCOPES = ['library:read', 'library:write', 'library:edit'] as const;
export type OAuthScope = (typeof OAUTH_SCOPES)[number];

/** A grant holds one of these only when the maker turned it on at consent. */
export const OPT_IN_SCOPES: readonly OAuthScope[] = ['library:edit'];

export const CODE_TTL_SECONDS = 60;
export const ACCESS_TTL_SECONDS = 60 * 60;
export const REFRESH_TTL_SECONDS = 90 * 24 * 60 * 60;
export const GRANTS_PER_ACCOUNT_MAX = 20;

export interface OAuthGrant {
  readonly id: string;
  readonly userId: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly scopes: readonly OAuthScope[];
  /** The server that the tokens of this grant are for. */
  readonly resource: string;
  readonly createdAt: number;
}

export interface AuthorizationRequest {
  readonly userId: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly redirectUri: string;
  readonly scopes: readonly OAuthScope[];
  readonly resource: string;
  /** The S256 challenge of PKCE. */
  readonly codeChallenge: string;
}

export interface TokenSet {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresIn: number;
  readonly scopes: readonly OAuthScope[];
}

export type OAuthErrorCode = 'invalid_grant' | 'invalid_scope' | 'invalid_target';
// `api/` cannot import from `src/`, so this is not the app's `Result` type.
export type TokenResult =
  | { readonly ok: true; readonly tokens: TokenSet }
  | { readonly ok: false; readonly error: OAuthErrorCode };

export interface AccessRecord {
  readonly grantId: string;
  readonly userId: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly scopes: readonly OAuthScope[];
}

interface StoredCode extends AuthorizationRequest {
  readonly grantId: string;
}
interface StoredToken {
  readonly grantId: string;
  readonly userId: string;
  readonly scopes: readonly OAuthScope[];
}

// The read, the delete and the replay mark are one step. With a gap between them, a second
// request in the gap would find no secret and no mark, and the first one would keep its grant.
const CONSUME_LUA = `
local record = redis.call('GET', KEYS[1])
if not record then return false end
redis.call('SET', KEYS[2], record, 'EX', ARGV[1])
redis.call('DEL', KEYS[1])
return record
`;

// One step makes the grant, so that these hold with requests that overlap:
// a deleted account gets no grant, a grant that a replay ended does not come into being,
// and an account does not go over its limit. The ids of expired grants leave the index first,
// so that they do not count against a grant that still works.
const CREATE_GRANT_LUA = `
if redis.call('EXISTS', KEYS[3]) == 0 or redis.call('EXISTS', KEYS[4]) == 1 then return false end
for _, id in ipairs(redis.call('ZRANGE', KEYS[2], 0, -1)) do
  if redis.call('EXISTS', ARGV[6] .. id) == 0 then redis.call('ZREM', KEYS[2], id) end
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[4])
redis.call('ZADD', KEYS[2], ARGV[3], ARGV[2])
redis.call('EXPIRE', KEYS[2], ARGV[4])
local over = redis.call('ZCARD', KEYS[2]) - tonumber(ARGV[5])
if over > 0 then
  for _, id in ipairs(redis.call('ZRANGE', KEYS[2], 0, over - 1)) do
    redis.call('DEL', ARGV[6] .. id)
    redis.call('ZREM', KEYS[2], id)
  end
end
return 1
`;

// One step, so that a grant made at the same time is either in the index and ends here,
// or comes after and stays in the index for the next call.
const REVOKE_ALL_LUA = `
for _, id in ipairs(redis.call('ZRANGE', KEYS[1], 0, -1)) do
  redis.call('DEL', ARGV[1] .. id)
end
return redis.call('DEL', KEYS[1])
`;

interface OAuthCommands extends Redis {
  oauthRevokeAll(indexKey: string, grantKeyPrefix: string): Promise<number>;
  oauthConsume(key: string, usedKey: string, usedTtlSeconds: number): Promise<string | null>;
  oauthCreateGrant(
    grantKey: string,
    indexKey: string,
    profileKey: string,
    deadKey: string,
    grant: string,
    grantId: string,
    createdAt: number,
    ttlSeconds: number,
    max: number,
    grantKeyPrefix: string
  ): Promise<number | null>;
}

function commands(redis: Redis): OAuthCommands {
  const client = redis as OAuthCommands;
  if (typeof client.oauthConsume !== 'function') {
    client.defineCommand('oauthConsume', { numberOfKeys: 2, lua: CONSUME_LUA });
    client.defineCommand('oauthCreateGrant', { numberOfKeys: 4, lua: CREATE_GRANT_LUA });
    client.defineCommand('oauthRevokeAll', { numberOfKeys: 1, lua: REVOKE_ALL_LUA });
  }
  return client;
}

async function run(pipeline: ReturnType<Redis['pipeline']>): Promise<void> {
  const results = await pipeline.exec();
  if (results === null) throw new Error('OAuth store: the Redis connection was lost');
  for (const [error] of results) if (error) throw error;
}

const refused = (error: OAuthErrorCode): TokenResult => ({ ok: false, error });

function secret(prefix: string): string {
  return `${prefix}${randomBytes(32).toString('base64url')}`;
}

/** Redis holds this and never the secret, so a read of the store gives no token that works. */
export function hashSecret(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

// Each stored value is this module's own JSON, so the callers name its type.
function parse(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;

/** True when `verifier` is the secret behind the S256 `challenge`. */
export function verifyPkce(verifier: string, challenge: string): boolean {
  if (!VERIFIER.test(verifier)) return false;
  const given = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  const wanted = Buffer.from(challenge);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** A code for the client to exchange. It works one time, for 60 seconds. */
export async function createAuthorizationCode(
  redis: Redis,
  request: AuthorizationRequest
): Promise<string> {
  const code = secret('');
  const stored: StoredCode = { ...request, grantId: randomBytes(16).toString('hex') };
  await redis.set(oauthCodeKey(hashSecret(code)), JSON.stringify(stored), 'EX', CODE_TTL_SECONDS);
  return code;
}

async function issueTokens(redis: Redis, token: StoredToken): Promise<TokenSet> {
  const accessToken = secret('gflt_at_');
  const refreshToken = secret('gflt_rt_');
  const stored = JSON.stringify(token);
  await run(
    redis
      .pipeline()
      .set(oauthAccessKey(hashSecret(accessToken)), stored, 'EX', ACCESS_TTL_SECONDS)
      .set(oauthRefreshKey(hashSecret(refreshToken)), stored, 'EX', REFRESH_TTL_SECONDS)
  );
  return { accessToken, refreshToken, expiresIn: ACCESS_TTL_SECONDS, scopes: token.scopes };
}

async function readGrant(redis: Redis, grantId: string): Promise<OAuthGrant | null> {
  return parse(await redis.get(oauthGrantKey(grantId))) as OAuthGrant | null;
}

/** The account's grants, oldest first. It drops the ids of grants that expired. */
export async function listGrants(redis: Redis, userId: string): Promise<OAuthGrant[]> {
  const ids = await redis.zrange(userOauthGrantsKey(userId), 0, -1);
  if (ids.length === 0) return [];
  const records = await redis.mget(...ids.map(oauthGrantKey));
  const grants: OAuthGrant[] = [];
  const gone: string[] = [];
  records.forEach((record, index) => {
    const grant = parse(record) as OAuthGrant | null;
    if (grant === null) gone.push(ids[index]);
    else grants.push(grant);
  });
  if (gone.length > 0) await redis.zrem(userOauthGrantsKey(userId), ...gone);
  return grants;
}

/** Ends a grant. Each of its tokens stops at once, because a token is good only while its grant is. */
export async function revokeGrant(redis: Redis, userId: string, grantId: string): Promise<boolean> {
  const grant = await readGrant(redis, grantId);
  if (grant?.userId !== userId) return false;
  await run(redis.pipeline().del(oauthGrantKey(grantId)).zrem(userOauthGrantsKey(userId), grantId));
  return true;
}

/**
 * Ends every grant of an account. A call after the account's profile is gone is the last
 * one that the account needs: from then on no code of the account makes a grant.
 */
export async function revokeAllGrants(redis: Redis, userId: string): Promise<void> {
  await commands(redis).oauthRevokeAll(userOauthGrantsKey(userId), oauthGrantKey(''));
}

// A secret came a second time, so one of its two holders stole it. The dead mark goes in
// first: the grant of a code can still be on its way, and the mark stops it.
async function endGrantOfReplay(redis: Redis, hash: string): Promise<void> {
  const used = parse(await redis.get(oauthUsedKey(hash))) as StoredToken | null;
  if (used === null) return;
  await run(
    redis
      .pipeline()
      .set(oauthDeadGrantKey(used.grantId), '1', 'EX', ACCESS_TTL_SECONDS)
      .del(oauthGrantKey(used.grantId))
      .zrem(userOauthGrantsKey(used.userId), used.grantId)
  );
}

export interface CodeExchange {
  readonly code: string;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly codeVerifier: string;
  /** The server that the client wants tokens for, when it says. */
  readonly resource?: string;
  readonly now?: number;
}

/**
 * Exchanges a code for the first tokens of a new grant. A code that comes a second time ends
 * the grant that its first use made.
 */
export async function exchangeCode(redis: Redis, exchange: CodeExchange): Promise<TokenResult> {
  const hash = hashSecret(exchange.code);
  const stored = parse(
    await commands(redis).oauthConsume(oauthCodeKey(hash), oauthUsedKey(hash), REFRESH_TTL_SECONDS)
  ) as StoredCode | null;
  if (stored === null) {
    await endGrantOfReplay(redis, hash);
    return refused('invalid_grant');
  }
  if (
    stored.clientId !== exchange.clientId ||
    stored.redirectUri !== exchange.redirectUri ||
    !verifyPkce(exchange.codeVerifier, stored.codeChallenge)
  ) {
    return refused('invalid_grant');
  }
  if (exchange.resource !== undefined && exchange.resource !== stored.resource) {
    return refused('invalid_target');
  }
  const grant: OAuthGrant = {
    id: stored.grantId,
    userId: stored.userId,
    clientId: stored.clientId,
    clientName: stored.clientName,
    scopes: stored.scopes,
    resource: stored.resource,
    createdAt: exchange.now ?? Date.now(),
  };
  const made = await commands(redis).oauthCreateGrant(
    oauthGrantKey(grant.id),
    userOauthGrantsKey(grant.userId),
    userProfileKey(grant.userId),
    oauthDeadGrantKey(grant.id),
    JSON.stringify(grant),
    grant.id,
    grant.createdAt,
    REFRESH_TTL_SECONDS,
    GRANTS_PER_ACCOUNT_MAX,
    oauthGrantKey('')
  );
  if (made === null) return refused('invalid_grant');
  const tokens = await issueTokens(redis, {
    grantId: grant.id,
    userId: grant.userId,
    scopes: grant.scopes,
  });
  return { ok: true, tokens };
}

export interface TokenRefresh {
  readonly refreshToken: string;
  readonly clientId: string;
  /** Fewer scopes than the token has, when the client asks. */
  readonly scopes?: readonly OAuthScope[];
}

/**
 * Exchanges a refresh token for new tokens. Each refresh token works one time. One that comes
 * a second time ends its grant.
 */
export async function refreshTokens(redis: Redis, refresh: TokenRefresh): Promise<TokenResult> {
  const hash = hashSecret(refresh.refreshToken);
  const key = oauthRefreshKey(hash);
  const stored = parse(await redis.get(key)) as StoredToken | null;
  if (stored === null) {
    await endGrantOfReplay(redis, hash);
    return refused('invalid_grant');
  }
  const grant = await readGrant(redis, stored.grantId);
  if (grant === null || grant.clientId !== refresh.clientId) return refused('invalid_grant');
  // A refused scope does not use the token up, so the client can ask again.
  const scopes = refresh.scopes ?? stored.scopes;
  if (scopes.some((scope) => !stored.scopes.includes(scope))) return refused('invalid_scope');
  // Only one of two requests with the same token gets it here. The other one is a second use.
  const mine = await commands(redis).oauthConsume(key, oauthUsedKey(hash), REFRESH_TTL_SECONDS);
  if (mine === null) {
    await endGrantOfReplay(redis, hash);
    return refused('invalid_grant');
  }
  await run(
    redis
      .pipeline()
      .expire(oauthGrantKey(grant.id), REFRESH_TTL_SECONDS)
      .expire(userOauthGrantsKey(grant.userId), REFRESH_TTL_SECONDS)
  );
  const tokens = await issueTokens(redis, { grantId: grant.id, userId: grant.userId, scopes });
  return { ok: true, tokens };
}

/** The account and the scopes behind an access token for `resource`, or null. */
export async function readAccessToken(
  redis: Redis,
  accessToken: string,
  resource: string
): Promise<AccessRecord | null> {
  const stored = parse(
    await redis.get(oauthAccessKey(hashSecret(accessToken)))
  ) as StoredToken | null;
  if (stored === null) return null;
  const grant = await readGrant(redis, stored.grantId);
  if (grant === null || grant.resource !== resource) return null;
  return {
    grantId: grant.id,
    userId: grant.userId,
    clientId: grant.clientId,
    clientName: grant.clientName,
    scopes: stored.scopes,
  };
}
