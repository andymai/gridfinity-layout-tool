/**
 * The days in the email come from the record that the ledger's Lua scripts write.
 *
 * Requires REDIS_TEST_URL.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';
import { userProfileKey } from '../redisKeys.js';
import { deriveDonorCandidates } from '../supporterLink.js';
import { grantDays, takeBackDays } from './ledger.js';
import { emailPassBuyer } from './passEmail.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const SALE = { id: 'pi_email', userId: 'pass-email-test-user', days: 30 };
const EMAIL = 'maker@example.test';
const fetchStub = vi.fn<(url: string, init: { body: string }) => Promise<Response>>();

describe.skipIf(!REDIS_TEST_URL)('the days in the AI Pass email (real Redis)', () => {
  let redis: Redis;

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    vi.stubEnv('TOKEN_SALT', 'test-salt');
    vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
    vi.stubEnv('POSTHOG_PROJECT_SECRET_API_KEY', 'phs_test');
    vi.stubGlobal('fetch', fetchStub);
    fetchStub.mockReset().mockImplementation(async () => Response.json({ message_id: 'm1' }));
    await redis.flushdb();
    const donorCandidates = deriveDonorCandidates([EMAIL]);
    const profile = { email: EMAIL, donorCandidates, donorCandidatesVerified: true };
    await redis.set(userProfileKey(SALE.userId), JSON.stringify(profile));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('are the bought ones', async () => {
    expect(await grantDays(redis, SALE)).toBe('added');
    await emailPassBuyer(redis, SALE);
    expect(fetchStub.mock.calls[0]?.[1].body).toContain('+30 days');
  });

  it('are the ones that are left when a refund of a part arrived first', async () => {
    await takeBackDays(redis, SALE.id, 0.5);
    expect(await grantDays(redis, SALE)).toBe('added');
    await emailPassBuyer(redis, SALE);
    expect(fetchStub.mock.calls[0]?.[1].body).toContain('+15 days');
  });
});
