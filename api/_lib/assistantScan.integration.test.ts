/**
 * The photo list of an assistant's scan against a real Redis, where two
 * uploads can race for the last place.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Redis } from 'ioredis';
import { appendAssistantScanPhoto } from './assistantScan.js';
import { ASSISTANT_SCAN_PHOTOS, ASSISTANT_SCAN_TTL_SECONDS } from './scanSession.js';
import { scanSessionKey, scanSessionPhotosKey } from './redisKeys.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const TOKEN = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const PHOTO = { svg: '<svg viewBox="0 0 10 10"><path d="M0 0 L10 0 L10 10 Z"/></svg>' };

describe.skipIf(!REDIS_TEST_URL)('assistant scan photos (real Redis)', () => {
  let redis: Redis;

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
    await redis.set(scanSessionKey(TOKEN), '{"status":"pending","assistant":true}', 'EX', 120);
  });

  it('takes photos until the scan is full, and numbers each from 1', async () => {
    for (let i = 0; i < ASSISTANT_SCAN_PHOTOS; i++) {
      expect(await appendAssistantScanPhoto(redis, TOKEN, { ...PHOTO, seq: i })).toEqual({
        photo: i + 1,
      });
    }
    expect(await appendAssistantScanPhoto(redis, TOKEN, PHOTO)).toBe('full');
    expect(await redis.llen(scanSessionPhotosKey(TOKEN))).toBe(ASSISTANT_SCAN_PHOTOS);
  });

  it('gives the last place to one of two uploads that race for it', async () => {
    const list = scanSessionPhotosKey(TOKEN);
    await redis.rpush(list, ...Array.from({ length: ASSISTANT_SCAN_PHOTOS - 1 }, () => '{}'));

    const outcomes = await Promise.all(
      Array.from({ length: 10 }, () => appendAssistantScanPhoto(redis, TOKEN, PHOTO))
    );

    expect(outcomes.filter((outcome) => typeof outcome === 'object')).toEqual([
      { photo: ASSISTANT_SCAN_PHOTOS },
    ]);
    expect(await redis.llen(list)).toBe(ASSISTANT_SCAN_PHOTOS);
  });

  it('refuses a photo for a scan that expired, and writes nothing', async () => {
    await redis.del(scanSessionKey(TOKEN));

    expect(await appendAssistantScanPhoto(redis, TOKEN, PHOTO)).toBe('expired');
    expect(await redis.exists(scanSessionPhotosKey(TOKEN))).toBe(0);
  });

  it('ends the photos with their scan', async () => {
    await appendAssistantScanPhoto(redis, TOKEN, PHOTO);

    const scan = await redis.pttl(scanSessionKey(TOKEN));
    const photos = await redis.pttl(scanSessionPhotosKey(TOKEN));
    expect(photos).toBeLessThanOrEqual(scan);
    expect(photos).toBeGreaterThan(scan - 1000);
    expect(photos).toBeLessThan(ASSISTANT_SCAN_TTL_SECONDS * 1000);
  });
});
