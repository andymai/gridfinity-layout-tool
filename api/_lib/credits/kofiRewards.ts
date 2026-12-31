import { createHash } from 'node:crypto';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { logger } from '../logger.js';
import {
  creditPaymentKey,
  kofiRewardsKey,
  supportersLinkKey,
  userCreditsKey,
  userProfileKey,
} from '../redisKeys.js';
import { captureServerEvent } from '../serverEvents.js';
import { MAX_DONOR_CANDIDATES, deriveDonorCandidates } from '../supporterLink.js';
import { normalizeCurrency } from '../supporters.js';
import type { KofiPayload } from '../supporters.js';
import { KOFI } from './economy.js';
import { grantGift, grantPass } from './ledger.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const WAIT_MS = KOFI.waitDays * DAY_MS;

const rewardSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('days'), days: z.number().int().positive() }),
  z.object({
    kind: z.literal('gift'),
    microUsd: z.number().int().nonnegative(),
    /** The payment of a member, which comes again. */
    monthly: z.boolean(),
  }),
]);
export type KofiReward = z.infer<typeof rewardSchema>;

const waitingSchema = z.object({ at: z.number(), reward: rewardSchema });

/** A payload passed the token, and no more: Ko-fi's types are a promise, not a check. */
type Unchecked<T> = { readonly [K in keyof T]?: unknown };

// Strict, because `parseFloat` reads `21abc` and `1e9` as amounts.
const AMOUNT = /^\d{1,6}(?:\.\d{1,2})?$/;

function usdCents(amount: unknown, currency: unknown): number | null {
  if (typeof amount !== 'string' || typeof currency !== 'string') return null;
  if (normalizeCurrency(currency) !== 'USD') return null;
  const text = amount.trim();
  if (!AMOUNT.test(text)) return null;
  const [whole, part = ''] = text.split('.');
  return Number(whole) * 100 + Number(part.padEnd(2, '0'));
}

/**
 * What a payment gives an account. Null: only the name on the wall, as for
 * another currency, because nothing here converts one.
 */
export function kofiReward(
  payment: Unchecked<Pick<KofiPayload, 'type' | 'amount' | 'currency' | 'is_subscription_payment'>>
): KofiReward | null {
  const { type } = payment;
  // A shop order or a commission pays for something else.
  if (type !== undefined && type !== null && type !== 'Donation' && type !== 'Subscription') {
    return null;
  }
  const cents = usdCents(payment.amount, payment.currency);
  if (cents === null || cents === 0) return null;
  const monthly = type === 'Subscription' || payment.is_subscription_payment === true;
  const tier = monthly ? undefined : KOFI.days.find(([atLeast]) => cents >= atLeast);
  if (tier !== undefined) return { kind: 'days', days: tier[1] };
  const afterFee = cents * KOFI.microUsdOfACentAfterFee - KOFI.feeMicroUsd;
  const microUsd = Math.min(KOFI.maxGiftMicroUsd, Math.floor(Math.max(0, afterFee) / 2));
  return { kind: 'gift', microUsd, monthly };
}

/**
 * The payment in the ledger. Ko-fi can send one transaction in more than one
 * message, so the transaction names it. A hash, because the text is the sender's.
 */
export function kofiPaymentId(
  payment: Pick<KofiPayload, 'message_id'> & Unchecked<Pick<KofiPayload, 'kofi_transaction_id'>>
): string {
  const transaction = payment.kofi_transaction_id;
  const source =
    typeof transaction === 'string' && transaction !== ''
      ? `transaction:${transaction}`
      : `message:${payment.message_id}`;
  return `kofi-${createHash('sha256').update(source).digest('hex').slice(0, 32)}`;
}

// A payment that the ledger knows has landed, and must not wait again.
const HOLD_LUA = `
if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
if redis.call('HSETNX', KEYS[1], ARGV[1], ARGV[2]) == 0 then return 0 end
redis.call('EXPIRE', KEYS[1], ARGV[3])
return 1
`;

function waitingOf(raw: string): z.infer<typeof waitingSchema> | null {
  try {
    return waitingSchema.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    // A value that is no JSON is no reward.
    return null;
  }
}

// The account went away between the look at its profile and the ledger, which
// then keeps the payment as given to no one. The reward still waits, so the
// record must go, or the next account with the address would get nothing.
const REOPEN_LUA = `
if redis.call('HGET', KEYS[1], 'user') == '' then return redis.call('DEL', KEYS[1]) end
return 0
`;

/**
 * Gives the account what waits for these donors, and counts what it added.
 * The ledger takes each payment once, so requests at one time add it once.
 */
async function land(
  redis: Redis,
  userId: string,
  donorIds: readonly string[],
  now: number
): Promise<number> {
  const waits = await Promise.all(donorIds.map((id) => redis.hgetall(kofiRewardsKey(id))));
  if (waits.every((entries) => Object.keys(entries).length === 0)) return 0;
  if ((await redis.exists(userProfileKey(userId))) === 0) return 0;
  let landed = 0;
  for (const [index, entries] of waits.entries()) {
    for (const [id, raw] of Object.entries(entries)) {
      const waiting = waitingOf(raw);
      // The key lives on with each new payment, so an old reward ends here.
      if (waiting !== null && now - waiting.at <= WAIT_MS) {
        const { reward } = waiting;
        const grant =
          reward.kind === 'days'
            ? await grantPass(redis, { id, userId, days: reward.days }, now)
            : await grantGift(redis, { id, userId, ...reward }, now);
        if (grant === 'no-account') {
          await redis.eval(REOPEN_LUA, 1, creditPaymentKey(id));
          return 0;
        }
        if (grant === 'added') landed += 1;
      }
      await redis.hdel(kofiRewardsKey(donorIds[index]), id);
    }
  }
  if (landed > 0) await redis.hset(userCreditsKey(userId), 'kofiAt', now);
  return landed;
}

function donorCandidatesOf(profile: string | null): string[] {
  if (profile === null) return [];
  try {
    const { donorCandidates } = z
      .object({ donorCandidates: z.array(z.string().regex(/^[0-9a-f]{32}$/)) })
      .parse(JSON.parse(profile));
    return donorCandidates.slice(0, MAX_DONOR_CANDIDATES);
  } catch {
    // A profile with no candidates matches no giver.
    return [];
  }
}

/**
 * Gives an account the rewards that wait for its verified addresses, and
 * counts them. The match is on the salted hashes that the sign-in stored: an
 * address that the account only names proves nothing.
 */
export async function claimKofiRewards(
  redis: Redis,
  userId: string,
  now = Date.now()
): Promise<number> {
  const donorIds = donorCandidatesOf(await redis.get(userProfileKey(userId)));
  return donorIds.length === 0 ? 0 : land(redis, userId, donorIds, now);
}

/**
 * Turns a verified Ko-fi payment into its reward, once for each transaction.
 * The reward waits under the salted hash of the giver's address, and lands at
 * once when the wall already knows the account of that giver.
 */
export async function rewardKofiPayment(
  redis: Redis,
  payload: KofiPayload,
  now = Date.now()
): Promise<void> {
  const reward = kofiReward(payload);
  if (reward === null) return;
  const { email }: Unchecked<Pick<KofiPayload, 'email'>> = payload;
  const donorId = typeof email === 'string' ? deriveDonorCandidates([email]).at(0) : undefined;
  if (donorId === undefined) {
    logger.warn('A Ko-fi reward has no address to wait for', { kind: reward.kind });
    return;
  }
  const id = kofiPaymentId(payload);
  const waiting = JSON.stringify({ at: now, reward });
  const keys = [kofiRewardsKey(donorId), creditPaymentKey(id)];
  const held = await redis.eval(HOLD_LUA, 2, ...keys, id, waiting, KOFI.waitDays * 24 * 60 * 60);
  const owner = await redis.get(supportersLinkKey(donorId));
  const landed = owner === null ? 0 : await land(redis, owner, [donorId], now);
  if (held !== 1) return;
  captureServerEvent('kofi_reward', 'kofi-webhook', {
    kind: reward.kind,
    days: reward.kind === 'days' ? reward.days : null,
    monthly: reward.kind === 'gift' && reward.monthly,
    landed: landed > 0,
  });
}
