/**
 * The proposal store against a real Redis: one Lua script holds its account
 * and limit rules, and a fake cannot run it.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';

const holder = vi.hoisted(() => ({ redis: null as unknown }));

vi.mock('../rateLimit.js', () => ({
  getRedis: () => holder.redis,
  checkRateLimit: () => Promise.resolve({ allowed: true, retryAfterSeconds: 0 }),
}));

import { PROPOSAL_LIMITS } from '../agent/index.js';
import { userProfileKey, userProposalsKey } from '../redisKeys.js';
import { redisProposals } from './proposalStore.js';
import type { ProposalDraft } from './proposalStore.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const draft = (summary = 'Add a layer'): ProposalDraft => ({
  kind: 'layout',
  name: 'Bench drawer',
  changeSet: {
    v: 1,
    layoutId: 'aaaaaaaaaaaa',
    baseRev: '0123456789abcdef',
    summary,
    ops: [{ op: 'addLayer', ref: 'top' }],
  },
});

const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!REDIS_TEST_URL)('the proposal store (real Redis)', () => {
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

  it('keeps a proposal for an account that is there, with the days as its expiry', async () => {
    const added = await redisProposals.add('u1', draft());
    if (!added.ok) throw new Error(added.error.message);
    expect(await redisProposals.list('u1')).toEqual([added.value]);
    const ttl = await redis.ttl(userProposalsKey('u1'));
    expect(ttl).toBeGreaterThan(PROPOSAL_LIMITS.KEPT_DAYS * 86_400 - 60);
    expect(ttl).toBeLessThanOrEqual(PROPOSAL_LIMITS.KEPT_DAYS * 86_400);
  });

  it('writes nothing for an account that is gone', async () => {
    await redis.del(userProfileKey('u1'));
    const added = await redisProposals.add('u1', draft());
    expect(added).toMatchObject({ ok: false, error: { reason: 'unavailable' } });
    expect(await redis.exists(userProposalsKey('u1'))).toBe(0);
  });

  it('holds the limit of pending proposals for calls at the same moment', async () => {
    const results = await Promise.all(
      Array.from({ length: PROPOSAL_LIMITS.PENDING_MAX + 10 }, () =>
        redisProposals.add('u1', draft())
      )
    );
    expect(results.filter((one) => one.ok)).toHaveLength(PROPOSAL_LIMITS.PENDING_MAX);
    expect(results.filter((one) => !one.ok && one.error.reason === 'quota')).toHaveLength(10);
    expect(await redis.hlen(userProposalsKey('u1'))).toBe(PROPOSAL_LIMITS.PENDING_MAX);
  });

  it('drops old and unreadable records in the write, and counts only pending ones', async () => {
    const key = userProposalsKey('u1');
    const record = (id: string, createdAt: number, status: string): string =>
      JSON.stringify({ ...draft(), id, createdAt, status });
    const now = Date.now();
    await redis.hset(
      key,
      'old',
      record('old', now - PROPOSAL_LIMITS.KEPT_DAYS * DAY - 1000, 'pending')
    );
    await redis.hset(key, 'bad', 'not json');
    for (let at = 0; at < PROPOSAL_LIMITS.PENDING_MAX; at++) {
      await redis.hset(key, `d${at}`, record(`d${at}`, now, at === 0 ? 'declined' : 'pending'));
    }
    expect((await redisProposals.add('u1', draft())).ok).toBe(true);
    expect(await redis.hexists(key, 'old')).toBe(0);
    expect(await redis.hexists(key, 'bad')).toBe(0);
    expect((await redisProposals.add('u1', draft())).ok).toBe(false);
  });

  it('decides a pending proposal one time, and keeps the record whole', async () => {
    const added = await redisProposals.add('u1', {
      kind: 'design',
      name: 'Screw bin',
      designId: 'design_1_abc123',
      summary: 'Make it wider',
      set: [{ path: 'width', value: 3 }],
      pockets: [],
    });
    if (!added.ok) throw new Error(added.error.message);
    expect((await redisProposals.decide('u2', added.value.id, 'declined')).ok).toBe(false);
    expect((await redisProposals.decide('u1', 'no-such-id', 'declined')).ok).toBe(false);
    expect((await redisProposals.decide('u1', added.value.id, 'declined')).ok).toBe(true);
    expect((await redisProposals.decide('u1', added.value.id, 'applied')).ok).toBe(false);
    const [kept] = (await redisProposals.list('u1')) ?? [];
    expect(kept).toMatchObject({ ...added.value, status: 'declined' });
    expect(kept.decidedAt).toBeGreaterThanOrEqual(added.value.createdAt);
    // A decided proposal frees its place under the limit.
    for (let at = 0; at < PROPOSAL_LIMITS.PENDING_MAX; at++) {
      expect((await redisProposals.add('u1', draft())).ok).toBe(true);
    }
  });
});
