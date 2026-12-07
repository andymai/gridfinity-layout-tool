/**
 * The version store against a real Redis: one Lua script holds its account
 * rule, and the copies leave through an expiry. A fake cannot run either.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';

const holder = vi.hoisted(() => ({ redis: null as unknown }));

vi.mock('../rateLimit.js', () => ({ getRedis: () => holder.redis }));

import { userProfileKey, userVersionCopyKey, userVersionsKey } from '../redisKeys.js';
import { VERSION_LIMITS, dropAccountVersions, redisVersions } from './versionStore.js';
import type { VersionDraft } from './versionStore.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const draft: VersionDraft = {
  kind: 'design',
  itemId: 'bbbbbbbbbbbb',
  name: 'Screw bin',
  cause: 'delete',
  by: 'Desk Helper',
};
const envelope = { design: { name: 'Screw bin', params: { width: 2 } }, modifiedAt: 7 };
const SECONDS = VERSION_LIMITS.KEPT_DAYS * 86_400;

describe.skipIf(!REDIS_TEST_URL)('the version store (real Redis)', () => {
  let redis: Redis;

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
    holder.redis = redis;
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
    await redis.set(userProfileKey('u1'), '{}');
  });

  it('keeps a copy that expires with its record, and reads it back', async () => {
    const kept = await redisVersions.keep('u1', draft, envelope);
    if (!kept.ok) throw new Error(kept.error.message);
    expect(await redisVersions.list('u1')).toEqual([]);
    expect(await redisVersions.read('u1', kept.value.id)).toEqual({
      version: kept.value,
      envelope,
    });
    for (const key of [userVersionsKey('u1'), userVersionCopyKey('u1', kept.value.id)]) {
      const ttl = await redis.ttl(key);
      expect(ttl).toBeGreaterThan(SECONDS - 60);
      expect(ttl).toBeLessThanOrEqual(SECONDS);
    }
  });

  it('drops a copy and its record together', async () => {
    const kept = await redisVersions.keep('u1', draft, envelope);
    if (!kept.ok) throw new Error(kept.error.message);
    await redisVersions.drop('u1', kept.value.id);
    expect(await redisVersions.list('u1')).toEqual([]);
    expect(await redis.exists(userVersionCopyKey('u1', kept.value.id))).toBe(0);
    expect(await redis.hlen(userVersionsKey('u1'))).toBe(0);
  });

  it('confirms a copy, and brings back no record of a deleted account', async () => {
    const kept = await redisVersions.keep('u1', draft, envelope);
    if (!kept.ok) throw new Error(kept.error.message);
    await redisVersions.confirm('u1', kept.value);
    const { pending: _pending, ...confirmed } = kept.value;
    expect(await redisVersions.list('u1')).toEqual([confirmed]);

    const later = await redisVersions.keep('u1', draft, envelope);
    if (!later.ok) throw new Error(later.error.message);
    await redis.del(userProfileKey('u1'));
    await dropAccountVersions(redis, 'u1');
    await redisVersions.confirm('u1', later.value);
    expect(await redis.dbsize()).toBe(0);
  });

  it('writes nothing for an account that is gone', async () => {
    await redis.del(userProfileKey('u1'));
    const kept = await redisVersions.keep('u1', draft, envelope);
    expect(kept).toMatchObject({ ok: false, error: { reason: 'unavailable' } });
    expect(await redis.dbsize()).toBe(0);
  });

  it('holds the limit for deleted items for deletes at the same moment', async () => {
    const kept = await Promise.all(
      Array.from({ length: VERSION_LIMITS.DELETED_KEPT + 10 }, () =>
        redisVersions.keep('u1', draft, envelope)
      )
    );
    expect(kept.filter((one) => one.ok)).toHaveLength(VERSION_LIMITS.DELETED_KEPT);
    expect(kept.find((one) => !one.ok)).toMatchObject({ error: { reason: 'quota' } });
    expect(await redis.hlen(userVersionsKey('u1'))).toBe(VERSION_LIMITS.DELETED_KEPT);
    expect((await redisVersions.keep('u1', { ...draft, cause: 'change' }, envelope)).ok).toBe(true);

    const [first] = kept;
    if (!first.ok) throw new Error(first.error.message);
    await redisVersions.itemIsBack('u1', draft.itemId, Date.now());
    expect((await redisVersions.keep('u1', draft, envelope)).ok).toBe(true);
    expect(await redisVersions.read('u1', first.value.id)).toMatchObject({
      version: { restored: true },
    });
  });

  it('holds the count limit for writes at the same moment', async () => {
    const change: VersionDraft = { ...draft, cause: 'change' };
    await Promise.all(
      Array.from({ length: VERSION_LIMITS.KEPT + 10 }, async () => {
        const kept = await redisVersions.keep('u1', change, envelope);
        if (kept.ok) await redisVersions.confirm('u1', kept.value);
      })
    );
    expect(await redisVersions.list('u1')).toHaveLength(VERSION_LIMITS.KEPT);
    expect(await redis.hlen(userVersionsKey('u1'))).toBe(VERSION_LIMITS.KEPT);
    expect((await redis.keys('users:u1:assistant-version:*')).length).toBe(VERSION_LIMITS.KEPT);
  });

  it('removes each record and copy of a deleted account, and keeps no later one', async () => {
    await redisVersions.keep('u1', draft, envelope);
    await redisVersions.keep('u1', draft, envelope);
    await redis.del(userProfileKey('u1'));
    await dropAccountVersions(redis, 'u1');
    expect(await redis.dbsize()).toBe(0);
    expect((await redisVersions.keep('u1', draft, envelope)).ok).toBe(false);
    expect(await redis.dbsize()).toBe(0);
  });
});
