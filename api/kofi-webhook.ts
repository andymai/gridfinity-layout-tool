import { timingSafeEqual } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { checkRateLimit, getClientIP, getRedis } from './_lib/rateLimit.js';
import { logger } from './_lib/logger.js';
import { captureServerEvent } from './_lib/serverEvents.js';
import {
  rateLimited,
  serviceUnavailable,
  ErrorCode,
  methodNotAllowed,
  sendError,
} from './_lib/shared.js';
import { supportersMessageKey } from './_lib/redisKeys.js';
import { economy } from './_lib/credits/economy.js';
import { rewardKofiPayment, skippedForCurrency } from './_lib/credits/kofiRewards.js';
import {
  deriveDonorId,
  filterMessage,
  messageDedupeId,
  normalizeCurrency,
  normalizeDisplayName,
  normalizeJoinedAt,
  parseAmountMinorUnits,
  parseKofiPayload,
  recordPayment,
  type KofiPayload,
  type KofiPayment,
} from './_lib/supporters.js';

/** Cheap liveness probe used to tell a rate-limit rejection from a Redis outage. */
async function isRedisReachable(redis: Redis): Promise<boolean> {
  try {
    await redis.ping();
    return true;
  } catch {
    return false;
  }
}

/** The id of the giver, when the payment has an address. The token proves the sender, not the types: an address that is no text counts as none. */
function giverOf(payload: KofiPayload): string | null {
  const { email }: { readonly email?: unknown } = payload;
  return typeof email === 'string' && email ? deriveDonorId(email) : null;
}

function donorOf(payload: KofiPayload, messageId: string): KofiPayment['donor'] {
  const displayName = normalizeDisplayName(payload.from_name, payload.is_public);
  // A message rides only with a public name: an opted-out supporter surfaces
  // neither, so we don't even filter their words.
  const message = displayName ? filterMessage(payload.message) : null;
  // No email (or no salt to hash it with) means we cannot recognise this
  // person again. An id of the payment's own still gives them a bin instead of
  // a collision with someone else.
  const donorId = giverOf(payload);
  return {
    field: donorId ?? `anon-${messageId}`,
    record: {
      name: displayName,
      joinedAt: normalizeJoinedAt(payload.timestamp),
      message: message ?? undefined,
    },
  };
}

/** `timingSafeEqual` throws on unequal lengths, so a mismatch returns first and shows only the length. */
function tokensMatch(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Ko-fi webhook receiver — the only way a new supporter reaches /supporters.
 *
 * Ko-fi POSTs form-encoded with a single `data` JSON field on every payment.
 * There is no read API to poll and no replay endpoint. Ko-fi sends a delivery
 * again only when it got no 200, and nothing can ask for an old one.
 *
 * Order matters, and it is deliberately the reverse of every other endpoint
 * here. Elsewhere `checkRateLimit` runs first because there is no cheaper gate
 * available. This endpoint has one: comparing the verification token reads an
 * env var and touches no I/O, whereas `checkRateLimit` costs a Redis round
 * trip. Verifying first makes a flood of forged requests free to reject;
 * rate-limiting first would charge us a Redis op for each one, making the
 * cheapest attack more expensive to absorb, not less.
 *
 * Rate limiting therefore sits behind the token as a blast-radius cap on a
 * *leaked* token, which is the only way past the first gate. Note the token
 * lives inside the JSON body, so Ko-fi's format forces a parse before any
 * verification — that parse is the one thing an unauthenticated caller can
 * make us do, and Vercel's body cap bounds it.
 *
 * Stored per supporter: a pseudonymous donor id (see `deriveDonorId`), a display
 * name, a join timestamp, and — only for a public name — the message they left.
 * The amount is folded into a collect-only per-currency total, and each
 * payment with an address adds one to a count under its donor id
 * (`supporters:payments`). Never stored: the raw email.
 *
 * Without `AI_ECONOMY=v2` the amount is never tied to a person. With it, a
 * payment also gives a reward (`credits/kofiRewards.ts`): days, or a share of
 * the amount as allowance, so what is kept tells about how much was paid. It
 * is kept under the same pseudonymous donor id until an account takes it, for
 * up to `KOFI.waitDays`, and then in the account.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return methodNotAllowed(res, 'POST');

  // Ko-fi posts form-encoded. Accept JSON too rather than pinning to the exact
  // header they happen to send today: a wrong guess here 415s every delivery,
  // and with no replay that loses the supporters outright. The body shape (and
  // the token inside it) is the real check — this only turns away callers that
  // were never going to parse.
  const contentType = req.headers['content-type'] ?? '';
  if (!/application\/(x-www-form-urlencoded|json)/i.test(contentType)) {
    logger.warn('Ko-fi webhook rejected: unexpected content-type', { contentType });
    return sendError(res, 415, ErrorCode.VALIDATION_ERROR, 'Unsupported content type.');
  }

  const expectedToken = process.env.KOFI_VERIFICATION_TOKEN;
  if (!expectedToken) {
    // Fail closed: without the token we cannot tell Ko-fi from anyone else, and
    // this endpoint writes to a public page.
    logger.error('Ko-fi webhook rejected: KOFI_VERIFICATION_TOKEN is not configured');
    return sendError(res, 503, ErrorCode.CONFIGURATION_ERROR, 'Supporter sync is not configured.');
  }

  const payload = parseKofiPayload(req.body);
  if (!payload) {
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Malformed Ko-fi payload.');
  }

  if (!tokensMatch(payload.verification_token, expectedToken)) {
    logger.warn('Ko-fi webhook rejected: verification token mismatch');
    return sendError(res, 401, ErrorCode.UNAUTHORIZED, 'Invalid token.');
  }

  try {
    // `getRedis()` only returns null when REDIS_URL is *unset* — it constructs
    // a client fine when the server is simply unreachable, so this guard alone
    // does not cover an outage. See the rate-limit branch below.
    const redis = getRedis();
    if (!redis) {
      logger.error('Ko-fi webhook failed: REDIS_URL not configured');
      return serviceUnavailable(res, 'Supporter store unavailable.');
    }

    const rateLimit = await checkRateLimit(getClientIP(req), 'kofi.webhook');
    if (!rateLimit.allowed) {
      // `checkRateLimit` fails closed: it swallows Redis errors and returns
      // `allowed: false`, which is indistinguishable from a genuine rejection.
      // Those need different answers here — a real limit is 429, but an outage
      // must be a 503 so Ko-fi's retry brings the supporter back. This feed has
      // no replay, so guessing wrong loses them permanently. One ping, only on
      // the rejection path, tells the two apart.
      if (!(await isRedisReachable(redis))) {
        logger.error('Ko-fi webhook failed: Redis unreachable');
        return serviceUnavailable(res, 'Supporter store unavailable.');
      }
      return rateLimited(res, rateLimit.retryAfterSeconds, 'Too many webhook deliveries.');
    }

    const messageId = messageDedupeId(payload.message_id);
    // Subscription renewals are the same person as the first payment. Skipping
    // them keeps one bin per supporter even if the email is missing (above).
    const renewal =
      payload.is_subscription_payment === true && payload.is_first_subscription_payment === false;
    const amountMinor = parseAmountMinorUnits(payload.amount);
    const currency = normalizeCurrency(payload.currency);
    const recorded = await recordPayment(redis, supportersMessageKey(messageId), {
      donor: renewal ? null : donorOf(payload, messageId),
      paid: amountMinor !== null && currency ? { currency, amountMinor } : null,
      counted: giverOf(payload),
    });
    if (recorded) {
      captureServerEvent('kofi_payment_received', 'kofi-webhook', {
        amount_minor: amountMinor,
        currency,
        is_subscription_payment: payload.is_subscription_payment === true,
        is_first_subscription_payment:
          typeof payload.is_first_subscription_payment === 'boolean'
            ? payload.is_first_subscription_payment
            : null,
      });
    }
    const skipped = recorded && economy() === 'v2' ? skippedForCurrency(payload) : null;
    if (skipped !== null) captureServerEvent('kofi_reward_skipped', 'kofi-webhook', { ...skipped });
    // Also for a delivery that the wall knows: Ko-fi sends a payment again when
    // the reward failed, and the reward counts each transaction once.
    if (economy() === 'v2') await rewardKofiPayment(redis, payload);
    if (!recorded) return res.status(200).json({ ok: true, deduped: true });

    if (renewal) return res.status(200).json({ ok: true, renewal: true });
    return res.status(200).json({ ok: true });
  } catch (error) {
    logger.error('Ko-fi webhook error', {
      error: error instanceof Error ? error.message : String(error),
    });
    return sendError(res, 500, ErrorCode.SERVER_ERROR, 'Failed to record supporter.');
  }
}
