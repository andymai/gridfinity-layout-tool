import type { Redis } from 'ioredis';
import { creditPaymentKey, userProfileKey } from '../redisKeys.js';
import {
  grantGift,
  grantPass,
  MANUAL_PAYMENT,
  supporterOf,
  type Grant,
  type Supporter,
} from './ledger.js';

export interface HandGrant {
  readonly userId: string;
  /** Names the grant: the same key gives the same thing one time only. */
  readonly key: string;
  /** 0: no days. */
  readonly days: number;
  /** 0: no allowance. */
  readonly allowanceMicroUsd: number;
  /** The allowance counts as the payment of a member, with the time of one. */
  readonly monthly: boolean;
  readonly dryRun: boolean;
}

interface HandGrantStep {
  readonly what: 'days' | 'allowance';
  readonly id: string;
  readonly outcome: Grant | 'would-add';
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
  const { userId, key, days, allowanceMicroUsd: microUsd, monthly, dryRun } = request;
  if ((await redis.exists(userProfileKey(userId))) === 0) {
    return { account: false, before: null, after: null, steps: [] };
  }
  const before = await supporterOf(redis, userId, now);
  const give = async (
    what: HandGrantStep['what'],
    run: (id: string) => Promise<Grant>
  ): Promise<HandGrantStep> => {
    const id = `${MANUAL_PAYMENT}${key}-${what}`;
    if (!dryRun) return { what, id, outcome: await run(id) };
    const known = (await redis.hexists(creditPaymentKey(id), 'user')) === 1;
    return { what, id, outcome: known ? 'known' : 'would-add' };
  };
  const steps: HandGrantStep[] = [];
  if (days > 0) {
    steps.push(await give('days', (id) => grantPass(redis, { id, userId, days }, now)));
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
  'no-account': 'no account: nothing was written',
  'would-add': 'would add',
};

function state(supporter: Supporter | null): string {
  if (supporter === null) return 'no Supporter';
  const end = supporter.noEnd ? 'with no end' : `until ${new Date(supporter.until).toISOString()}`;
  return `Supporter ${end}, allowance $${(supporter.allowanceMicroUsd / 1_000_000).toFixed(2)}`;
}

/** What the command prints: the account id that was typed, and no more of the account. */
export function handGrantLines(request: HandGrant, report: HandGrantReport): string[] {
  const lines = [`Account ${request.userId}`];
  if (!report.account) return [...lines, 'No such account: nothing was written.'];
  lines.push(`Before: ${state(report.before)}`);
  for (const { what, id, outcome } of report.steps)
    lines.push(`${what} (${id}): ${OUTCOME[outcome]}`);
  lines.push(request.dryRun ? 'Dry run: nothing was written.' : `After: ${state(report.after)}`);
  return lines;
}
