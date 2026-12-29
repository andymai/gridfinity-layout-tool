/**
 * The compare and the write of `upsertEntryIf`, and those of the tombstone
 * sweep, are Lua scripts, which a fake cannot run.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';
import {
  getEntry,
  getIndexUpdatedAt,
  RESIZE_ENTRY_LUA,
  TOMBSTONE_RETENTION_MS,
  tombstone,
  upsertEntry,
  upsertEntryIf,
} from './userIndex.js';
import { userIndexKey, userIndexUpdatedAtKey, userTombstoneSweepKey } from './redisKeys.js';
import type { IndexEntry } from './userIndex.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const ID = 'aaaaaaaaaaaa';
const LIVE: IndexEntry = { modifiedAt: 5000, sizeBytes: 10 };
const NEXT: IndexEntry = { modifiedAt: 6000, sizeBytes: 12 };

describe.skipIf(!REDIS_TEST_URL)('user index scripts (real Redis)', () => {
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

  it('writes over a malformed entry only when the caller read none', async () => {
    const layouts = userIndexKey('u1', 'layouts');
    for (const raw of ['{"modifiedAt":5000,"sizeBytes":0,"deletedAt":null}', 'not-json', '']) {
      await redis.hset(layouts, ID, raw);
      expect(await write({ ...LIVE, modifiedAt: 4000 })).toBe(false);
      expect(await redis.hget(layouts, ID)).toBe(raw);
      expect(await write(null)).toBe(true);
      expect(await getEntry(redis, 'u1', 'layouts', ID)).toEqual(NEXT);
    }
  });

  it('keeps an entry that replaces a malformed one before the write', async () => {
    const layouts = userIndexKey('u1', 'layouts');
    await redis.hset(layouts, ID, 'not-json');
    const read = redis.hget.bind(redis);
    const spy = vi.spyOn(redis, 'hget').mockImplementationOnce(async (key, field) => {
      const found = await read(key, field);
      await upsertEntry(redis, 'u1', 'layouts', ID, LIVE);
      return found;
    });
    expect(await write(null)).toBe(false);
    spy.mockRestore();
    expect(await getEntry(redis, 'u1', 'layouts', ID)).toEqual(LIVE);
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

  it('sweeps an old tombstone, but not an item that comes back meanwhile', async () => {
    const old = Date.now() - TOMBSTONE_RETENTION_MS - 1000;
    await tombstone(redis, 'u1', 'layouts', ID, old);
    await tombstone(redis, 'u1', 'layouts', 'bbbbbbbbbbbb', old);
    await redis.del(userTombstoneSweepKey('u1', 'layouts'));

    const layouts = userIndexKey('u1', 'layouts');
    const read = redis.hgetall.bind(redis);
    const spy = vi.spyOn(redis, 'hgetall').mockImplementation(async (key) => {
      const found = await read(key);
      await redis.hset(layouts, ID, JSON.stringify(LIVE));
      return found;
    });
    await upsertEntry(redis, 'u1', 'layouts', 'cccccccccccc', NEXT);
    spy.mockRestore();

    expect((await redis.hkeys(layouts)).sort()).toEqual([ID, 'cccccccccccc']);
    expect(await getEntry(redis, 'u1', 'layouts', ID)).toEqual(LIVE);
  });

  // The manifest answers 304 up to and including the time that a client has.
  it('raises the time of the index with each write, also one that lands late', async () => {
    let polled = 0;
    const read = redis.hgetall.bind(redis);
    const spy = vi.spyOn(redis, 'hgetall').mockImplementationOnce(async (key) => {
      const found = await read(key);
      await upsertEntry(redis, 'u1', 'layouts', 'faster', NEXT);
      polled = await getIndexUpdatedAt(redis, 'u1');
      return found;
    });
    await upsertEntry(redis, 'u1', 'layouts', ID, LIVE);
    spy.mockRestore();
    expect(polled).toBeGreaterThan(0);

    const late = await getIndexUpdatedAt(redis, 'u1');
    expect(late).toBeGreaterThan(polled);

    const ahead = Date.now() + 60_000;
    await redis.set(userIndexUpdatedAtKey('u1'), String(ahead));
    expect(await write(LIVE)).toBe(true);
    expect(await getIndexUpdatedAt(redis, 'u1')).toBe(ahead + 1);
  });

  it('corrects a size only while the item is as it was measured, and raises the time', async () => {
    const resize = (id: string, sizeBytes: number, modifiedAt: number): Promise<unknown> =>
      redis.eval(
        RESIZE_ENTRY_LUA,
        2,
        userIndexKey('u1', 'layouts'),
        userIndexUpdatedAtKey('u1'),
        id,
        sizeBytes,
        modifiedAt
      );
    const modifiedAt = Date.now();
    await upsertEntry(redis, 'u1', 'layouts', ID, { modifiedAt, sizeBytes: 10 });
    expect(await resize('bbbbbbbbbbbb', 44, modifiedAt)).toBe('absent');
    expect(await resize(ID, 44, modifiedAt - 1)).toBe('stale-modifiedAt');

    const ahead = Date.now() + 60_000;
    await redis.set(userIndexUpdatedAtKey('u1'), String(ahead));
    expect(await resize(ID, 44, modifiedAt)).toBe('ok');
    expect(await getEntry(redis, 'u1', 'layouts', ID)).toEqual({ modifiedAt, sizeBytes: 44 });
    expect(await getIndexUpdatedAt(redis, 'u1')).toBe(ahead + 1);

    await redis.set(userIndexUpdatedAtKey('u1'), '1');
    await resize(ID, 45, modifiedAt);
    expect(await getIndexUpdatedAt(redis, 'u1')).toBeGreaterThanOrEqual(modifiedAt);
  });

  it('gives one of many writes at the same moment the sweep, for an hour', async () => {
    const spy = vi.spyOn(redis, 'hgetall');
    await Promise.all(
      Array.from({ length: 10 }, (_, at) => upsertEntry(redis, 'u1', 'layouts', `item-${at}`, NEXT))
    );
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    expect(await redis.ttl(userTombstoneSweepKey('u1', 'layouts'))).toBeGreaterThan(3500);
  });
});
