import type { Redis } from 'ioredis';
import { waitUntil } from '@vercel/functions';
import type { SupporterStatus } from '../agent/index.js';
import { logger } from '../logger.js';
import { DAY_MS, economy } from './economy.js';
import { supporterOf } from './ledger.js';
import type { Supporter } from './ledger.js';

const NO_END_MS = 365 * DAY_MS;

/** What a response says of a Supporter apart from the allowance, which each AI endpoint counts in its own unit. */
export type SupporterTime = Omit<SupporterStatus, 'allowance'>;

export function supporterTime(supporter: Supporter, now: number): SupporterTime {
  return {
    // A time that is always ahead, so a reader that checks only the time keeps the Supporter.
    until: new Date(supporter.noEnd ? now + NO_END_MS : supporter.until).toISOString(),
    ...(supporter.noEnd ? { noEnd: true } : {}),
    ...(supporter.member ? { member: true } : {}),
    ...(supporter.boughtUntil === undefined
      ? {}
      : { boughtUntil: new Date(supporter.boughtUntil).toISOString() }),
    ...(supporter.kofiAt ? { kofiAt: new Date(supporter.kofiAt).toISOString() } : {}),
  };
}

/**
 * Lands the rewards that wait for the account. It never throws: a reward that
 * does not land must not fail the request that looked for it.
 */
export async function landKofiRewards(redis: Redis, userId: string): Promise<void> {
  try {
    // Loaded here: zod and posthog-node come with it, and `/api/auth/me` of a server that still sells credits must load neither.
    const { claimKofiRewards } = await import('./kofiRewards.js');
    await claimKofiRewards(redis, userId);
  } catch (caught) {
    logger.error('Ko-fi reward did not land', { error: String(caught) });
  }
}

/**
 * Whether a Ko-fi reward waits that only a new sign-in gives the account of
 * this profile. It never throws: false when it cannot look.
 */
export async function kofiGiftWaits(redis: Redis, profile: string): Promise<boolean> {
  if (economy() === 'v1') return false;
  try {
    const { kofiRewardWaits } = await import('./kofiRewards.js');
    return await kofiRewardWaits(redis, profile);
  } catch (caught) {
    logger.error('Ko-fi reward was not looked for', { error: String(caught) });
    return false;
  }
}

/**
 * Whether the account of a session can buy a pass now, for the app outside
 * the AI. It does not wait for Stripe, and it never throws: false when the
 * sale cannot be read. Undefined: the server still sells credits.
 */
export async function sessionOnSale(userId: string): Promise<boolean | undefined> {
  if (economy() === 'v1') return undefined;
  try {
    const { passSaleNow } = await import('./stripe.js');
    const sale = passSaleNow(userId);
    if (sale.reading) {
      try {
        waitUntil(sale.reading);
      } catch (caught) {
        // The read goes on by itself, so a host that cannot keep the function must not fail the answer.
        logger.warn('The price read was not kept', { error: String(caught) });
      }
    }
    return sale.onSale;
  } catch (caught) {
    logger.error('The sale of passes cannot be read', { error: String(caught) });
    return false;
  }
}

/**
 * The time of the account of a session, for the app outside the AI: a reward
 * that waits lands first, so the app can thank for it where the maker is.
 * Null: no Supporter. Undefined: the server still sells credits, or the read
 * failed, which must not fail the session.
 */
export async function sessionSupporter(
  redis: Redis,
  userId: string
): Promise<SupporterTime | null | undefined> {
  if (economy() === 'v1') return undefined;
  try {
    await landKofiRewards(redis, userId);
    const supporter = await supporterOf(redis, userId);
    return supporter && supporterTime(supporter, Date.now());
  } catch (caught) {
    logger.error('Supporter time failed', { error: String(caught) });
    return undefined;
  }
}
