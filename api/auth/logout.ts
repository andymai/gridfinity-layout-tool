import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireMethod } from '../_lib/method.js';
import { rateLimited, serviceUnavailable } from '../_lib/shared.js';
import { logger } from '../_lib/logger.js';
import { checkRateLimit, getClientIP, getRedis } from '../_lib/rateLimit.js';
import { clearSessionCookie, readSessionCookie } from '../_lib/cookies.js';
import { checkCsrfDefense, deleteSession, readSession } from '../_lib/session.js';
import type { SessionRecord } from '../_lib/session.js';

interface NamedSession {
  userId: string;
  signedInAt?: number;
}

function namedSession(body: unknown): NamedSession | null {
  if (typeof body !== 'object' || body === null) return null;
  const { userId, signedInAt } = body as { userId?: unknown; signedInAt?: unknown };
  if (typeof userId !== 'string') return null;
  return typeof signedInAt === 'number' ? { userId, signedInAt } : { userId };
}

function isSameSession(record: SessionRecord, named: NamedSession): boolean {
  return (
    record.userId === named.userId &&
    (named.signedInAt === undefined || record.createdAt === named.signedInAt)
  );
}

/**
 * POST /api/auth/logout
 *
 * Idempotent: works whether or not a session cookie is present, and whether
 * or not the underlying session exists in KV. Clears the cookie and returns
 * 204.
 *
 * A body `{ userId, signedInAt }` names the one session to end, for a sign-out
 * that the app repeats later: the cookie can belong to a newer sign-in by then,
 * which stays as it is. The cookie then stays too, and the app repeats the
 * request until it gets a 204.
 *
 * CSRF defenses come from `checkCsrfDefense` (Origin + X-Requested-With).
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!requireMethod(req, res, ['POST'])) return;
  if (!checkCsrfDefense(req, res)) return;

  const rate = await checkRateLimit(getClientIP(req), 'auth.read');
  if (!rate.allowed) {
    rateLimited(res, rate.retryAfterSeconds);
    return;
  }

  const token = readSessionCookie(req);
  const only = namedSession(req.body);
  if (token && only) {
    let current: SessionRecord | null;
    try {
      const redis = getRedis();
      if (!redis) throw new Error('Redis unavailable');
      current = await readSession(redis, token);
    } catch (error) {
      logger.error('Logout: failed to read session record', {
        error: error instanceof Error ? error.message : String(error),
      });
      serviceUnavailable(res);
      return;
    }
    if (current && !isSameSession(current, only)) {
      res.status(204).end();
      return;
    }
  }
  if (token) {
    const redis = getRedis();
    if (redis) {
      try {
        await deleteSession(redis, token);
      } catch (error) {
        logger.error('Logout: failed to delete session record', {
          error: error instanceof Error ? error.message : String(error),
        });
        if (only) {
          serviceUnavailable(res);
          return;
        }
        // Cookie still gets cleared below — user is signed out from their POV.
      }
    }
  }

  // A newer sign-in can replace the cookie while this answer is on its way. The
  // cookie of a session that no longer exists signs nobody in.
  if (!only) clearSessionCookie(res);
  res.status(204).end();
}
