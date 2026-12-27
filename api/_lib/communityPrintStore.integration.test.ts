/**
 * The print scripts against a real Redis. The endpoint suites emulate them in
 * JS, which cannot show that the scripts themselves do the same.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Redis } from 'ioredis';
import {
  deleteLiveCommunityPrint,
  hideCommunityPrint,
  readCommunityPrint,
  saveCommunityPrint,
  syncCommunityPrintCount,
  withdrawCommunityPrint,
} from './communityPrintStore.js';
import type { CommunityPrintRecord } from './communityPrintStore.js';
import { REPORT_THRESHOLD } from './contentFilter.js';
import {
  communityDesignKey,
  communityPrintKey,
  communityPrintReportsKey,
  communityPrintedKey,
  communityPrintsIndexKey,
  communityPrintsKey,
  sessionKey,
} from './redisKeys.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

// A bare `describe` that never runs reads as a pass; fail loudly in CI instead.
if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

describe.skipIf(!REDIS_TEST_URL)('syncCommunityPrintCount (real Redis)', () => {
  let redis: Redis;
  const ID = 'abc123def456';

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
    await redis.zadd(communityPrintsKey(ID), 1, 'printer-1', 2, 'printer-2');
  });

  it('puts the number of prints on the card and in the sort index', async () => {
    await redis.hset(communityDesignKey(ID), { status: 'live', prints: '9' });
    await redis.zadd(communityPrintsIndexKey(), 9, ID);

    expect(await syncCommunityPrintCount(redis, ID)).toBe(2);
    expect(await redis.hgetall(communityDesignKey(ID))).toEqual({ status: 'live', prints: '2' });
    expect(await redis.zscore(communityPrintsIndexKey(), ID)).toBe('2');
  });

  it('does not put a hidden design back in the index', async () => {
    await redis.hset(communityDesignKey(ID), { status: 'hidden', prints: '0' });
    await syncCommunityPrintCount(redis, ID);
    expect(await redis.zscore(communityPrintsIndexKey(), ID)).toBeNull();
  });

  it('writes nothing for a design that is gone', async () => {
    expect(await syncCommunityPrintCount(redis, ID)).toBe(2);
    expect(await redis.exists(communityDesignKey(ID))).toBe(0);
  });

  it.each([1, 2])('leaves no card when the design goes after round trip %i', async (last) => {
    await redis.hset(communityDesignKey(ID), { status: 'live', prints: '0' });
    let trips = 0;
    const client = new Proxy(redis, {
      get(target, prop, receiver) {
        const member: unknown = Reflect.get(target, prop, receiver);
        if (typeof member !== 'function') return member;
        return (...args: unknown[]): unknown => {
          const answer: unknown = Reflect.apply(member, target, args);
          if (!(answer instanceof Promise)) return answer;
          return answer.then(async (value: unknown) => {
            if (++trips === last) await target.del(communityDesignKey(ID));
            return value;
          });
        };
      },
    });
    await syncCommunityPrintCount(client, ID);
    if (trips < last) await redis.del(communityDesignKey(ID));
    expect(await redis.exists(communityDesignKey(ID))).toBe(0);
  });
});

describe.skipIf(!REDIS_TEST_URL)('saveCommunityPrint (real Redis)', () => {
  let redis: Redis;
  const DESIGN = 'abc123def456';
  const AUTHOR = 'a'.repeat(32);
  const record: CommunityPrintRecord = {
    designId: DESIGN,
    authorPublicId: AUTHOR,
    authorName: 'Casey',
    photos: ['https://blob.example/p0.webp'],
    photoThumbs: [''],
    material: null,
    nozzleMm: null,
    layerHeightMm: 0.2,
    printMinutes: null,
    filamentGrams: null,
    printer: null,
    printerOther: '',
    fitVerdict: 'as-designed',
    note: 'snug',
    rev: 1,
    createdAt: 1000,
    updatedAt: 1000,
    status: 'live',
  };
  const account = { userId: 'user-1', sessionToken: 'tok' };
  const listed = (): Promise<string | null> => redis.zscore(communityPrintsKey(DESIGN), AUTHOR);
  const report = (accounts: number): Promise<number> =>
    redis.sadd(
      communityPrintReportsKey(DESIGN, AUTHOR),
      Array.from({ length: accounts }, (_, i) => `reporter-${i}`)
    );

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
    await redis.set(sessionKey('tok'), '{}');
  });

  it('stores a new print with its place in the list and in the index of the account', async () => {
    expect(await saveCommunityPrint(redis, record, account)).toBe('live');
    expect(await readCommunityPrint(redis, DESIGN, AUTHOR)).toEqual(record);
    expect(await listed()).toBe('1000');
    expect(await redis.smembers(communityPrintedKey('user-1'))).toEqual([DESIGN]);
  });

  it('stores an edit of a hidden print, and neither shows nor lists it again', async () => {
    await redis.hset(communityPrintKey(DESIGN, AUTHOR), { status: 'hidden' });
    expect(await saveCommunityPrint(redis, { ...record, note: 'new' }, account)).toBe('hidden');
    expect(await readCommunityPrint(redis, DESIGN, AUTHOR)).toMatchObject({
      note: 'new',
      status: 'hidden',
    });
    expect(await listed()).toBeNull();
  });

  it.each([
    [REPORT_THRESHOLD, 'hidden', null],
    [REPORT_THRESHOLD - 1, 'live', '1000'],
  ])('gives a print that %i accounts reported before the status %s', async (count, status, at) => {
    await report(count);
    expect(await saveCommunityPrint(redis, record, account)).toBe(status);
    expect(await readCommunityPrint(redis, DESIGN, AUTHOR)).toMatchObject({ status });
    expect(await listed()).toBe(at);
  });

  it('writes nothing once the session is gone', async () => {
    await redis.del(sessionKey('tok'));
    expect(await saveCommunityPrint(redis, record, account)).toBe('signed-out');
    expect(await redis.keys('*')).toEqual([]);
  });

  it('hides a live print and takes it off the list', async () => {
    await saveCommunityPrint(redis, record, account);
    expect(await hideCommunityPrint(redis, DESIGN, AUTHOR, 'spam')).toBe(true);
    expect(await redis.hgetall(communityPrintKey(DESIGN, AUTHOR))).toMatchObject({
      note: 'snug',
      status: 'hidden',
      hiddenReason: 'reports',
      hiddenReasonCategory: 'spam',
    });
    expect(await listed()).toBeNull();
  });

  it('keeps the first reason, and writes nothing for a print that is gone', async () => {
    expect(await hideCommunityPrint(redis, DESIGN, AUTHOR, 'spam')).toBe(false);
    expect(await redis.exists(communityPrintKey(DESIGN, AUTHOR))).toBe(0);

    await saveCommunityPrint(redis, record, account);
    await hideCommunityPrint(redis, DESIGN, AUTHOR, 'spam');
    expect(await hideCommunityPrint(redis, DESIGN, AUTHOR, 'inappropriate')).toBe(false);
    expect(await redis.hget(communityPrintKey(DESIGN, AUTHOR), 'hiddenReasonCategory')).toBe(
      'spam'
    );
  });

  it('withdraws a print from the public list, and writes nothing for one that is gone', async () => {
    await withdrawCommunityPrint(redis, DESIGN, AUTHOR);
    expect(await redis.exists(communityPrintKey(DESIGN, AUTHOR))).toBe(0);

    await saveCommunityPrint(redis, record, account);
    await withdrawCommunityPrint(redis, DESIGN, AUTHOR);
    expect((await readCommunityPrint(redis, DESIGN, AUTHOR))?.status).toBe('removed');
    expect(await listed()).toBeNull();
  });

  it('deletes a live print with its places, and keeps a hidden one', async () => {
    await saveCommunityPrint(redis, record, account);
    expect(await deleteLiveCommunityPrint(redis, DESIGN, AUTHOR, 'user-1')).toBe(true);
    expect(await redis.keys('community:*')).toEqual([]);

    await report(REPORT_THRESHOLD);
    await saveCommunityPrint(redis, record, account);
    expect(await deleteLiveCommunityPrint(redis, DESIGN, AUTHOR, 'user-1')).toBe(false);
    expect(await readCommunityPrint(redis, DESIGN, AUTHOR)).toMatchObject({ status: 'hidden' });
    expect(await redis.smembers(communityPrintedKey('user-1'))).toEqual([DESIGN]);
  });
});
