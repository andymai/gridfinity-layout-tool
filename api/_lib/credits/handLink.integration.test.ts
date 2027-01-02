/**
 * A Ko-fi address that is linked to an account by hand, from the command to the
 * payment that comes later. The link and the ledger are Lua scripts, which a
 * fake cannot run.
 *
 * Requires REDIS_TEST_URL.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';
import { userProfileKey } from '../redisKeys.js';
import { deriveDonorCandidates, linkSupporterAccount } from '../supporterLink.js';
import type { KofiPayload } from '../supporters.js';
import { GIFT_SUPPORTER_DAYS } from './economy.js';
import { handGrant } from './handGrant.js';
import { handLink, handLinkDone, handLinkLines, type HandLink } from './handLink.js';
import { releaseKofiPayers } from './kofiPayer.js';
import { claimKofiRewards, rewardKofiPayment } from './kofiRewards.js';
import { supporterOf, type Supporter } from './ledger.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

vi.mock('../serverEvents.js', () => ({ captureServerEvent: vi.fn() }));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2027-01-10T12:00:00.000Z');
const USER = 'link-user';
const OTHER = 'link-other-user';
const APP_EMAIL = 'jo.app@example.com';
const KOFI_EMAIL = 'jo.pays@example.com';

describe.skipIf(!REDIS_TEST_URL)('a Ko-fi address linked by hand (real Redis)', () => {
  let redis: Redis;
  let payments = 0;

  const signIn = (userId: string, ...emails: string[]): Promise<unknown> =>
    redis.set(
      userProfileKey(userId),
      JSON.stringify({
        userId,
        provider: 'google',
        donorCandidates: deriveDonorCandidates(emails),
        donorCandidatesVerified: true,
      })
    );
  /** One payment of the address on Ko-fi. Its transaction is `tx-1`, `tx-2` and so on. */
  const pay = (at: number, over: Partial<KofiPayload> = {}): Promise<void> => {
    payments += 1;
    return rewardKofiPayment(
      redis,
      {
        verification_token: 'token',
        message_id: `m-${payments}`,
        kofi_transaction_id: `tx-${payments}`,
        type: 'Subscription',
        is_subscription_payment: true,
        email: KOFI_EMAIL,
        amount: '5.00',
        currency: 'USD',
        ...over,
      },
      at
    );
  };
  const linking = (over: { userId?: string; kofi?: string; dryRun?: boolean } = {}): HandLink => ({
    action: 'link',
    userId: USER,
    kofi: 'tx-1',
    dryRun: false,
    ...over,
  });
  const link = (over: Parameters<typeof linking>[0] = {}, now = NOW) =>
    handLink(redis, linking(over), now);
  const unlink = (userId = USER, dryRun = false) =>
    handLink(redis, { action: 'unlink', userId, dryRun }, NOW);
  const supporter = (userId: string, now = NOW): Promise<Supporter | null> =>
    supporterOf(redis, userId, now);
  /** Everything in the database, to prove that nothing was written. */
  const everything = async (): Promise<Record<string, string>> => {
    const keys = (await redis.keys('*')).sort();
    const dumps = await Promise.all(keys.map((key) => redis.dumpBuffer(key)));
    return Object.fromEntries(keys.map((key, i) => [key, dumps[i].toString('hex')]));
  };

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });
  afterAll(async () => {
    await redis.quit();
  });
  beforeEach(async () => {
    await redis.flushdb();
    payments = 0;
    vi.stubEnv('TOKEN_SALT', 'salt');
    await signIn(USER, APP_EMAIL);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('sends the later payments to the account with no sign-in and no grant', async () => {
    await pay(NOW);
    expect(await claimKofiRewards(redis, USER, NOW)).toBe(0);
    await link();
    const first = await supporter(USER);
    expect(first).toMatchObject({ member: true, until: NOW + GIFT_SUPPORTER_DAYS * DAY });

    const renewal = NOW + 31 * DAY;
    await pay(renewal);
    const renewed = await supporter(USER, renewal);
    expect(renewed?.until).toBe(renewal + GIFT_SUPPORTER_DAYS * DAY);
    expect(renewed?.allowanceMicroUsd).toBe(2 * (first?.allowanceMicroUsd ?? 0));
  });

  it('adds nothing for the payment that a grant by hand gave, and extends with the next one', async () => {
    const kofi = 'tx-1';
    await pay(NOW);
    await handGrant(
      redis,
      { userId: USER, kofi, days: 0, allowanceMicroUsd: 2_280_000, monthly: true, dryRun: false },
      NOW + DAY
    );
    const granted = await supporter(USER, NOW + DAY);
    const dry = await link({ dryRun: true }, NOW + DAY);
    expect(handLinkLines(linking({ dryRun: true }), dry)).toContain(
      'Waiting payment of 2027-01-10 (allowance $2.28, monthly): given to this account by hand before, adds nothing'
    );
    const report = await link({}, NOW + DAY);
    expect(report.outcome).toBe('linked');
    expect(await supporter(USER, NOW + DAY)).toEqual(granted);

    const renewal = NOW + 31 * DAY;
    await pay(renewal);
    expect((await supporter(USER, renewal))?.until).toBe(renewal + GIFT_SUPPORTER_DAYS * DAY);
  });

  it('holds after the next sign-in, which writes the verified addresses anew', async () => {
    await pay(NOW);
    await link();
    await signIn(USER, 'jo.new@example.com');
    const before = await supporter(USER);
    await pay(NOW + DAY, { type: 'Donation', is_subscription_payment: false, amount: '21.00' });
    expect((await supporter(USER, NOW + DAY))?.boughtUntil).toBe(NOW + 31 * DAY);
    expect(before?.boughtUntil).toBeUndefined();
  });

  it('lands a payment on the next read when its landing failed', async () => {
    await pay(NOW);
    await link();
    const profile = await redis.get(userProfileKey(USER));
    await redis.del(userProfileKey(USER));
    await pay(NOW + DAY);
    await redis.set(userProfileKey(USER), profile ?? '');
    expect(await claimKofiRewards(redis, USER, NOW + DAY)).toBe(1);
  });

  it('writes nothing in a dry run, and says what a run would do', async () => {
    await pay(NOW);
    const before = await everything();
    const dry = linking({ dryRun: true });
    const report = await handLink(redis, dry, NOW);
    expect(await everything()).toEqual(before);
    expect(handLinkDone(report)).toBe(true);
    expect(handLinkLines(dry, report)).toEqual([
      `Account ${USER}`,
      'Would link the address of this payment, so its later payments land on this account.',
      'Waiting payment of 2027-01-10 (allowance $2.28, monthly): lands on this account',
      'Before: no Supporter',
      'Dry run: nothing was written.',
    ]);
  });

  it('changes nothing when it runs again, and says that the account has a link', async () => {
    await pay(NOW);
    await link();
    const before = await everything();
    const report = await link();
    expect(report).toEqual({ outcome: 'no-payment', links: 1 });
    expect(handLinkLines(linking(), report)).toContain('Addresses linked by hand before: 1');
    expect(await everything()).toEqual(before);
  });

  it('needs no salt, so it runs where the server keeps the salt to itself', async () => {
    await pay(NOW);
    vi.stubEnv('TOKEN_SALT', '');
    expect((await link()).outcome).toBe('linked');
    vi.stubEnv('TOKEN_SALT', 'salt');
    await pay(NOW + DAY);
    expect((await supporter(USER, NOW + DAY))?.until).toBe(NOW + (1 + GIFT_SUPPORTER_DAYS) * DAY);
  });

  describe('refuses, and writes nothing, for', () => {
    const refused = async (over: Parameters<typeof linking>[0] = {}) => {
      const before = await everything();
      for (const dryRun of [true, false]) {
        const report = await link({ ...over, dryRun });
        expect(handLinkDone(report)).toBe(false);
        expect(handLinkLines(linking(over), report).join('\n')).toContain('nothing was written');
      }
      expect(await everything()).toEqual(before);
      return link(over);
    };

    it('an account that does not exist', async () => {
      await pay(NOW);
      expect((await refused({ userId: 'nobody' })).outcome).toBe('no-account');
    });

    it('a transaction that no payment has', async () => {
      await pay(NOW);
      expect(await refused({ kofi: 'tx-9' })).toEqual({ outcome: 'no-payment', links: 0 });
    });

    it('a payment in another currency, which gives nothing', async () => {
      await pay(NOW, { currency: 'EUR' });
      expect((await refused()).outcome).toBe('no-payment');
    });

    it('an address that is linked to another account', async () => {
      await pay(NOW);
      await signIn(OTHER);
      await link({ userId: OTHER });
      // A payment that could not land: the profile of its account had ended.
      await redis.del(userProfileKey(OTHER));
      await pay(NOW);
      expect(await refused({ kofi: 'tx-2' })).toEqual({
        outcome: 'taken',
        owner: OTHER,
        by: 'hand',
      });
    });

    it('an address that another account signs in with', async () => {
      await pay(NOW);
      await signIn(OTHER, KOFI_EMAIL);
      expect(await refused()).toEqual({ outcome: 'taken', owner: OTHER, by: 'sign-in' });
    });
  });

  it('links an address that another account only names, and so gets no payment for', async () => {
    await pay(NOW);
    const donors = deriveDonorCandidates([KOFI_EMAIL]);
    await redis.hset('supporters:donors', donors[0], '{"n":"Jo"}');
    await redis.set(
      userProfileKey(OTHER),
      JSON.stringify({ userId: OTHER, provider: 'github', donorCandidates: donors })
    );
    await linkSupporterAccount(redis, OTHER, donors);
    expect((await link()).outcome).toBe('linked');
    expect(await supporter(USER)).toMatchObject({ member: true });
  });

  it('says when a grant by hand gave the payment to another account', async () => {
    await pay(NOW);
    await signIn(OTHER);
    await handGrant(
      redis,
      { userId: OTHER, kofi: 'tx-1', days: 7, allowanceMicroUsd: 0, monthly: false, dryRun: false },
      NOW
    );
    expect(handLinkLines(linking(), await link({ dryRun: true }))).toContain(
      `Waiting payment of 2027-01-10 (allowance $2.28, monthly): given by hand before to another account, ${OTHER}, adds nothing`
    );
  });

  it('lands what waits when it runs again, also after another account signed in with the address', async () => {
    await pay(NOW);
    await link();
    const profile = (await redis.get(userProfileKey(USER))) ?? '';
    await redis.del(userProfileKey(USER));
    await pay(NOW + DAY);
    await redis.set(userProfileKey(USER), profile);
    await signIn(OTHER, KOFI_EMAIL);
    expect((await link({ kofi: 'tx-2' }, NOW + DAY)).outcome).toBe('known');
    expect((await supporter(USER, NOW + DAY))?.until).toBe(NOW + (1 + GIFT_SUPPORTER_DAYS) * DAY);
  });

  it('pays one account only, also when another one signs in with the address later', async () => {
    await pay(NOW);
    await link();
    await signIn(OTHER, KOFI_EMAIL);
    await redis.hset('supporters:donors', deriveDonorCandidates([KOFI_EMAIL])[0], '{"n":"Jo"}');
    await linkSupporterAccount(redis, OTHER, deriveDonorCandidates([KOFI_EMAIL]));
    await pay(NOW + DAY);
    expect(await claimKofiRewards(redis, OTHER, NOW + DAY)).toBe(0);
    expect(await supporter(OTHER, NOW + DAY)).toBeNull();
    expect((await supporter(USER, NOW + DAY))?.until).toBe(NOW + (1 + GIFT_SUPPORTER_DAYS) * DAY);
  });

  it('gives one of two accounts the address when both are linked at one time', async () => {
    await pay(NOW);
    await signIn(OTHER);
    const outcomes = (await Promise.all([link(), link({ userId: OTHER })])).map((r) => r.outcome);
    expect(outcomes.sort()).toEqual(['linked', 'taken']);
    const holders = await Promise.all([supporter(USER), supporter(OTHER)]);
    expect(holders.filter((holder) => holder !== null)).toHaveLength(1);
  });

  describe('unlink', () => {
    it('lets the later payments wait, and keeps what landed', async () => {
      await pay(NOW);
      await link();
      const held = await supporter(USER);
      const before = await everything();
      expect(await unlink(USER, true)).toEqual({ outcome: 'would-unlink', links: 1 });
      expect(await everything()).toEqual(before);
      expect(await unlink()).toEqual({ outcome: 'unlinked', links: 1 });
      await pay(NOW);
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(0);
      expect(await supporter(USER)).toEqual(held);

      await signIn(OTHER);
      expect((await link({ userId: OTHER, kofi: 'tx-2' })).outcome).toBe('linked');
      expect(await supporter(OTHER)).toMatchObject({ member: true });
    });

    it('leaves the link of another account alone', async () => {
      await pay(NOW);
      await link();
      const before = await everything();
      expect(await unlink(OTHER)).toEqual({ outcome: 'not-linked', links: 0 });
      expect(await everything()).toEqual(before);
    });
  });

  it('ends with the account, so a payment after the deletion waits', async () => {
    await pay(NOW);
    await link();
    await redis.del(userProfileKey(USER));
    await releaseKofiPayers(redis, USER);
    // The same person signs in again, and gets the same account id.
    await signIn(USER, APP_EMAIL);
    const before = await supporter(USER);
    await pay(NOW);
    expect(await claimKofiRewards(redis, USER, NOW)).toBe(0);
    expect(await supporter(USER)).toEqual(before);
    expect(await redis.keys('*ayer*')).toEqual([]);

    await signIn(OTHER);
    expect((await link({ userId: OTHER, kofi: 'tx-2' })).outcome).toBe('linked');
    expect(await supporter(OTHER)).toMatchObject({ member: true });
  });
});
