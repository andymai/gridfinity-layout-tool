import type { Redis } from 'ioredis';
import { creditPaymentKey, userProfileKey } from '../redisKeys.js';
import { MICRO_USD_PER_USD } from './economy.js';
import {
  grantGift,
  grantDays,
  MANUAL_PAYMENT,
  supporterOf,
  type Grant,
  type Supporter,
} from './ledger.js';
import { kofiPaymentId } from './kofiRewards.js';

export interface HandGrant {
  readonly userId: string;
  /** Names a grant with no Ko-fi payment: the same key gives the same thing one time only. */
  readonly key?: string;
  /**
   * The Ko-fi transaction that the grant is for, as the webhook names it. The
   * grant then has the id of that payment's reward, so the two give one time
   * together, and one id holds either days or an allowance.
   */
  readonly kofi?: string;
  readonly days: number;
  readonly allowanceMicroUsd: number;
  /** The allowance counts as the payment of a member, with the time of one. */
  readonly monthly: boolean;
  readonly dryRun: boolean;
}

interface HandGrantStep {
  readonly what: 'days' | 'allowance';
  readonly id: string;
  /** `known-other`: the id gave its thing to another account. */
  readonly outcome: Grant | 'would-add' | 'known-other';
}

export interface HandGrantReport {
  readonly account: boolean;
  readonly before: Supporter | null;
  /** Null in a dry run and with no account. */
  readonly after: Supporter | null;
  readonly steps: readonly HandGrantStep[];
}

/**
 * Gives an account days or an allowance through the ledger calls of a payment,
 * for a gift that no webhook could reward. A dry run reads only.
 */
export async function handGrant(
  redis: Redis,
  request: HandGrant,
  now = Date.now()
): Promise<HandGrantReport> {
  const { userId, key, kofi, days, allowanceMicroUsd: microUsd, monthly, dryRun } = request;
  if ((key === undefined) === (kofi === undefined)) {
    throw new Error('A grant by hand needs a key or a Ko-fi transaction, not both');
  }
  if (kofi !== undefined && days > 0 && microUsd > 0) {
    throw new Error('A grant for a Ko-fi transaction gives one of days and allowance');
  }
  if ((await redis.exists(userProfileKey(userId))) === 0) {
    return { account: false, before: null, after: null, steps: [] };
  }
  const before = await supporterOf(redis, userId, now);
  const give = async (
    what: HandGrantStep['what'],
    run: (id: string) => Promise<Grant>
  ): Promise<HandGrantStep> => {
    const id =
      kofi === undefined
        ? `${MANUAL_PAYMENT}${key}-${what}`
        : kofiPaymentId({ kofi_transaction_id: kofi, message_id: '' });
    if (!dryRun) {
      const outcome = await run(id);
      if (outcome !== 'known') return { what, id, outcome };
    }
    const owner = await redis.hget(creditPaymentKey(id), 'user');
    if (owner === null) return { what, id, outcome: 'would-add' };
    return { what, id, outcome: owner === userId ? 'known' : 'known-other' };
  };
  const steps: HandGrantStep[] = [];
  if (days > 0) {
    steps.push(await give('days', (id) => grantDays(redis, { id, userId, days }, now)));
  }
  if (microUsd > 0) {
    steps.push(
      await give('allowance', (id) => grantGift(redis, { id, userId, microUsd, monthly }, now))
    );
  }
  const after = dryRun ? null : await supporterOf(redis, userId, now);
  return { account: true, before, after, steps };
}

const OUTCOME: Record<HandGrantStep['outcome'], string> = {
  added: 'added',
  known: 'known, this key gave it before: nothing changed',
  'known-other': 'known, this key gave it to another account before: nothing changed for this one',
  'no-account': 'no account: nothing was written',
  'would-add': 'would add',
};

export function supporterState(supporter: Supporter | null): string {
  if (supporter === null) return 'no Supporter';
  const end = supporter.noEnd ? 'with no end' : `until ${new Date(supporter.until).toISOString()}`;
  return `Supporter ${end}, allowance $${(supporter.allowanceMicroUsd / MICRO_USD_PER_USD).toFixed(2)}`;
}

/** What the command prints: the account id that was typed, and no more of the account. */
export function handGrantLines(request: HandGrant, report: HandGrantReport): string[] {
  const lines = [`Account ${request.userId}`];
  if (!report.account) return [...lines, 'No such account: nothing was written.'];
  lines.push(`Before: ${supporterState(report.before)}`);
  for (const { what, id, outcome } of report.steps)
    lines.push(`${what} (${id}): ${OUTCOME[outcome]}`);
  lines.push(
    request.dryRun ? 'Dry run: nothing was written.' : `After: ${supporterState(report.after)}`
  );
  return lines;
}
