/**
 * The view counter against a real Redis: the endpoint suite's fake answers a
 * script without running it.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Redis } from 'ioredis';
import { COMMUNITY_DEDUPE_TTL_SECONDS, communityDedupeBucket } from './communityStore.js';
import { recordCommunityView } from './communityViews.js';
import { communityDesignKey, communityViewedKey } from './redisKeys.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

// A bare `describe` that never runs reads as a pass; fail loudly in CI instead.
if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const ID = 'viewed123456';

describe.skipIf(!REDIS_TEST_URL)('recordCommunityView (real Redis)', () => {
  let redis: Redis;

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.del(
      communityDesignKey(ID),
      communityViewedKey(ID, communityDedupeBucket(Date.now()))
    );
  });

  it('counts each address once, and lets the list of addresses expire', async () => {
    await redis.hset(communityDesignKey(ID), 'status', 'live');
    await recordCommunityView(redis, ID, '203.0.113.1');
    await recordCommunityView(redis, ID, '203.0.113.1');
    await recordCommunityView(redis, ID, '203.0.113.2');

    expect(await redis.hget(communityDesignKey(ID), 'views')).toBe('2');
    const ttl = await redis.ttl(communityViewedKey(ID, communityDedupeBucket(Date.now())));
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(COMMUNITY_DEDUPE_TTL_SECONDS);
  });

  it('does not bring back the card of a design that was deleted before the count', async () => {
    await recordCommunityView(redis, ID, '203.0.113.1');
    expect(await redis.exists(communityDesignKey(ID))).toBe(0);
  });
});
