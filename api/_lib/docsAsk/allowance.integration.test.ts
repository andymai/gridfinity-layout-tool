/**
 * The payment of calls from an allowance through the ledger's Lua scripts,
 * which a fake cannot run.
 *
 * Requires REDIS_TEST_URL.
 */

import type { VercelRequest } from '@vercel/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';
import { ALLOWANCE, USE_MICRO_USD } from '../credits/economy.js';
import { grantDays, supporterOf, takeBackDays } from '../credits/ledger.js';
import { userCreditsKey, userProfileKey } from '../redisKeys.js';
import type { RoundBudget } from './agent.js';
import { allowancePayer } from './allowance.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const mocks = vi.hoisted(() => ({ redis: null as Redis | null }));

vi.mock('../rateLimit.js', () => ({ getRedis: () => mocks.redis }));
vi.mock('../session.js', () => ({ readOptionalSession: () => Promise.resolve({ userId: USER }) }));
vi.mock('./budget.js', () => ({ paidRests: () => Promise.resolve(false) }));
vi.mock('../credits/kofiRewards.js', () => ({ claimKofiRewards: () => Promise.resolve(0) }));

const USER = 'allowance-payer-user';
const NOW = Date.parse('2027-01-10T12:00:00.000Z');
const MINUTE = 60 * 1000;

describe.skipIf(!REDIS_TEST_URL)('the payment from an allowance (real Redis)', () => {
  let redis: Redis;
  const budget: RoundBudget = {
    reserve: () => Promise.resolve(true),
    charge: () => Promise.resolve(),
    release: () => Promise.resolve(),
  };

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
    mocks.redis = redis;
  });
  afterAll(async () => {
    await redis.quit();
  });
  beforeEach(async () => {
    await redis.flushdb();
    await redis.set(userProfileKey(USER), '{}');
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    vi.stubEnv('AI_ECONOMY', 'v2');
    vi.stubEnv('TOKEN_SALT', 'salt');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('owes nothing for the calls that used all of their holds, when days are bought again', async () => {
    await grantDays(redis, { id: 'pi_1', userId: USER, days: 30 }, NOW);
    for (let call = 0; call < 10; call++) {
      const paid = await (await allowancePayer({} as VercelRequest))?.take('standard');
      await paid?.meter?.(budget).charge(USE_MICRO_USD.standard / 1_000_000);
      await paid?.settle('used');
    }
    expect(await redis.hget(userCreditsKey(USER), 'boughtHeld')).toBe('0');

    vi.setSystemTime(NOW + MINUTE);
    await takeBackDays(redis, 'pi_1', 1, NOW + MINUTE);
    await grantDays(redis, { id: 'pi_2', userId: USER, days: 30 }, NOW + 2 * MINUTE);
    await takeBackDays(redis, 'pi_2', 0.5, NOW + 3 * MINUTE);
    expect((await supporterOf(redis, USER, NOW + 3 * MINUTE))?.allowanceMicroUsd).toBe(
      ALLOWANCE.startMicroUsd / 2
    );
  });
});
