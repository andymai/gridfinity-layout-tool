/**
 * The binding of an account to a wall record, against a real Redis: the
 * binding is written by Lua scripts, beside the deletion of the account.
 *
 * Requires REDIS_TEST_URL.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';
import { deriveAuthorPublicId } from './communityIds.js';
import {
  supportersAuthorsKey,
  supportersDonorsKey,
  supportersLinkKey,
  supportersUserKey,
  userProfileKey,
} from './redisKeys.js';
import {
  accountDonorId,
  deriveDonorCandidates,
  dropAccountWallRecord,
  linkSupporterAccount,
  readSupporterLink,
  setSupporterBadgePublic,
  unlinkSupporterAccount,
  writeAccountWallRecord,
} from './supporterLink.js';
import { deriveDonorId } from './supporters.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

type Call = (...args: unknown[]) => unknown;

describe.skipIf(!REDIS_TEST_URL)('the binding of an account to a wall record (real Redis)', () => {
  let redis: Redis;
  const signIn = (userId: string): Promise<unknown> => redis.set(userProfileKey(userId), '{}');
  /** A Ko-fi donor record, under the key that the webhook gives it. */
  const seedDonor = async (email: string, name = 'Jo'): Promise<string> => {
    const donorId = deriveDonorId(email) ?? '';
    const record = JSON.stringify({ n: name, t: '2026-01-02T03:04:05.000Z' });
    await redis.hset(supportersDonorsKey(), donorId, record);
    return donorId;
  };
  const badges = (): Promise<string[]> => redis.smembers(supportersAuthorsKey());
  const link = (userId: string, ...emails: string[]) =>
    linkSupporterAccount(redis, userId, deriveDonorCandidates(emails));
  /** The steps of `api/sync/account.ts` that touch the wall, in their order. */
  const deleteAccount = async (userId: string): Promise<void> => {
    await unlinkSupporterAccount(redis, userId);
    await redis.del(userProfileKey(userId));
    await unlinkSupporterAccount(redis, userId);
    await dropAccountWallRecord(redis, userId);
  };
  /** The client, with `before` in front of the first call of one command. */
  const racing = (command: string, before: () => Promise<unknown>): Redis => {
    let ran = false;
    return new Proxy(redis, {
      get(target, name, receiver) {
        const real = Reflect.get(target, name, receiver) as unknown;
        if (name !== command || typeof real !== 'function') return real;
        return async (...args: unknown[]) => {
          if (!ran) {
            ran = true;
            await before();
          }
          return (real as Call).apply(target, args);
        };
      },
    });
  };

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });
  afterAll(async () => {
    await redis.quit();
  });
  beforeEach(async () => {
    await redis.flushdb();
    vi.stubEnv('TOKEN_SALT', 'test-salt');
    await signIn('user-1');
    await signIn('user-2');
  });
  afterEach(() => vi.unstubAllEnvs());

  describe('linkSupporterAccount', () => {
    it('links the account when a verified address matches a donor record', async () => {
      await seedDonor('kofi@example.com');
      expect(await link('user-1', 'work@example.com', 'kofi@example.com')).toEqual({
        donorId: deriveDonorId('kofi@example.com'),
        badgePublic: true,
      });
      expect(await readSupporterLink(redis, 'user-1')).toEqual({
        donorId: deriveDonorId('kofi@example.com'),
        badgePublic: true,
      });
    });

    it('publishes the badge under the author public id, not the user id', async () => {
      await seedDonor('kofi@example.com');
      await link('user-1', 'kofi@example.com');
      expect(await badges()).toEqual([deriveAuthorPublicId('user-1')]);
    });

    it('returns null when no candidate supported', async () => {
      await seedDonor('someone-else@example.com');
      expect(await link('user-1', 'kofi@example.com')).toBeNull();
    });

    it('returns null for an account with no candidates at all', async () => {
      expect(await linkSupporterAccount(redis, 'user-1', [])).toBeNull();
    });

    it('is idempotent across sign-ins', async () => {
      await seedDonor('kofi@example.com');
      const first = await link('user-1', 'kofi@example.com');
      expect(await link('user-1', 'kofi@example.com')).toEqual(first);
    });

    it('does not re-publish a badge the supporter turned off', async () => {
      await seedDonor('kofi@example.com');
      const made = await link('user-1', 'kofi@example.com');
      if (!made) throw new Error('expected a link');
      await setSupporterBadgePublic(redis, 'user-1', made, false);

      expect((await link('user-1', 'kofi@example.com'))?.badgePublic).toBe(false);
      expect(await badges()).toEqual([]);
    });

    it('leaves a donor record claimed by another account alone', async () => {
      const donorId = await seedDonor('shared@example.com');
      await redis.set(supportersLinkKey(donorId), 'user-first');

      expect(await link('user-2', 'shared@example.com')).toBeNull();
      expect(await redis.get(supportersLinkKey(donorId))).toBe('user-first');
      expect(await badges()).toEqual([]);
    });

    it('falls through a contested candidate to one that is still free', async () => {
      const taken = await seedDonor('shared@example.com');
      await seedDonor('mine@example.com');
      await redis.set(supportersLinkKey(taken), 'user-first');

      const made = await link('user-2', 'shared@example.com', 'mine@example.com');
      expect(made?.donorId).toBe(deriveDonorId('mine@example.com'));
    });

    it('gives one account the record when two ask at one time', async () => {
      const donorId = await seedDonor('shared@example.com');
      const both = await Promise.all([
        link('user-1', 'shared@example.com'),
        link('user-2', 'shared@example.com'),
      ]);
      expect(both.filter((made) => made !== null)).toHaveLength(1);
      const owner = await redis.get(supportersLinkKey(donorId));
      expect(await badges()).toEqual([deriveAuthorPublicId(owner ?? '')]);
    });

    it('links no account that has no profile', async () => {
      const donorId = await seedDonor('kofi@example.com');
      expect(await link('no-such-user', 'kofi@example.com')).toBeNull();
      expect(await redis.exists(supportersLinkKey(donorId))).toBe(0);
      expect(await redis.exists(supportersUserKey('no-such-user'))).toBe(0);
      expect(await badges()).toEqual([]);
    });

    it.each(['get', 'eval'])(
      'writes nothing for an account that was deleted in front of its %s',
      async (command) => {
        const donorId = await seedDonor('kofi@example.com');
        const client = racing(command, () => deleteAccount('user-1'));
        await linkSupporterAccount(client, 'user-1', deriveDonorCandidates(['kofi@example.com']));
        expect(await redis.exists(supportersLinkKey(donorId))).toBe(0);
        expect(await redis.exists(supportersUserKey('user-1'))).toBe(0);
        expect(await badges()).toEqual([]);
      }
    );

    it('leaves nothing when the link comes after the first release of a deletion', async () => {
      const donorId = await seedDonor('kofi@example.com');
      await unlinkSupporterAccount(redis, 'user-1');
      await link('user-1', 'kofi@example.com');
      await redis.del(userProfileKey('user-1'));
      await unlinkSupporterAccount(redis, 'user-1');
      expect(await redis.exists(supportersLinkKey(donorId))).toBe(0);
      expect(await redis.exists(supportersUserKey('user-1'))).toBe(0);
      expect(await badges()).toEqual([]);
    });
  });

  describe('setSupporterBadgePublic', () => {
    it('retracts and restores the badge, persisting the choice', async () => {
      await seedDonor('kofi@example.com');
      const made = await link('user-1', 'kofi@example.com');
      if (!made) throw new Error('expected a link');

      await setSupporterBadgePublic(redis, 'user-1', made, false);
      expect((await readSupporterLink(redis, 'user-1'))?.badgePublic).toBe(false);
      expect(await badges()).toEqual([]);

      await setSupporterBadgePublic(redis, 'user-1', made, true);
      expect((await readSupporterLink(redis, 'user-1'))?.badgePublic).toBe(true);
      expect(await badges()).toHaveLength(1);
    });

    it.each([true, false])(
      'writes nothing back for an account that was deleted since the read of its link (badge %s)',
      async (badgePublic) => {
        const donorId = await seedDonor('kofi@example.com');
        const made = await link('user-1', 'kofi@example.com');
        if (!made) throw new Error('expected a link');
        await setSupporterBadgePublic(redis, 'user-1', made, !badgePublic);
        const read = await readSupporterLink(redis, 'user-1');
        if (!read) throw new Error('expected a link');

        await deleteAccount('user-1');

        expect(await setSupporterBadgePublic(redis, 'user-1', read, badgePublic)).toBeNull();
        expect(await redis.exists(supportersUserKey('user-1'))).toBe(0);
        expect(await redis.exists(supportersLinkKey(donorId))).toBe(0);
        expect(await badges()).toEqual([]);
        // No second account then shares the record with the first.
        expect((await link('user-2', 'kofi@example.com'))?.donorId).toBe(donorId);
        await signIn('user-1');
        expect(await link('user-1', 'kofi@example.com')).toBeNull();
      }
    );

    it('writes no badge over a link that names another record by now', async () => {
      await seedDonor('kofi@example.com');
      const other = await seedDonor('other@example.com');
      const made = await link('user-1', 'kofi@example.com');
      if (!made) throw new Error('expected a link');
      await deleteAccount('user-1');
      await signIn('user-1');
      await link('user-1', 'other@example.com');

      expect(await setSupporterBadgePublic(redis, 'user-1', made, false)).toBeNull();
      expect(await readSupporterLink(redis, 'user-1')).toEqual({
        donorId: other,
        badgePublic: true,
      });
      expect(await badges()).toHaveLength(1);
    });
  });

  describe('a deletion that failed after its first release', () => {
    it('keeps the badge off for the supporter who turned it off', async () => {
      const donorId = await seedDonor('kofi@example.com');
      const made = await link('user-1', 'kofi@example.com');
      if (!made) throw new Error('expected a link');
      await setSupporterBadgePublic(redis, 'user-1', made, false);

      await unlinkSupporterAccount(redis, 'user-1');
      // A later step threw, so the profile is still there, and the person signs in again.
      expect(await link('user-1', 'kofi@example.com')).toEqual({ donorId, badgePublic: false });
      expect(await badges()).toEqual([]);
    });

    it('shows no badge until the next sign-in, which brings back one that was on', async () => {
      const donorId = await seedDonor('kofi@example.com');
      await link('user-1', 'kofi@example.com');

      await unlinkSupporterAccount(redis, 'user-1');
      expect(await badges()).toEqual([]);
      expect(await link('user-1', 'kofi@example.com')).toEqual({ donorId, badgePublic: true });
      expect(await badges()).toEqual([deriveAuthorPublicId('user-1')]);
      expect(await link('user-2', 'kofi@example.com')).toBeNull();
    });

    it('leaves nothing when the repeat of the deletion goes through', async () => {
      const donorId = await seedDonor('kofi@example.com');
      await link('user-1', 'kofi@example.com');
      await unlinkSupporterAccount(redis, 'user-1');
      await link('user-1', 'kofi@example.com');

      await deleteAccount('user-1');
      expect(await redis.exists(supportersUserKey('user-1'))).toBe(0);
      expect(await redis.exists(supportersLinkKey(donorId))).toBe(0);
      expect(await badges()).toEqual([]);
    });
  });

  describe('unlinkSupporterAccount', () => {
    it('drops the binding and the badge but keeps the donor record on the wall', async () => {
      const donorId = await seedDonor('kofi@example.com', 'Jo');
      await link('user-1', 'kofi@example.com');

      await redis.del(userProfileKey('user-1'));
      await unlinkSupporterAccount(redis, 'user-1');

      expect(await readSupporterLink(redis, 'user-1')).toBeNull();
      expect(await badges()).toEqual([]);
      expect(await redis.get(supportersLinkKey(donorId))).toBeNull();
      // The wall is unchanged: deleting an account must not quietly reduce the count.
      expect(await redis.hget(supportersDonorsKey(), donorId)).toContain('Jo');
    });

    it('lets the same person re-claim their donor record after deleting the account', async () => {
      await seedDonor('kofi@example.com');
      await link('user-1', 'kofi@example.com');
      await deleteAccount('user-1');

      expect((await link('user-2', 'kofi@example.com'))?.donorId).toBe(
        deriveDonorId('kofi@example.com')
      );
    });

    it('never releases a claim held by a different account', async () => {
      const donorId = await seedDonor('shared@example.com');
      await redis.set(supportersLinkKey(donorId), 'user-first');
      await unlinkSupporterAccount(redis, 'user-2');
      expect(await redis.get(supportersLinkKey(donorId))).toBe('user-first');
    });
  });

  describe('a name that the account adds to the wall', () => {
    const join = (userId: string) =>
      writeAccountWallRecord(redis, userId, accountDonorId(userId) ?? '', '{"n":"Jo"}', true);

    it('does not take the place of a Ko-fi link that was made at the same moment', async () => {
      const kofi = await seedDonor('kofi@example.com');
      await link('user-1', 'kofi@example.com');

      expect(await join('user-1')).toBeNull();
      expect(await readSupporterLink(redis, 'user-1')).toEqual({
        donorId: kofi,
        badgePublic: true,
      });
      expect(await redis.hkeys(supportersDonorsKey())).toEqual([kofi]);
      expect(await redis.exists(supportersLinkKey(accountDonorId('user-1') ?? ''))).toBe(0);

      await deleteAccount('user-1');
      expect(await redis.exists(supportersLinkKey(kofi))).toBe(0);
      expect(await badges()).toEqual([]);
      expect((await link('user-2', 'kofi@example.com'))?.donorId).toBe(kofi);
    });
  });
});
