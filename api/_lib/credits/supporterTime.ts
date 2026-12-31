import type { Redis } from 'ioredis';
import type { SupporterStatus } from '../agent/index.js';
import { logger } from '../logger.js';
import { economy } from './economy.js';
import { supporterOf } from './ledger.js';
import type { Supporter } from './ledger.js';

const NO_END_MS = 365 * 24 * 60 * 60 * 1000;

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
    // Loaded here: zod and posthog-node come with it, and `/api/auth/me` of a server that still sells credits must load neither.
    const { claimKofiRewards } = await import('./kofiRewards.js');
    await claimKofiRewards(redis, userId).catch((caught: unknown) => {
      logger.error('Ko-fi reward did not land', { error: String(caught) });
    });
    const supporter = await supporterOf(redis, userId);
    return supporter && supporterTime(supporter, Date.now());
  } catch (caught) {
    logger.error('Supporter time failed', { error: String(caught) });
    return undefined;
  }
}
