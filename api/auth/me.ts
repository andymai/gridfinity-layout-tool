import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireMethod } from '../_lib/method.js';
import { logger } from '../_lib/logger.js';
import { rateLimited, serviceUnavailable, ErrorCode, sendError } from '../_lib/shared.js';
import { checkRateLimit, getClientIP, getRedis } from '../_lib/rateLimit.js';
import { checkCsrfDefense, readSession, renewSession } from '../_lib/session.js';
import { readSessionCookie } from '../_lib/cookies.js';
import { userProfileKey } from '../_lib/redisKeys.js';
import { kofiGiftWaits, sessionOnSale, sessionSupporter } from '../_lib/credits/supporterTime.js';
import type { SupporterTime } from '../_lib/credits/supporterTime.js';
import type { AuthProvider } from '../_lib/userId.js';

interface UserProfileRecord {
  userId: string;
  provider: AuthProvider;
  email: string;
  displayName?: string;
  handle?: string;
}

interface MeResponse {
  authenticated: boolean;
  user: {
    userId: string;
    provider: AuthProvider;
    email: string;
    displayName?: string;
    handle?: string;
    /** Lets the app tell this session from one that it already ended. */
    signedInAt: number;
    /** Null: no Supporter. Absent: the server still sells credits, or could not read the time. */
    supporter?: SupporterTime | null;
    /** This account can buy a pass now. Absent: the server still sells credits. */
    supporterOnSale?: boolean;
    /** A Ko-fi gift waits for an address of this account that only a new sign-in verifies. */
    signInAgain?: true;
  } | null;
}

const ANONYMOUS_RESPONSE: MeResponse = { authenticated: false, user: null };

/**
 * GET /api/auth/me
 *
 * Returns the current user's profile in a uniform 200 shape. Anonymous
 * callers get `{ authenticated: false, user: null }` rather than a 401: the
 * browser logs every 4xx as a console error, which would trip the
 * post-promote smoke check on every anonymous page load.
 *
 * Non-200 statuses are reserved for actual failures: 405 wrong method,
 * 403 CSRF/origin reject, 429 rate-limited, 503 Redis unavailable, 500
 * unexpected.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!requireMethod(req, res, ['GET'])) return;
  if (!checkCsrfDefense(req, res)) return;

  const rate = await checkRateLimit(getClientIP(req), 'auth.read');
  if (!rate.allowed) {
    rateLimited(res, rate.retryAfterSeconds);
    return;
  }

  const token = readSessionCookie(req);
  if (!token) {
    res.status(200).json(ANONYMOUS_RESPONSE);
    return;
  }

  const redis = getRedis();
  if (!redis) {
    if (process.env.VERCEL_ENV === 'production') {
      logger.error('Session check failed: Redis unavailable');
      serviceUnavailable(res);
      return;
    }
    res.status(200).json(ANONYMOUS_RESPONSE);
    return;
  }

  const session = await readSession(redis, token);
  if (!session) {
    res.status(200).json(ANONYMOUS_RESPONSE);
    return;
  }

  try {
    const raw = await redis.get(userProfileKey(session.userId));
    if (!raw) {
      res.status(200).json(ANONYMOUS_RESPONSE);
      return;
    }
    const profile = JSON.parse(raw) as UserProfileRecord;
    if (!(await renewSession(redis, token, session))) {
      res.status(200).json(ANONYMOUS_RESPONSE);
      return;
    }
    // The time is an extra of the answer: no failure of it may sign the person out.
    let supporter: SupporterTime | null | undefined;
    try {
      supporter = await sessionSupporter(redis, session.userId);
    } catch {
      supporter = undefined;
    }
    // The account menu shows the way to a pass from this, with Ask AI turned off too.
    let supporterOnSale: boolean | undefined;
    try {
      supporterOnSale = await sessionOnSale(session.userId);
    } catch {
      supporterOnSale = false;
    }
    // After the time: that read lands what the account can have now.
    const signInAgain = await kofiGiftWaits(redis, raw);
    const body: MeResponse = {
      authenticated: true,
      user: {
        userId: session.userId,
        provider: session.provider,
        email: profile.email,
        displayName: profile.displayName,
        handle: profile.handle,
        signedInAt: session.createdAt,
        ...(supporter === undefined ? {} : { supporter }),
        ...(supporterOnSale === undefined ? {} : { supporterOnSale }),
        ...(signInAgain ? { signInAgain: true as const } : {}),
      },
    };
    res.status(200).json(body);
  } catch (error) {
    logger.error('Failed to read user profile', {
      error: error instanceof Error ? error.message : String(error),
    });
    sendError(res, 500, ErrorCode.SERVER_ERROR, 'Profile read failed');
  }
}
