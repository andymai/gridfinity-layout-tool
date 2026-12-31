/**
 * A name on the wall for a Supporter with no Ko-fi record, against a real
 * Redis: the write and the deletion of an account meet in a Lua script.
 *
 * Requires REDIS_TEST_URL.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { Redis } from 'ioredis';
import {
  supportersAuthorsKey,
  supportersDonorsKey,
  supportersLinkKey,
  supportersUserKey,
  userCreditsKey,
  userProfileKey,
} from '../_lib/redisKeys.js';
import {
  accountDonorId,
  dropAccountWallRecord,
  linkSupporterAccount,
  unlinkSupporterAccount,
  writeAccountWallRecord,
} from '../_lib/supporterLink.js';
import { deriveDonorId, serializeDonorRecord, supporterDepartment } from '../_lib/supporters.js';
import { grantGift, grantDays } from '../_lib/credits/ledger.js';
import type * as Ledger from '../_lib/credits/ledger.js';
import handler from './me.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  getRedis: vi.fn(),
  readSession: vi.fn(),
  requireSession: vi.fn(),
  readSessionCookie: vi.fn(),
  supporterOf: vi.fn(),
}));

// The real ledger, behind a spy that one test makes fail.
vi.mock('../_lib/credits/ledger.js', async (original) => {
  const real = await original<typeof Ledger>();
  return { ...real, supporterOf: mocks.supporterOf };
});
vi.mock('../_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: mocks.getRedis,
  getClientIP: () => '203.0.113.1',
}));
vi.mock('../_lib/session.js', () => ({
  readSession: mocks.readSession,
  requireSession: mocks.requireSession,
  checkCsrfDefense: () => true,
}));
vi.mock('../_lib/cookies.js', () => ({ readSessionCookie: mocks.readSessionCookie }));

const USER_ID = 'user-1';

interface Answer {
  _status: number;
  _body: unknown;
}

async function handle(req: Partial<VercelRequest>): Promise<Answer> {
  const answer: Answer = { _status: 0, _body: null };
  const res = {
    status(code: number) {
      answer._status = code;
      return res;
    },
    json(body: unknown) {
      answer._body = body;
      return res;
    },
    setHeader: () => res,
    end: () => res,
  };
  await handler(
    { headers: {}, query: {}, ...req } as VercelRequest,
    res as unknown as VercelResponse
  );
  return answer;
}

describe.skipIf(!REDIS_TEST_URL)('a Supporter with no Ko-fi record (real Redis)', () => {
  let redis: Redis;
  const wall = (): Promise<Record<string, string>> => redis.hgetall(supportersDonorsKey());
  const bins = async (): Promise<number> => Object.keys(await wall()).length;
  const has = async (key: string): Promise<boolean> => (await redis.exists(key)) === 1;
  const badges = (): Promise<number> => redis.scard(supportersAuthorsKey());
  const own = (): string => accountDonorId(USER_ID) ?? '';
  const patch = (body: Record<string, unknown>) => handle({ method: 'PATCH', body });
  /**
   * Gives the handler a client that runs `before` and `after` one time, around
   * the first call of `command` whose first argument `matches`. It tells how
   * many calls matched, so a test can prove that its race ran.
   */
  const around = (
    command: string,
    matches: (first: string) => boolean,
    steps: { before?: () => Promise<unknown>; after?: () => Promise<unknown> }
  ): { readonly ran: () => number } => {
    let ran = 0;
    const racing = new Proxy(redis, {
      get(target, name, receiver) {
        const real = Reflect.get(target, name, receiver) as unknown;
        if (name !== command || typeof real !== 'function') return real;
        return async (...args: unknown[]) => {
          const run = (): unknown => (real as (...all: unknown[]) => unknown).apply(target, args);
          if (ran > 0 || !matches(String(args[0]))) return run();
          ran += 1;
          await steps.before?.();
          const result: unknown = await run();
          await steps.after?.();
          return result;
        };
      },
    });
    mocks.getRedis.mockReturnValue(racing);
    return { ran: () => ran };
  };
  const leaves = (script: string): boolean => script.includes("'HDEL'");

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });
  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
    vi.clearAllMocks();
    vi.stubEnv('AI_ECONOMY', 'v2');
    vi.stubEnv('TOKEN_SALT', 'test-salt');
    mocks.getRedis.mockReturnValue(redis);
    mocks.checkRateLimit.mockResolvedValue({ allowed: true });
    mocks.readSessionCookie.mockReturnValue('token');
    mocks.readSession.mockResolvedValue({ userId: USER_ID });
    mocks.requireSession.mockResolvedValue({ userId: USER_ID });
    const real = await vi.importActual<typeof Ledger>('../_lib/credits/ledger.js');
    mocks.supporterOf.mockImplementation(real.supporterOf);
    await redis.set(userProfileKey(USER_ID), JSON.stringify({ userId: USER_ID }));
    await grantDays(redis, { id: 'pi_test', userId: USER_ID, days: 7 });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('is on no wall until they ask, and learns that they can', async () => {
    const res = await handle({ method: 'GET' });
    expect(res._body).toEqual({
      supporter: false,
      badgePublic: false,
      name: null,
      message: null,
      canJoin: true,
    });
    expect(await bins()).toBe(0);
    expect(await has(supportersUserKey(USER_ID))).toBe(false);
  });

  it('gets a bin with the name they type, with no badge, and can take it off again', async () => {
    const res = await patch({ name: '  Robin  ' });
    expect(res._status).toBe(200);
    expect(res._body).toMatchObject({
      supporter: true,
      name: 'Robin',
      badgePublic: false,
      removable: true,
      joinedAt: expect.any(String),
      department: supporterDepartment(own()),
    });
    expect((await wall())[own()]).toContain('Robin');
    expect(await redis.get(supportersLinkKey(own()))).toBe(USER_ID);
    expect(await badges()).toBe(0);
    expect((await handle({ method: 'GET' }))._body).toMatchObject({ name: 'Robin' });
  });

  it('keeps the account out of the record: the field is a salted hash', async () => {
    await patch({ name: 'Robin' });
    expect(own()).toMatch(/^acct-[0-9a-f]{27}$/);
    expect(JSON.stringify(await wall())).not.toContain(USER_ID);
  });

  it('renames the bin, adds a message, and keeps the day it joined', async () => {
    const first = (await patch({ name: 'Robin' }))._body as { joinedAt: string };
    const res = await patch({ name: 'Robin H', message: 'Nice tool' });
    expect(res._body).toMatchObject({
      name: 'Robin H',
      message: 'Nice tool',
      joinedAt: first.joinedAt,
    });
    expect(await bins()).toBe(1);
  });

  it('takes the bin off the wall when the name is removed, and can add one again', async () => {
    await patch({ name: 'Robin', message: 'Nice tool' });
    const res = await patch({ name: '' });
    expect(res._status).toBe(200);
    expect(res._body).toMatchObject({ supporter: false, name: null, canJoin: true });
    expect(await bins()).toBe(0);
    expect(await has(supportersLinkKey(own()))).toBe(false);
    expect(await has(supportersUserKey(USER_ID))).toBe(false);
    expect((await patch({ name: 'Robin' }))._body).toMatchObject({ supporter: true });
  });

  it('gives the name the filter and the limits of a Ko-fi name', async () => {
    expect((await patch({ name: 'kys' }))._body).toMatchObject({ code: 'CONTENT_BLOCKED' });
    expect(await bins()).toBe(0);
    expect(await has(supportersUserKey(USER_ID))).toBe(false);
    const long = await patch({ name: 'Robin '.repeat(40) });
    expect((long._body as { name: string }).name).toHaveLength(32);
    await patch({ name: 'R\u200bo\u202ebin' });
    expect((await wall())[own()]).toContain('Robin');
  });

  it('makes no bin without a name', async () => {
    for (const body of [{}, { name: '' }, { name: '   ' }, { name: null }, { message: 'Hi' }]) {
      expect((await patch(body))._status).toBe(403);
    }
    expect((await patch({ name: 42 }))._status).toBe(400);
    expect(await bins()).toBe(0);
  });

  it('shows no badge for this bin, which names Ko-fi', async () => {
    await patch({ name: 'Robin' });
    const res = await patch({ badgePublic: true });
    expect(res._status).toBe(400);
    expect(await badges()).toBe(0);
  });

  it('keeps the bin after the time ends, and still lets its owner change or remove it', async () => {
    await patch({ name: 'Robin' });
    await redis.hset(userCreditsKey(USER_ID), 'passUntil', Date.now() - 1);
    expect((await handle({ method: 'GET' }))._body).toMatchObject({ supporter: true });
    expect((await patch({ name: 'Rob' }))._body).toMatchObject({ name: 'Rob' });
    const gone = await patch({ name: null });
    expect(gone._body).toMatchObject({ supporter: false });
    expect(gone._body).not.toHaveProperty('canJoin');
  });

  it('offers nothing to an account that is no Supporter', async () => {
    await redis.del(userCreditsKey(USER_ID));
    expect((await handle({ method: 'GET' }))._body).not.toHaveProperty('canJoin');
    expect((await patch({ name: 'Robin' }))._status).toBe(403);
    expect(await bins()).toBe(0);
  });

  it('offers nothing to an account whose time ended', async () => {
    await redis.hset(userCreditsKey(USER_ID), 'passUntil', Date.now() - 1);
    expect((await handle({ method: 'GET' }))._body).not.toHaveProperty('canJoin');
    expect((await patch({ name: 'Robin' }))._status).toBe(403);
    expect(await bins()).toBe(0);
  });

  it('lets the Supporter of a gift join, with no bought days', async () => {
    await redis.del(userCreditsKey(USER_ID));
    await grantGift(redis, { id: 'pi_gift', userId: USER_ID, microUsd: 0, monthly: true });
    expect((await handle({ method: 'GET' }))._body).toMatchObject({ canJoin: true });
    expect((await patch({ name: 'Robin' }))._status).toBe(200);
    expect(await bins()).toBe(1);
  });

  it('joins no second bin over a Ko-fi link that another request made meanwhile', async () => {
    const kofi = deriveDonorId('kofi@example.com') ?? '';
    await redis.hset(supportersDonorsKey(), kofi, serializeDonorRecord({ name: 'Jo' }));
    // The gift arrives, and another tab links it, after this request found no link.
    around('eval', (script) => script.includes("'HSET'"), {
      before: () => linkSupporterAccount(redis, USER_ID, [kofi]),
    });
    expect((await patch({ name: 'Robin' }))._status).toBe(409);
    expect(await wall()).toEqual({ [kofi]: expect.stringContaining('Jo') });
    expect(JSON.parse((await redis.get(supportersUserKey(USER_ID))) ?? '{}')).toEqual({ d: kofi });
    expect(await has(supportersLinkKey(own()))).toBe(false);
    expect(await badges()).toBe(1);
  });

  it('offers nothing while the server sells credits, as before', async () => {
    vi.stubEnv('AI_ECONOMY', undefined);
    expect((await handle({ method: 'GET' }))._body).toEqual({
      supporter: false,
      badgePublic: false,
      name: null,
      message: null,
    });
    expect((await patch({ name: 'Robin' }))._status).toBe(403);
    expect(mocks.supporterOf).not.toHaveBeenCalled();
    expect(await bins()).toBe(0);
  });

  it('links lazily from the stored candidates, covering support given after sign-in', async () => {
    const donorId = deriveDonorId('kofi@example.com') ?? '';
    const record = { name: 'Jo', joinedAt: '2026-01-02T03:04:05.000Z', message: 'Nice tool' };
    await redis.hset(supportersDonorsKey(), donorId, serializeDonorRecord(record));
    await redis.set(
      userProfileKey(USER_ID),
      JSON.stringify({ userId: USER_ID, donorCandidates: [donorId] })
    );
    expect((await handle({ method: 'GET' }))._body).toMatchObject({
      supporter: true,
      name: 'Jo',
      message: 'Nice tool',
      badgePublic: true,
      joinedAt: '2026-01-02T03:04:05.000Z',
    });
    // The link is persisted, so the next read costs no re-match.
    expect(await redis.get(supportersUserKey(USER_ID))).toBe(JSON.stringify({ d: donorId }));
    expect(await badges()).toBe(1);
  });

  it('prefers the Ko-fi record of the account, and marks that one as not removable', async () => {
    const donorId = deriveDonorId('kofi@example.com') ?? '';
    await redis.hset(supportersDonorsKey(), donorId, serializeDonorRecord({ name: 'Jo' }));
    await redis.set(
      userProfileKey(USER_ID),
      JSON.stringify({ userId: USER_ID, donorCandidates: [donorId] })
    );
    const res = await patch({ name: '' });
    expect(res._body).toMatchObject({ supporter: true, name: null });
    expect(res._body).not.toHaveProperty('removable');
    expect(await redis.hexists(supportersDonorsKey(), donorId)).toBe(1);
  });

  it('still answers, with no offer, when the time cannot be read', async () => {
    mocks.supporterOf.mockRejectedValue(new Error('redis down'));
    const res = await handle({ method: 'GET' });
    expect(res._status).toBe(200);
    expect(res._body).toMatchObject({ supporter: false });
    expect(res._body).not.toHaveProperty('canJoin');
  });
  it('still changes and removes the bin after the salt changed', async () => {
    await patch({ name: 'Robin' });
    const first = own();
    vi.stubEnv('TOKEN_SALT', 'another-salt');
    expect(own()).not.toBe(first);
    const renamed = await patch({ name: 'Robin H' });
    expect(renamed._status).toBe(200);
    expect(renamed._body).toMatchObject({ name: 'Robin H', removable: true });
    expect(await wall()).toEqual({ [first]: expect.stringContaining('Robin H') });
    expect((await patch({ name: '' }))._body).toMatchObject({ supporter: false });
    expect(await bins()).toBe(0);
  });

  it.each(['before', 'after'] as const)(
    'keeps the bin off the wall when a change from another tab comes %s its removal',
    async (when) => {
      await patch({ name: 'Robin' });
      const donorId = own();
      const change = () =>
        writeAccountWallRecord(redis, USER_ID, donorId, '{"n":"Robin H"}', false);
      const race = around('eval', leaves, { [when]: change });
      expect((await patch({ name: '' }))._status).toBe(200);
      expect(race.ran()).toBe(1);
      expect(await bins()).toBe(0);
      expect(await has(supportersLinkKey(donorId))).toBe(false);
      expect(await has(supportersUserKey(USER_ID))).toBe(false);
    }
  );

  describe('while the account is deleted', () => {
    /**
     * The steps of the deletion that these tests use: the binding, the profile,
     * then what the account made. `api/sync/account.ts` also unlinks again after the profile.
     */
    const unlink = () => unlinkSupporterAccount(redis, USER_ID);
    const endAccount = async (): Promise<void> => {
      await redis.del(userProfileKey(USER_ID));
      await dropAccountWallRecord(redis, USER_ID);
    };
    const nothingLeft = async (): Promise<void> => {
      expect(await bins()).toBe(0);
      expect(await has(supportersLinkKey(own()))).toBe(false);
      expect(await has(supportersUserKey(USER_ID))).toBe(false);
    };
    /** Runs `before` one time, in front of the first write of a wall record. */
    const interleave = (before: () => Promise<void>, writes = ['eval', 'hset']): void => {
      let ran = false;
      const racing = new Proxy(redis, {
        get(target, name, receiver) {
          const real = Reflect.get(target, name, receiver) as unknown;
          if (!writes.includes(String(name)) || typeof real !== 'function') return real;
          return async (...args: unknown[]) => {
            if (!ran) {
              ran = true;
              await before();
            }
            return (real as (...all: unknown[]) => unknown).apply(target, args);
          };
        },
      });
      mocks.getRedis.mockReturnValue(racing);
    };

    it('puts no name on the wall when the account went before the write', async () => {
      interleave(async () => {
        await unlink();
        await endAccount();
      });
      const res = await patch({ name: 'Robin' });
      expect(res._status).toBe(403);
      await nothingLeft();
    });

    it('takes the bin off with the release of the binding, before the profile goes', async () => {
      await patch({ name: 'Robin' });
      await unlink();
      await nothingLeft();
    });

    it('leaves no name when the account goes after the write', async () => {
      expect((await patch({ name: 'Robin' }))._status).toBe(200);
      await unlink();
      await endAccount();
      await nothingLeft();
    });

    it('leaves no name when the write comes after the binding was released', async () => {
      interleave(unlink);
      expect((await patch({ name: 'Robin' }))._status).toBe(200);
      await endAccount();
      await nothingLeft();
    });

    it('leaves a record that has no binding to no one', async () => {
      await redis.hset(supportersDonorsKey(), own(), serializeDonorRecord({ name: 'Robin' }));
      await unlink();
      await endAccount();
      await nothingLeft();
    });

    it.each(['before', 'after'] as const)(
      'brings no name back with a change that comes %s the release of the binding, also after the salt changed',
      async (when) => {
        await patch({ name: 'Robin' });
        const first = own();
        vi.stubEnv('TOKEN_SALT', 'another-salt');
        const change = () =>
          writeAccountWallRecord(redis, USER_ID, first, '{"n":"Robin H"}', false);
        const race = around('eval', leaves, { [when]: change });
        await unlinkSupporterAccount(mocks.getRedis() as Redis, USER_ID);
        expect(race.ran()).toBe(1);
        await endAccount();
        expect(await bins()).toBe(0);
        expect(await has(supportersLinkKey(first))).toBe(false);
      }
    );

    it('brings no name back with a change that was on its way', async () => {
      await patch({ name: 'Robin' });
      interleave(async () => {
        await unlink();
        await endAccount();
      });
      const res = await patch({ name: 'Robin H', message: 'Still here' });
      expect(res._status).toBe(403);
      await nothingLeft();
    });

    it('changes nothing for an account whose binding went to no one else', async () => {
      await patch({ name: 'Robin' });
      await redis.del(supportersLinkKey(own()));
      const res = await patch({ name: 'Robin H' });
      expect(res._status).toBe(403);
      expect((await wall())[own()]).toContain('"Robin"');
    });

    describe('of a Ko-fi supporter', () => {
      const donorId = (): string => deriveDonorId('kofi@example.com') ?? '';
      /** Every step of `api/sync/account.ts` that touches the wall, in front of the first write. */
      const deleteBeforeTheWrite = (): void =>
        interleave(async () => {
          await unlink();
          await redis.del(userProfileKey(USER_ID));
          await unlink();
          await dropAccountWallRecord(redis, USER_ID);
        }, ['eval', 'hset', 'set', 'sadd', 'srem']);
      const nothingOfTheAccount = async (): Promise<void> => {
        expect(await has(supportersUserKey(USER_ID))).toBe(false);
        expect(await has(supportersLinkKey(donorId()))).toBe(false);
        expect(await badges()).toBe(0);
        // The record of the payment stays, as the payment made it.
        expect(await wall()).toEqual({ [donorId()]: serializeDonorRecord({ name: 'Jo' }) });
      };

      beforeEach(async () => {
        await redis.hset(supportersDonorsKey(), donorId(), serializeDonorRecord({ name: 'Jo' }));
        expect(await linkSupporterAccount(redis, USER_ID, [donorId()])).not.toBeNull();
      });

      it.each([true, false])(
        'writes no badge back when the whole deletion ran since the read (badge %s)',
        async (badgePublic) => {
          if (badgePublic) expect((await patch({ badgePublic: false }))._status).toBe(200);
          deleteBeforeTheWrite();
          expect((await patch({ badgePublic }))._status).toBe(403);
          await nothingOfTheAccount();
        }
      );

      it('writes no name to the bin when the whole deletion ran since the read', async () => {
        deleteBeforeTheWrite();
        expect((await patch({ name: 'Robin', message: 'Late' }))._status).toBe(403);
        await nothingOfTheAccount();
      });

      it('writes no name to the bin once the profile is gone, before the link is released', async () => {
        interleave(async () => {
          await unlink();
          await redis.del(userProfileKey(USER_ID));
        });
        expect((await patch({ name: 'Robin', message: 'Late' }))._status).toBe(403);
        expect(await wall()).toEqual({ [donorId()]: serializeDonorRecord({ name: 'Jo' }) });
      });

      it('shows the badge again on request after a deletion that failed took it', async () => {
        await unlink();
        expect(await badges()).toBe(0);
        // The stored choice is still on.
        expect((await handle({ method: 'GET' }))._body).toMatchObject({ badgePublic: true });
        const res = await patch({ badgePublic: true });
        expect(res._status).toBe(200);
        expect(res._body).toMatchObject({ badgePublic: true });
        expect(await badges()).toBe(1);
      });

      it('still changes the badge and the bin while the account is there', async () => {
        const res = await patch({ badgePublic: false, name: 'Joanne' });
        expect(res._status).toBe(200);
        expect(res._body).toMatchObject({ supporter: true, badgePublic: false, name: 'Joanne' });
        expect(await badges()).toBe(0);
        expect((await patch({ badgePublic: true }))._body).toMatchObject({ badgePublic: true });
        expect(await badges()).toBe(1);
      });
    });
  });
});
