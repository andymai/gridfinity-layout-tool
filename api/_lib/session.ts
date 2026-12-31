import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Redis } from 'ioredis';
import { getRedis } from './rateLimit.js';
import { ErrorCode, sendError, serviceUnavailable } from './shared.js';
import { logger } from './logger.js';
import { sessionKey, userSessionsKey } from './redisKeys.js';
import { execPipeline } from './redisPipeline.js';
import { readSessionCookie, SESSION_MAX_AGE_SECONDS } from './cookies.js';
import type { AuthProvider } from './userId.js';

export interface SessionRecord {
  userId: string;
  provider: AuthProvider;
  createdAt: number;
  expiresAt: number;
}

/** A session ends this long after the last visit. */
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const RENEWAL_STEP_MS = 24 * 60 * 60 * 1000;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Generate a 32-byte (64 hex char) opaque session token.
 *
 * Tokens are random and looked up by exact match in KV — no signing needed
 * because there's no payload to forge: a wrong/tampered token simply maps
 * to no record (lookup returns null → 401).
 */
export function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Persist a session in Redis atomically. The session payload (with TTL) and
 * its membership in the per-user cleanup set must land together — pipelined
 * so a transient failure can't leave a valid session orphaned from the
 * cascade-delete path used at account deletion time.
 *
 * Also opportunistically prunes the per-user session set: members whose
 * underlying `session:{token}` key has expired (Redis TTL fired) are
 * SREM'd. Without this, the set would grow indefinitely as users sign in
 * across devices over months. We do this on the write path because the
 * cost is bounded by the set size — most users have <10 sessions ever.
 */
export async function createSession(
  redis: Redis,
  token: string,
  record: SessionRecord
): Promise<void> {
  await pruneExpiredUserSessions(redis, record.userId);

  const pipeline = redis.pipeline();
  pipeline.set(sessionKey(token), JSON.stringify(record), 'EX', SESSION_TTL_SECONDS);
  pipeline.sadd(userSessionsKey(record.userId), token);
  // The throw lets the OAuth callback handler surface a 503 instead of
  // returning a session cookie that points to nothing.
  await execPipeline(pipeline, 'Session pipeline failed');
}

/**
 * Remove tokens from the user's session set whose underlying session record
 * has already expired via TTL. Best-effort: failures here don't block the
 * sign-in itself, since the worst case is a slightly larger set on next try.
 */
async function pruneExpiredUserSessions(redis: Redis, userId: string): Promise<void> {
  try {
    const tokens = await redis.smembers(userSessionsKey(userId));
    if (tokens.length === 0) return;
    const pipeline = redis.pipeline();
    for (const t of tokens) pipeline.exists(sessionKey(t));
    const results = (await pipeline.exec()) ?? [];
    const stale: string[] = [];
    for (let i = 0; i < tokens.length && i < results.length; i++) {
      const [err, exists] = results[i];
      if (err) continue;
      if (exists === 0) stale.push(tokens[i]);
    }
    if (stale.length > 0) {
      await redis.srem(userSessionsKey(userId), ...stale);
    }
  } catch {
    // Best-effort; don't fail sign-in if the prune pass errors.
  }
}

/**
 * Look up a session by token. Returns null if missing, expired, or malformed.
 */
export async function readSession(redis: Redis, token: string): Promise<SessionRecord | null> {
  const raw = await redis.get(sessionKey(token));
  if (!raw) return null;
  const parsed = parseSessionRecord(raw);
  if (!parsed) return null;
  if (parsed.expiresAt < Date.now()) return null;
  return parsed;
}

/**
 * Moves the end of a session that is in use, with one write a day at most. False
 * when the session ended meanwhile. A failed write signs nobody out.
 *
 * No answer sends the cookie again: one that a new sign-in overtook would put the
 * old token back and sign the person out.
 */
export async function renewSession(
  redis: Redis,
  token: string,
  record: SessionRecord
): Promise<boolean> {
  const now = Date.now();
  const expiresAt = Math.min(
    now + SESSION_TTL_SECONDS * 1000,
    record.createdAt + SESSION_MAX_AGE_SECONDS * 1000
  );
  if (expiresAt - record.expiresAt < RENEWAL_STEP_MS) return true;
  const renewed: SessionRecord = { ...record, expiresAt };
  // XX, or a renewal would bring back a session that a sign-out or an account
  // deletion just ended.
  try {
    const written = await redis.set(
      sessionKey(token),
      JSON.stringify(renewed),
      'EX',
      Math.ceil((expiresAt - now) / 1000),
      'XX'
    );
    return written !== null;
  } catch (error) {
    logger.warn('Session renewal failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

interface NamedSession {
  userId: string;
  signedInAt?: number;
}

/** The session that a body `{ userId, signedInAt }` names. Null for a client that names none. */
export function namedSession(body: unknown): NamedSession | null {
  if (typeof body !== 'object' || body === null) return null;
  const { userId, signedInAt } = body as { userId?: unknown; signedInAt?: unknown };
  if (typeof userId !== 'string') return null;
  return typeof signedInAt === 'number' ? { userId, signedInAt } : { userId };
}

export function isSameSession(record: SessionRecord, named: NamedSession): boolean {
  return (
    record.userId === named.userId &&
    (named.signedInAt === undefined || record.createdAt === named.signedInAt)
  );
}

const optionalSessions = new WeakMap<VercelRequest, Promise<SessionRecord | null>>();

/**
 * The session behind the request's cookie, or null when there is none or Redis is unavailable.
 *
 * One request asks Redis once, so a later call does not see a session that the
 * same request ended, renewed or replaced. A handler that writes a session
 * (sign-in, sign-out, account deletion) must not call this after the write.
 */
export function readOptionalSession(req: VercelRequest): Promise<SessionRecord | null> {
  const known = optionalSessions.get(req);
  if (known) return known;
  const read = sessionOf(req).catch(() => {
    // A failed read is no answer, so the next call asks again.
    optionalSessions.delete(req);
    return null;
  });
  optionalSessions.set(req, read);
  return read;
}

async function sessionOf(req: VercelRequest): Promise<SessionRecord | null> {
  const token = readSessionCookie(req);
  const redis = token ? getRedis() : null;
  return redis && token ? readSession(redis, token) : null;
}

/**
 * Ends a session, and rejects when it may still be alive. Its entry in the
 * per-user set may stay: the next sign-in prunes it.
 */
export async function deleteSession(redis: Redis, token: string): Promise<void> {
  const raw = await redis.get(sessionKey(token));
  await redis.del(sessionKey(token));
  if (!raw) return;
  const parsed = parseSessionRecord(raw);
  if (parsed) {
    await redis.srem(userSessionsKey(parsed.userId), token).catch(() => undefined);
  }
}

function parseSessionRecord(raw: string): SessionRecord | null {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== 'object' || value === null) return null;
    const record = value as Partial<SessionRecord>;
    if (typeof record.userId !== 'string') return null;
    if (typeof record.expiresAt !== 'number') return null;
    if (typeof record.createdAt !== 'number') return null;
    if (record.provider !== 'google' && record.provider !== 'github') return null;
    return record as SessionRecord;
  } catch {
    return null;
  }
}

/**
 * CSRF defense check, independent of session validity.
 *
 * Layered:
 *   1. SameSite=Lax cookie blocks cross-site form-POSTs by default.
 *   2. Origin / Sec-Fetch-Site header check rejects cross-site fetches.
 *   3. For non-safe methods, required `X-Requested-With: gflt` header — set
 *      only by our client `apiFetch`. Cross-origin attackers can't set
 *      custom headers without a CORS preflight, which we never grant.
 *
 * Used by `requireSession` and also by endpoints that don't require an
 * existing session (e.g. logout, which is idempotent).
 *
 * On failure, sends a 403 JSON error response and returns false.
 */
export function checkCsrfDefense(req: VercelRequest, res: VercelResponse): boolean {
  if (!isOriginAllowed(req)) {
    sendError(res, 403, ErrorCode.UNAUTHORIZED, 'Forbidden origin');
    return false;
  }
  if (req.method && !SAFE_METHODS.has(req.method)) {
    const xrw = headerValue(req, 'x-requested-with');
    if (xrw !== 'gflt') {
      sendError(res, 403, ErrorCode.UNAUTHORIZED, 'Missing CSRF header');
      return false;
    }
  }
  return true;
}

/**
 * Validate the session cookie and CSRF defenses. On failure, sends a JSON
 * error response and returns null. Caller should `if (!session) return;`.
 */
export async function requireSession(
  req: VercelRequest,
  res: VercelResponse
): Promise<SessionRecord | null> {
  if (!checkCsrfDefense(req, res)) return null;

  const token = readSessionCookie(req);
  if (!token) {
    sendError(res, 401, ErrorCode.UNAUTHORIZED, 'Not signed in');
    return null;
  }

  const redis = getRedis();
  if (!redis) {
    if (process.env.VERCEL_ENV === 'production') {
      logger.error('Session check failed: Redis unavailable');
      serviceUnavailable(res);
      return null;
    }
    sendError(res, 401, ErrorCode.UNAUTHORIZED, 'Not signed in');
    return null;
  }

  const session = await readSession(redis, token);
  // The background sync comes through here, and a tab that stays in view for
  // weeks asks for nothing else.
  if (!session || !(await renewSession(redis, token, session))) {
    sendError(res, 401, ErrorCode.UNAUTHORIZED, 'Session expired');
    return null;
  }
  return session;
}

/**
 * Allow same-origin requests only. The deployment serves both the SPA and
 * the API from one host, so any cross-origin request to an API path is
 * either an unauthenticated test or an attack.
 *
 * `Sec-Fetch-Site: same-origin|same-site|none` is the modern signal; we
 * fall back to the `Origin` header for older browsers.
 */
function isOriginAllowed(req: VercelRequest): boolean {
  const fetchSite = headerValue(req, 'sec-fetch-site');
  if (fetchSite) {
    return fetchSite === 'same-origin' || fetchSite === 'same-site' || fetchSite === 'none';
  }
  const origin = headerValue(req, 'origin');
  if (!origin) {
    // No Origin and no Sec-Fetch-Site: legacy GET / curl. Only safe methods
    // ever reach here because mutating ones fail the X-Requested-With check.
    return true;
  }
  const host = headerValue(req, 'host');
  if (!host) return false;
  try {
    const originUrl = new URL(origin);
    return originUrl.host === host;
  } catch {
    return false;
  }
}

function headerValue(req: VercelRequest, name: string): string | undefined {
  const v = req.headers[name];
  if (Array.isArray(v)) return v[0];
  return v;
}
