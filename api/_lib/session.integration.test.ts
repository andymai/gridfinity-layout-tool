/**
 * The renewal of a session against a real Redis: the time to live and the
 * write that needs an existing key are the server's own work.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Redis } from 'ioredis';
import { sessionKey, userSessionsKey } from './redisKeys.js';
import {
  createSession,
  deleteSession,
  readSession,
  renewSession,
  SESSION_TTL_SECONDS,
  type SessionRecord,
} from './session.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

// A bare `describe` that never runs reads as a pass; fail loudly in CI instead.
if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const DAY = 24 * 60 * 60;
const TOKEN = 'renewal-test-token';
const USER = 'renewal-test-user';

describe.skipIf(!REDIS_TEST_URL)('renewSession (real Redis)', () => {
  let redis: Redis;

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.del(sessionKey(TOKEN), userSessionsKey(USER));
  });

  async function signedIn(daysAgo: number, endsInDays: number): Promise<SessionRecord> {
    const record: SessionRecord = {
      userId: USER,
      provider: 'google',
      createdAt: Date.now() - daysAgo * DAY * 1000,
      expiresAt: Date.now() + endsInDays * DAY * 1000,
    };
    await createSession(redis, TOKEN, record);
    await redis.expire(sessionKey(TOKEN), endsInDays * DAY);
    return record;
  }

  it.each([
    ['30 days for a session in use', 25, 5, SESSION_TTL_SECONDS],
    ['only the rest of the year', 355, 2, 10 * DAY],
  ])('gives the key %s', async (_title, daysAgo, endsInDays, seconds) => {
    const record = await signedIn(daysAgo, endsInDays);
    expect(await renewSession(redis, TOKEN, record)).toBe(true);

    const ttl = await redis.ttl(sessionKey(TOKEN));
    expect(ttl).toBeGreaterThan(seconds - 60);
    expect(ttl).toBeLessThanOrEqual(seconds);
    expect((await readSession(redis, TOKEN))?.createdAt).toBe(record.createdAt);
  });

  it('does not bring back a session that a sign-out ended', async () => {
    const record = await signedIn(25, 5);
    await deleteSession(redis, TOKEN);
    expect(await renewSession(redis, TOKEN, record)).toBe(false);
    expect(await redis.exists(sessionKey(TOKEN))).toBe(0);
  });
});
