import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Redis } from 'ioredis';
import {
  oauthAccessKey,
  oauthCodeKey,
  oauthGrantKey,
  oauthRefreshKey,
  oauthUsedKey,
  userOauthGrantsKey,
} from '../redisKeys.js';

export const OAUTH_SCOPES = ['library:read', 'library:write'] as const;
export type OAuthScope = (typeof OAUTH_SCOPES)[number];

export const CODE_TTL_SECONDS = 60;
export const ACCESS_TTL_SECONDS = 60 * 60;
export const REFRESH_TTL_SECONDS = 90 * 24 * 60 * 60;
// A second use can come after the first token expired, so the mark outlives the code.
const USED_CODE_TTL_SECONDS = 10 * 60;
export const GRANTS_PER_ACCOUNT_MAX = 20;

/** The Redis commands that the store uses. */
export type OAuthRedis = Pick<
  Redis,
  'get' | 'set' | 'getdel' | 'del' | 'sadd' | 'srem' | 'smembers' | 'expire'
>;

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
export type TokenResult =
  | { readonly ok: true; readonly tokens: TokenSet }
  | { readonly ok: false; readonly error: OAuthErrorCode };

export interface AccessRecord {
  readonly grantId: string;
  readonly userId: string;
  readonly clientId: string;
  readonly scopes: readonly OAuthScope[];
}

interface StoredCode extends AuthorizationRequest {
  readonly grantId: string;
}
interface StoredToken {
  readonly grantId: string;
  readonly scopes: readonly OAuthScope[];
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
  redis: OAuthRedis,
  request: AuthorizationRequest
): Promise<string> {
  const code = secret('');
  const stored: StoredCode = { ...request, grantId: randomBytes(16).toString('hex') };
  await redis.set(oauthCodeKey(hashSecret(code)), JSON.stringify(stored), 'EX', CODE_TTL_SECONDS);
  return code;
}

async function issueTokens(
  redis: OAuthRedis,
  grantId: string,
  scopes: readonly OAuthScope[]
): Promise<TokenSet> {
  const accessToken = secret('gflt_at_');
  const refreshToken = secret('gflt_rt_');
  const stored: StoredToken = { grantId, scopes };
  await redis.set(
    oauthAccessKey(hashSecret(accessToken)),
    JSON.stringify(stored),
    'EX',
    ACCESS_TTL_SECONDS
  );
  await redis.set(
    oauthRefreshKey(hashSecret(refreshToken)),
    JSON.stringify(stored),
    'EX',
    REFRESH_TTL_SECONDS
  );
  return { accessToken, refreshToken, expiresIn: ACCESS_TTL_SECONDS, scopes };
}

async function readGrant(redis: OAuthRedis, grantId: string): Promise<OAuthGrant | null> {
  return parse(await redis.get(oauthGrantKey(grantId))) as OAuthGrant | null;
}

/** The account's grants, oldest first. It drops the ids of grants that expired. */
export async function listGrants(redis: OAuthRedis, userId: string): Promise<OAuthGrant[]> {
  const grants: OAuthGrant[] = [];
  for (const id of await redis.smembers(userOauthGrantsKey(userId))) {
    const grant = await readGrant(redis, id);
    if (grant === null) await redis.srem(userOauthGrantsKey(userId), id);
    else grants.push(grant);
  }
  return grants.sort((a, b) => a.createdAt - b.createdAt);
}

/** Ends a grant. Each of its tokens stops at once, because a token is good only while its grant is. */
export async function revokeGrant(
  redis: OAuthRedis,
  userId: string,
  grantId: string
): Promise<boolean> {
  const grant = await readGrant(redis, grantId);
  if (grant?.userId !== userId) return false;
  await redis.del(oauthGrantKey(grantId));
  await redis.srem(userOauthGrantsKey(userId), grantId);
  return true;
}

export async function revokeAllGrants(redis: OAuthRedis, userId: string): Promise<void> {
  for (const id of await redis.smembers(userOauthGrantsKey(userId))) {
    await redis.del(oauthGrantKey(id));
  }
  await redis.del(userOauthGrantsKey(userId));
}

async function revokeUsed(redis: OAuthRedis, hash: string): Promise<void> {
  const grantId = await redis.get(oauthUsedKey(hash));
  if (grantId === null) return;
  const grant = await readGrant(redis, grantId);
  if (grant !== null) await revokeGrant(redis, grant.userId, grantId);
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
 * the grant that its first use made, because one of the two parties stole it.
 */
export async function exchangeCode(
  redis: OAuthRedis,
  exchange: CodeExchange
): Promise<TokenResult> {
  const hash = hashSecret(exchange.code);
  const stored = parse(await redis.getdel(oauthCodeKey(hash))) as StoredCode | null;
  if (stored === null) {
    await revokeUsed(redis, hash);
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
  const current = await listGrants(redis, stored.userId);
  for (const old of current.slice(0, Math.max(0, current.length + 1 - GRANTS_PER_ACCOUNT_MAX))) {
    await revokeGrant(redis, stored.userId, old.id);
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
  await redis.set(oauthGrantKey(grant.id), JSON.stringify(grant), 'EX', REFRESH_TTL_SECONDS);
  await redis.sadd(userOauthGrantsKey(grant.userId), grant.id);
  await redis.set(oauthUsedKey(hash), grant.id, 'EX', USED_CODE_TTL_SECONDS);
  return { ok: true, tokens: await issueTokens(redis, grant.id, grant.scopes) };
}

export interface TokenRefresh {
  readonly refreshToken: string;
  readonly clientId: string;
  /** Fewer scopes than the grant has, when the client asks. */
  readonly scopes?: readonly OAuthScope[];
}

/**
 * Exchanges a refresh token for new tokens. Each refresh token works one time. One that comes
 * a second time ends its grant.
 */
export async function refreshTokens(
  redis: OAuthRedis,
  refresh: TokenRefresh
): Promise<TokenResult> {
  const hash = hashSecret(refresh.refreshToken);
  const stored = parse(await redis.get(oauthRefreshKey(hash))) as StoredToken | null;
  if (stored === null) {
    await revokeUsed(redis, hash);
    return refused('invalid_grant');
  }
  const grant = await readGrant(redis, stored.grantId);
  if (grant === null || grant.clientId !== refresh.clientId) return refused('invalid_grant');
  // A refused scope does not use the token up, so the client can ask again.
  const scopes = refresh.scopes ?? stored.scopes;
  if (scopes.some((scope) => !stored.scopes.includes(scope))) return refused('invalid_scope');
  // Only one of two requests with the same token gets it here. The other one is a second use.
  if ((await redis.getdel(oauthRefreshKey(hash))) === null) {
    await revokeGrant(redis, grant.userId, grant.id);
    return refused('invalid_grant');
  }
  await redis.set(oauthUsedKey(hash), grant.id, 'EX', REFRESH_TTL_SECONDS);
  await redis.expire(oauthGrantKey(grant.id), REFRESH_TTL_SECONDS);
  return { ok: true, tokens: await issueTokens(redis, grant.id, scopes) };
}

/** The account and the scopes behind an access token for `resource`, or null. */
export async function readAccessToken(
  redis: OAuthRedis,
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
    scopes: stored.scopes,
  };
}
