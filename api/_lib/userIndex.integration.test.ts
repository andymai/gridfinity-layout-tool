/**
 * The compare and the write of `upsertEntryIf` are one Lua script, which a fake
 * cannot run.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { getEntry, getIndexUpdatedAt, tombstone, upsertEntry, upsertEntryIf } from './userIndex.js';
import { userIndexUpdatedAtKey } from './redisKeys.js';
import type { IndexEntry } from './userIndex.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const ID = 'aaaaaaaaaaaa';
const LIVE: IndexEntry = { modifiedAt: 5000, sizeBytes: 10 };
const NEXT: IndexEntry = { modifiedAt: 6000, sizeBytes: 12 };

describe.skipIf(!REDIS_TEST_URL)('upsertEntryIf (real Redis)', () => {
  let redis: Redis;
  const write = (expected: IndexEntry | null, entry: IndexEntry = NEXT): Promise<boolean> =>
    upsertEntryIf(redis, 'u1', 'layouts', ID, expected, entry);

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
  });

  it('writes over the entry that the caller read, and moves the time of the index', async () => {
    await upsertEntry(redis, 'u1', 'layouts', ID, LIVE);
    await redis.set(userIndexUpdatedAtKey('u1'), '1');
    const before = Date.now();
    expect(await write(LIVE)).toBe(true);
    expect(await getEntry(redis, 'u1', 'layouts', ID)).toEqual(NEXT);
    expect(await getIndexUpdatedAt(redis, 'u1')).toBeGreaterThanOrEqual(before);
  });

  it('writes where no entry is, only when the caller read none', async () => {
    expect(await write(LIVE)).toBe(false);
    expect(await getEntry(redis, 'u1', 'layouts', ID)).toBeNull();
    expect(await write(null)).toBe(true);
    expect(await write(null, LIVE)).toBe(false);
    expect(await getEntry(redis, 'u1', 'layouts', ID)).toEqual(NEXT);
  });

  it('writes over a tombstone only when the caller read that tombstone', async () => {
    await tombstone(redis, 'u1', 'layouts', ID, 7000);
    const deleted: IndexEntry = { modifiedAt: 7000, sizeBytes: 0, deletedAt: 7000 };
    expect(await write({ modifiedAt: 7000, sizeBytes: 0 })).toBe(false);
    expect(await write({ ...deleted, deletedAt: 6999 })).toBe(false);
    expect(await getEntry(redis, 'u1', 'layouts', ID)).toEqual(deleted);
    expect(await write(deleted)).toBe(true);
  });

  it('leaves the entry of another writer, and the time of the index', async () => {
    await upsertEntry(redis, 'u1', 'layouts', ID, { modifiedAt: 5500, sizeBytes: 11 });
    await redis.set(userIndexUpdatedAtKey('u1'), '1');
    expect(await write(LIVE)).toBe(false);
    expect(await write({ ...LIVE, deletedAt: 5000 })).toBe(false);
    expect(await getEntry(redis, 'u1', 'layouts', ID)).toEqual({ modifiedAt: 5500, sizeBytes: 11 });
    expect(await getIndexUpdatedAt(redis, 'u1')).toBe(1);
  });

  it('writes one of two writes at the same moment', async () => {
    await upsertEntry(redis, 'u1', 'layouts', ID, LIVE);
    const wrote = await Promise.all(
      Array.from({ length: 20 }, (_, at) => write(LIVE, { modifiedAt: 6000 + at, sizeBytes: 12 }))
    );
    expect(wrote.filter(Boolean)).toHaveLength(1);
  });
});
