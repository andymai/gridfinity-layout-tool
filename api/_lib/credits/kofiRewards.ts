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
import { kofiDonorId, storedDonorCandidates } from '../supporterLink.js';
import { normalizeCurrency } from '../supporters.js';
import type { KofiPayload } from '../supporters.js';
import { DAY_MS, KOFI } from './economy.js';
import { kofiPayerOf, kofiPayersOf, linkedKofiDonors } from './kofiPayer.js';
import { KOFI_PAYMENT, grantGift, grantDays } from './ledger.js';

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

type Payment = Unchecked<
  Pick<KofiPayload, 'type' | 'amount' | 'currency' | 'is_subscription_payment'>
>;

// A shop order or a commission pays for something else.
const isGift = ({ type }: Payment): boolean =>
  type === undefined || type === null || type === 'Donation' || type === 'Subscription';

const isMonthly = (payment: Payment): boolean =>
  payment.type === 'Subscription' || payment.is_subscription_payment === true;

/**
 * What a payment gives an account. Null: only the name on the wall, as for
 * another currency, because nothing here converts one.
 */
export function kofiReward(payment: Payment): KofiReward | null {
  if (!isGift(payment)) return null;
  const cents = usdCents(payment.amount, payment.currency);
  if (cents === null || cents === 0) return null;
  const monthly = isMonthly(payment);
  const tier = monthly ? undefined : KOFI.daysForCents.find(([atLeast]) => cents >= atLeast);
  if (tier !== undefined) return { kind: 'days', days: tier[1] };
  const afterFee = cents * KOFI.microUsdOfACentAfterFee - KOFI.feeMicroUsd;
  // Half of what is left after the fee: the sheet promises about half of each payment.
  const microUsd = Math.min(KOFI.maxGiftMicroUsd, Math.floor(Math.max(0, afterFee) / 2));
  return { kind: 'gift', microUsd, monthly };
}

export interface SkippedReward {
  readonly reason: 'currency';
  readonly currency: string;
  /** Against the prices of the days, in the units of that currency, which nothing converts. */
  readonly amount_band: 'under_7' | '7_to_21' | '21_to_42' | '42_or_more' | 'unknown';
  readonly monthly: boolean;
}

/**
 * A gift that gives no reward only because of its currency, as an event tells
 * it: a person grants that one by hand. It names no giver and no payment.
 */
export function skippedForCurrency(payment: Payment): SkippedReward | null {
  const currency =
    typeof payment.currency === 'string' ? normalizeCurrency(payment.currency) : null;
  if (!isGift(payment) || currency === null || currency === 'USD') return null;
  const cents = usdCents(payment.amount, 'USD');
  const [most, middle, least] = KOFI.daysForCents.map(([atLeast]) => atLeast);
  const band = (): SkippedReward['amount_band'] => {
    if (cents === null) return 'unknown';
    if (cents >= most) return '42_or_more';
    if (cents >= middle) return '21_to_42';
    return cents >= least ? '7_to_21' : 'under_7';
  };
  return { reason: 'currency', currency, amount_band: band(), monthly: isMonthly(payment) };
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
  return `${KOFI_PAYMENT}${createHash('sha256').update(source).digest('hex').slice(0, 32)}`;
}

// A payment that the ledger knows has landed, and must not wait again. Each
// payment moves the end of the whole key, so the rewards that waited too long
// go here.
const HOLD_LUA = `
if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
local waits = redis.call('HGETALL', KEYS[1])
for i = 1, #waits, 2 do
  local read, waiting = pcall(cjson.decode, waits[i + 1])
  local at = read and type(waiting) == 'table' and tonumber(waiting.at)
  if not at or at < tonumber(ARGV[4]) then redis.call('HDEL', KEYS[1], waits[i]) end
end
if redis.call('HSETNX', KEYS[1], ARGV[1], ARGV[2]) == 0 then return 0 end
redis.call('EXPIRE', KEYS[1], ARGV[3])
return 1
`;

// The deletion of an account removes its credits after its profile, so a mark
// that is written only while the profile exists cannot stay behind it.
const MARK_LUA = `
if redis.call('EXISTS', KEYS[2]) == 0 then return 0 end
return redis.call('HSET', KEYS[1], 'kofiAt', ARGV[1])
`;

function waitingOf(raw: string): z.infer<typeof waitingSchema> | null {
  try {
    return waitingSchema.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    // A value that is no JSON is no reward.
    return null;
  }
}

export interface WaitingReward {
  /** The payment in the ledger, as `kofiPaymentId` names it. */
  readonly id: string;
  /** When the payment came. */
  readonly at: number;
  readonly reward: KofiReward;
}

/** The rewards that can still land for a donor, in the order of their payments. */
export async function waitingKofiRewards(
  redis: Redis,
  donorId: string,
  now = Date.now()
): Promise<WaitingReward[]> {
  return Object.entries(await redis.hgetall(kofiRewardsKey(donorId)))
    .flatMap(([id, raw]) => {
      const waiting = waitingOf(raw);
      return waiting !== null && now - waiting.at <= WAIT_MS ? [{ id, ...waiting }] : [];
    })
    .sort((a, b) => a.at - b.at);
}

interface Donors {
  /** A match on one of these pays a reward. */
  readonly trusted: readonly string[];
  /** In the list of the account, with no proof that a provider verified the address. */
  readonly unsure: readonly string[];
}

/**
 * The donor ids of a profile by what proves them. A list with the mark holds
 * verified addresses only. A list with no mark is from a sign-in before the
 * mark, and its order tells what each entry came from: Google gave one
 * address, from a token that did not say it is unverified. GitHub gave the
 * address of `/user` first when `/user/emails` did not list it as verified,
 * and only verified addresses after the first. So the first entry of a GitHub
 * list proves nothing, also when it is the only one.
 */
function donorsOf(profile: string | null): Donors {
  const marked = storedDonorCandidates(profile, 'verified');
  if (marked.length > 0) return { trusted: marked, unsure: [] };
  const listed = storedDonorCandidates(profile);
  if (profile === null || listed.length === 0) return { trusted: [], unsure: [] };
  const { provider } = JSON.parse(profile) as { readonly provider?: unknown };
  if (provider === 'google') return { trusted: listed.slice(0, 1), unsure: listed.slice(1) };
  if (provider === 'github') return { trusted: listed.slice(1), unsure: listed.slice(0, 1) };
  return { trusted: [], unsure: listed };
}

/** Whether a payment of this donor lands on the account of this profile through its sign-in. */
export const signInTakes = (profile: string | null, donorId: string): boolean =>
  donorsOf(profile).trusted.includes(donorId);

/**
 * The address of a profile when a provider verified it, and null when nothing
 * proves that. The profile keeps its verified addresses as donor ids only, so
 * the proof is that the id of the address is one that pays a reward.
 */
export function verifiedEmailOf(profile: string | null): string | null {
  const { trusted } = donorsOf(profile);
  if (profile === null || trusted.length === 0) return null;
  const { email } = JSON.parse(profile) as { readonly email?: unknown };
  const id = kofiDonorId({ email });
  return typeof email === 'string' && id !== null && trusted.includes(id) ? email : null;
}

/** The last sign-in of the profile could not ask its provider which addresses are verified. */
function couldNotAsk(profile: string | null): boolean {
  try {
    const stored = JSON.parse(profile ?? 'null') as { readonly emailsUnknown?: unknown } | null;
    return stored?.emailsUnknown === true;
  } catch {
    return false;
  }
}

/**
 * Whether a reward waits for an address that only a new sign-in can verify. It
 * looks under the entries of the account's own list alone, so it tells no
 * account of a gift for an address that is not in its list. False after a
 * sign-in that could not ask: the person did what this asks for, and one more
 * can fail the same way. The reward waits on for a sign-in that can ask.
 */
export async function kofiRewardWaits(
  redis: Redis,
  profile: string | null,
  now = Date.now()
): Promise<boolean> {
  if (couldNotAsk(profile)) return false;
  for (const donorId of donorsOf(profile).unsure) {
    for (const { id } of await waitingKofiRewards(redis, donorId, now)) {
      // A grant by hand can have given it already: then a sign-in would add nothing.
      if ((await redis.exists(creditPaymentKey(id))) === 0) return true;
    }
  }
  return false;
}

/** Whether a monthly payment gave the account time before, also time that ended. */
async function wasMember(redis: Redis, userId: string): Promise<boolean> {
  const [until, mark] = await redis.hmget(userCreditsKey(userId), 'memberUntil', 'member');
  // An account of a version without `memberUntil` has `member`.
  return until !== null || mark === '1';
}

/**
 * Gives the account what waits for these donors, and counts what it added.
 * The ledger takes each payment once, so requests at one time add it once.
 * A donor that is linked by hand to another account pays only that one.
 */
async function land(
  redis: Redis,
  userId: string,
  donorIds: readonly string[],
  now: number
): Promise<number> {
  const lists = await Promise.all(
    donorIds.map(async (donorId) => {
      const key = kofiRewardsKey(donorId);
      const waits = Object.entries(await redis.hgetall(key));
      return waits.map(([id, raw]) => ({ key, donorId, id, raw }));
    })
  );
  const found = lists.flat();
  if (found.length === 0) return 0;
  const payers = await kofiPayersOf(redis, donorIds);
  const rewards = found.filter(({ donorId }) => (payers.get(donorId) ?? userId) === userId);
  if (rewards.length === 0) return 0;
  if ((await redis.exists(userProfileKey(userId))) === 0) return 0;
  let landed = 0;
  let news = false;
  for (const { key, id, raw } of rewards) {
    const waiting = waitingOf(raw);
    if (waiting === null) {
      // The payment id only: a log must not name the giver or the amount.
      logger.warn('A waiting Ko-fi reward is unreadable', { id });
      // The key lives on with each new payment, so an old reward ends here.
    } else if (now - waiting.at <= WAIT_MS) {
      const { reward } = waiting;
      // Of a member only the first payment is news, not the one of each month, and
      // not one that comes after the time ended. Read before the grant, which writes
      // `memberUntil`.
      const renews = reward.kind === 'gift' && reward.monthly && (await wasMember(redis, userId));
      const grant =
        reward.kind === 'days'
          ? await grantDays(redis, { id, userId, days: reward.days }, now)
          : await grantGift(redis, { id, userId, ...reward, paidAt: waiting.at }, now);
      // The account went away after the look at its profile. The ledger kept
      // no record, so the reward still waits for the next account.
      if (grant === 'no-account') return 0;
      if (grant === 'added') {
        landed += 1;
        news ||= !renews;
      }
    }
    await redis.hdel(key, id);
  }
  if (news) {
    await redis.eval(MARK_LUA, 2, userCreditsKey(userId), userProfileKey(userId), now);
  }
  return landed;
}

/**
 * Gives an account the rewards that wait for its verified addresses and for
 * the ones linked to it by hand, and counts them. The match is on salted
 * hashes: an address that the account only names proves nothing.
 */
export async function claimKofiRewards(
  redis: Redis,
  userId: string,
  now = Date.now()
): Promise<number> {
  const { trusted } = donorsOf(await redis.get(userProfileKey(userId)));
  const donorIds = [...new Set([...trusted, ...(await linkedKofiDonors(redis, userId))])];
  return donorIds.length === 0 ? 0 : land(redis, userId, donorIds, now);
}

/** The account on the wall for this donor, when a provider verified the address for it. */
async function verifiedOnWall(redis: Redis, donorId: string): Promise<string | null> {
  const owner = await redis.get(supportersLinkKey(donorId));
  if (owner === null) return null;
  // The wall can know an account by an address that it never verified.
  return signInTakes(await redis.get(userProfileKey(owner)), donorId) ? owner : null;
}

/**
 * Turns a verified Ko-fi payment into its reward, once for each transaction.
 * The reward waits under the salted hash of the giver's address, and lands at
 * once when the address is linked to an account by hand, or the wall already
 * knows the account of that giver.
 */
export async function rewardKofiPayment(
  redis: Redis,
  payload: KofiPayload,
  now = Date.now()
): Promise<void> {
  const reward = kofiReward(payload);
  if (reward === null) return;
  const donorId = kofiDonorId(payload);
  if (donorId === null) {
    logger.warn('A Ko-fi reward has no address to wait for', { kind: reward.kind });
    return;
  }
  const id = kofiPaymentId(payload);
  const waiting = JSON.stringify({ at: now, reward });
  const keys = [kofiRewardsKey(donorId), creditPaymentKey(id)];
  const held = await redis.eval(HOLD_LUA, 2, ...keys, id, waiting, WAIT_MS / 1000, now - WAIT_MS);
  const owner = (await kofiPayerOf(redis, donorId)) ?? (await verifiedOnWall(redis, donorId));
  // Also when this delivery held nothing: a delivery that Ko-fi sends again
  // must land a reward whose first try failed after the hold.
  const landed = owner !== null ? await land(redis, owner, [donorId], now) : 0;
  if (held !== 1) return;
  // No donor id, amount or payment id: analytics must not tie a gift to a person.
  captureServerEvent('kofi_reward', 'kofi-webhook', {
    kind: reward.kind,
    days: reward.kind === 'days' ? reward.days : null,
    monthly: reward.kind === 'gift' && reward.monthly,
    landed: landed > 0,
  });
}
