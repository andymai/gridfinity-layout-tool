import type { Redis } from 'ioredis';
import { creditPaymentKey, kofiRewardsKey, userProfileKey } from '../redisKeys.js';
import { MICRO_USD_PER_USD } from './economy.js';
import { supporterState } from './handGrant.js';
import { kofiPayerOf, linkKofiPayer, linkedKofiDonors, releaseKofiPayers } from './kofiPayer.js';
import {
  claimKofiRewards,
  kofiPaymentId,
  signInTakes,
  waitingKofiRewards,
  type WaitingReward,
} from './kofiRewards.js';
import { supporterOf, type Supporter } from './ledger.js';

export type HandLink = {
  readonly userId: string;
  readonly dryRun: boolean;
} & (
  | {
      readonly action: 'link';
      /**
       * A Ko-fi transaction of the supporter, as the webhook names it. It finds
       * the address by the reward that waits under its hash, so nobody types the
       * address, and no typing error can send the payments of a stranger here.
       */
      readonly kofi: string;
    }
  | { readonly action: 'unlink' }
);

interface Waiting extends WaitingReward {
  /** The account that a grant by hand gave the payment before, so that it adds nothing now. Empty: a deleted one. */
  readonly givenTo: string | null;
}

export type HandLinkReport =
  /** `links`: how many addresses the account has by hand, before and after this. */
  | { readonly outcome: 'no-payment'; readonly links: number }
  | { readonly outcome: 'unlinked' | 'would-unlink' | 'not-linked'; readonly links: number }
  | { readonly outcome: 'no-account' }
  /** The address belongs to another account: linked by hand, or through its sign-in. */
  | { readonly outcome: 'taken'; readonly owner: string; readonly by: 'hand' | 'sign-in' }
  | {
      readonly outcome: 'linked' | 'known' | 'would-link';
      readonly waiting: readonly Waiting[];
      readonly before: Supporter | null;
      /** Null in a dry run, too. */
      readonly after: Supporter | null;
    };

// Each call is a round trip to a far server, and the keys that match are few among all.
const SCAN_COUNT = 10_000;

/** What `read` finds first in the keys of a pattern. */
async function findInKeys(
  redis: Redis,
  pattern: string,
  read: (keys: readonly string[]) => Promise<string | null>
): Promise<string | null> {
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', SCAN_COUNT);
    const found = keys.length === 0 ? null : await read(keys);
    if (found !== null) return found;
    cursor = next;
  } while (cursor !== '0');
  return null;
}

/** The donor whose reward for this transaction waits. */
function donorOfPayment(redis: Redis, kofi: string): Promise<string | null> {
  const id = kofiPaymentId({ kofi_transaction_id: kofi, message_id: '' });
  return findInKeys(redis, kofiRewardsKey('*'), async (keys) => {
    const waits = await Promise.all(keys.map((key) => redis.hexists(key, id)));
    return keys[waits.indexOf(1)]?.slice(kofiRewardsKey('').length) ?? null;
  });
}

/**
 * Another account that gets the payments of the donor through its sign-in. One
 * that only names the address, with no proof from a provider, does not count.
 */
function signInOwner(redis: Redis, userId: string, donorId: string): Promise<string | null> {
  return findInKeys(redis, userProfileKey('*'), async (keys) => {
    const profiles = await redis.mget([...keys]);
    const owner = keys.find(
      (key, i) => key !== userProfileKey(userId) && signInTakes(profiles[i], donorId)
    );
    return owner?.split(':')[1] ?? null;
  });
}

async function unlink(redis: Redis, userId: string, dryRun: boolean): Promise<HandLinkReport> {
  // With no look at the account: a link can outlive a profile that ended by its age.
  const links = (await linkedKofiDonors(redis, userId)).length;
  if (links === 0) return { outcome: 'not-linked', links };
  if (dryRun) return { outcome: 'would-unlink', links };
  await releaseKofiPayers(redis, userId);
  return { outcome: 'unlinked', links };
}

/**
 * Sends the Ko-fi payments of an address to an account that did not sign in
 * with it, or ends that for every address of the account. What waits under the
 * address lands at once. A dry run reads only.
 */
export async function handLink(
  redis: Redis,
  request: HandLink,
  now = Date.now()
): Promise<HandLinkReport> {
  const { userId, dryRun } = request;
  if (request.action === 'unlink') return unlink(redis, userId, dryRun);

  if ((await redis.exists(userProfileKey(userId))) === 0) return { outcome: 'no-account' };
  const donorId = await donorOfPayment(redis, request.kofi);
  if (donorId === null) {
    return { outcome: 'no-payment', links: (await linkedKofiDonors(redis, userId)).length };
  }
  const payer = await kofiPayerOf(redis, donorId);
  if (payer !== null && payer !== userId) return { outcome: 'taken', owner: payer, by: 'hand' };
  // A link that is there wins over a sign-in, so a run that repeats it must too.
  const owner = payer === null ? await signInOwner(redis, userId, donorId) : null;
  if (owner !== null) return { outcome: 'taken', owner, by: 'sign-in' };

  const before = await supporterOf(redis, userId, now);
  const waiting = await Promise.all(
    (await waitingKofiRewards(redis, donorId, now)).map(async (reward) => ({
      ...reward,
      givenTo: await redis.hget(creditPaymentKey(reward.id), 'user'),
    }))
  );
  if (dryRun) {
    const outcome = payer === userId ? 'known' : 'would-link';
    return { outcome, waiting, before, after: null };
  }
  const link = await linkKofiPayer(redis, userId, donorId);
  if (link.outcome === 'taken') return { ...link, by: 'hand' };
  if (link.outcome === 'no-account') return { outcome: 'no-account' };
  await claimKofiRewards(redis, userId, now);
  const after = await supporterOf(redis, userId, now);
  return { outcome: link.outcome, waiting, before, after };
}

function rewardText({ reward, at, givenTo }: Waiting, userId: string): string {
  const what =
    reward.kind === 'days'
      ? `${reward.days} days`
      : `allowance $${(reward.microUsd / MICRO_USD_PER_USD).toFixed(2)}${reward.monthly ? ', monthly' : ''}`;
  const given =
    givenTo === userId
      ? 'given to this account by hand before'
      : `given by hand before to ${givenTo === '' ? 'an account that is gone' : `another account, ${givenTo}`}`;
  const then = givenTo === null ? 'lands on this account' : `${given}, adds nothing`;
  return `Waiting payment of ${new Date(at).toISOString().slice(0, 10)} (${what}): ${then}`;
}

const SAID = {
  'no-account': 'No such account: nothing was written.',
  'no-payment':
    'No payment with this transaction waits: nothing was written. The ID is wrong, the payment landed on an account already, or it gives nothing by itself, as one in another currency.',
  'not-linked': 'No address is linked to this account by hand: nothing was written.',
  unlinked:
    'Unlinked. Later payments wait for a sign-in with their address. What landed before stays.',
  'would-unlink': 'Would unlink every address that is linked by hand.',
  linked: 'Linked. Later payments from the address of this payment land on this account.',
  known: 'The address of this payment is linked to this account already.',
  'would-link':
    'Would link the address of this payment, so its later payments land on this account.',
} as const;

const DRY = 'Dry run: nothing was written.';

/** What the command prints: the account id that was typed, and no more of the account. */
export function handLinkLines(request: HandLink, report: HandLinkReport): string[] {
  const lines = [`Account ${request.userId}`];
  if (report.outcome === 'taken') {
    const how =
      report.by === 'hand'
        ? 'The address of this payment is linked by hand to another account'
        : 'Another account signs in with the address of this payment, and gets its payments';
    return [...lines, `${how}, ${report.owner}: nothing was written.`];
  }
  lines.push(SAID[report.outcome]);
  if ('links' in report) {
    lines.push(`Addresses linked by hand ${request.dryRun ? 'now' : 'before'}: ${report.links}`);
  }
  if ('waiting' in report) {
    lines.push(...report.waiting.map((waiting) => rewardText(waiting, request.userId)));
    lines.push(`Before: ${supporterState(report.before)}`);
    if (!request.dryRun) lines.push(`After: ${supporterState(report.after)}`);
  }
  if (request.dryRun && !SAID[report.outcome].includes('nothing was written')) lines.push(DRY);
  return lines;
}

/** Whether the account is, or in a dry run would be, as the command asked. */
export const handLinkDone = ({ outcome }: HandLinkReport): boolean =>
  ['linked', 'known', 'would-link', 'unlinked', 'would-unlink'].includes(outcome);
