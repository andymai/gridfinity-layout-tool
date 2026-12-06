import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  redis: true,
  readFails: false,
  allowed: true,
  hashes: new Map<string, Map<string, string>>(),
  profiles: new Set<string>(),
  expires: [] as [string, number][],
  limited: [] as string[],
}));

vi.mock('../rateLimit.js', () => ({
  getRedis: () =>
    mocks.redis
      ? {
          hgetall: (key: string) =>
            mocks.readFails
              ? Promise.reject(new Error('redis down'))
              : Promise.resolve(
                  Object.fromEntries(mocks.hashes.get(key) ?? new Map<string, string>())
                ),
          hdel: (key: string, ...fields: string[]) => {
            for (const field of fields) mocks.hashes.get(key)?.delete(field);
            return Promise.resolve(fields.length);
          },
          defineCommand: () => undefined,
          proposalDecide: (key: string, id: string, pendingEnd: string, decidedEnd: string) => {
            const record = mocks.hashes.get(key)?.get(id);
            if (record === undefined || !record.endsWith(pendingEnd)) return Promise.resolve(0);
            mocks.hashes.get(key)?.set(id, record.slice(0, -pendingEnd.length) + decidedEnd);
            return Promise.resolve(1);
          },
          // The script in JS. The integration test runs the script itself.
          proposalAdd: (
            key: string,
            profile: string,
            id: string,
            json: string,
            ttl: number,
            max: number,
            oldest: number
          ) => {
            if (!mocks.profiles.has(profile)) return Promise.resolve(-1);
            const hash = mocks.hashes.get(key) ?? new Map<string, string>();
            let pending = 0;
            for (const [field, value] of hash) {
              const one = JSON.parse(value) as { createdAt?: number; status?: string };
              if (typeof one.createdAt !== 'number' || one.createdAt < oldest) hash.delete(field);
              else if (one.status === 'pending') pending++;
            }
            if (pending >= max) return Promise.resolve(0);
            hash.set(id, json);
            mocks.hashes.set(key, hash);
            mocks.expires.push([key, ttl]);
            return Promise.resolve(1);
          },
        }
      : null,
  checkRateLimit: (scope: string, action: string) => {
    mocks.limited.push(`${scope} ${action}`);
    return Promise.resolve({ allowed: mocks.allowed, retryAfterSeconds: 30 });
  },
}));

import { PROPOSAL_LIMITS, describeProposal } from '../agent/index.js';
import { DECIDED_KEPT, PROPOSAL_BYTES_MAX, redisProposals } from './proposalStore.js';
import type { ProposalDraft } from './proposalStore.js';

type LayoutDraft = Extract<ProposalDraft, { kind: 'layout' }>;

const draft = (summary = 'Add a bin for nuts'): LayoutDraft => ({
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

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 1));
  mocks.redis = true;
  mocks.readFails = false;
  mocks.allowed = true;
  mocks.hashes.clear();
  mocks.profiles = new Set(['users:u1:profile', 'users:u2:profile']);
  mocks.expires = [];
  mocks.limited = [];
});
afterEach(() => vi.useRealTimers());

describe('redisProposals', () => {
  it('keeps a proposal as pending under the account, and lists the newest first', async () => {
    const first = await redisProposals.add('u1', draft('First'));
    vi.advanceTimersByTime(1000);
    const second = await redisProposals.add('u1', draft('Second'));
    if (!first.ok || !second.ok) throw new Error('not added');
    expect(first.value).toMatchObject({ status: 'pending', createdAt: Date.UTC(2026, 11, 1) });
    expect(first.value.id).not.toBe(second.value.id);
    expect(mocks.limited).toEqual(['u1 sync.write', 'u1 sync.write']);
    expect([...mocks.hashes.keys()]).toEqual(['users:u1:proposals']);
    expect(mocks.expires.at(-1)).toEqual([
      'users:u1:proposals',
      PROPOSAL_LIMITS.KEPT_DAYS * 86_400,
    ]);
    const listed = await redisProposals.list('u1');
    expect(listed?.map((one) => describeProposal(one).summary)).toEqual(['Second', 'First']);
    expect(await redisProposals.list('u2')).toEqual([]);
  });

  it('refuses one more than the most pending proposals, and writes nothing', async () => {
    for (let at = 0; at < PROPOSAL_LIMITS.PENDING_MAX; at++) {
      expect((await redisProposals.add('u1', draft())).ok).toBe(true);
    }
    const over = await redisProposals.add('u1', draft());
    expect(over).toMatchObject({ ok: false, error: { reason: 'quota' } });
    expect(mocks.hashes.get('users:u1:proposals')?.size).toBe(PROPOSAL_LIMITS.PENDING_MAX);
    expect((await redisProposals.add('u2', draft())).ok).toBe(true);
  });

  it('counts only pending proposals against the limit', async () => {
    for (let at = 0; at < PROPOSAL_LIMITS.PENDING_MAX; at++)
      await redisProposals.add('u1', draft());
    const hash = mocks.hashes.get('users:u1:proposals');
    const [id, json] = [...(hash ?? [])][0];
    hash?.set(id, JSON.stringify({ ...JSON.parse(json), status: 'declined', decidedAt: 5 }));
    expect((await redisProposals.add('u1', draft())).ok).toBe(true);
  });

  it('drops a proposal after its days, and a record that it cannot read', async () => {
    await redisProposals.add('u1', draft('Old'));
    mocks.hashes.get('users:u1:proposals')?.set('bad', '{"id":"bad"}');
    vi.advanceTimersByTime(PROPOSAL_LIMITS.KEPT_DAYS * DAY - 1000);
    await redisProposals.add('u1', draft('New'));
    expect((await redisProposals.list('u1'))?.map((one) => describeProposal(one).summary)).toEqual([
      'New',
      'Old',
    ]);
    expect(mocks.hashes.get('users:u1:proposals')?.has('bad')).toBe(false);
    vi.advanceTimersByTime(2000);
    expect((await redisProposals.list('u1'))?.map((one) => describeProposal(one).summary)).toEqual([
      'New',
    ]);
    expect(mocks.hashes.get('users:u1:proposals')?.size).toBe(1);
  });

  it.each([
    ['Redis is not there', { redis: false }, draft(), 'unavailable'],
    ['the account is gone', { profiles: new Set<string>() }, draft(), 'unavailable'],
    ['the account is over its write limit', { allowed: false }, draft(), 'rate'],
    [
      'the record is too large',
      {},
      {
        ...draft(),
        changeSet: {
          ...draft().changeSet,
          ops: Array.from({ length: 100 }, () => ({
            op: 'addBin' as const,
            layer: { id: 'layer-1' },
            x: 0,
            y: 0,
            width: 1,
            depth: 1,
            height: 3,
            label: 'x'.repeat(PROPOSAL_BYTES_MAX / 100),
          })),
        },
      },
      'invalid',
    ],
  ] as const)('writes nothing when %s', async (_name, arrange, value, reason) => {
    Object.assign(mocks, arrange);
    const added = await redisProposals.add('u1', value);
    expect(added).toMatchObject({ ok: false, error: { reason } });
    expect(mocks.hashes.size).toBe(0);
  });

  it('answers null for a list when Redis is not there', async () => {
    mocks.redis = false;
    expect(await redisProposals.list('u1')).toBeNull();
  });

  it('keeps a proposal for a bin design beside one for a layout', async () => {
    await redisProposals.add('u1', draft('Layout'));
    vi.advanceTimersByTime(1000);
    const design = await redisProposals.add('u1', {
      kind: 'design',
      name: 'Screw bin',
      designId: 'design_1_abc123',
      summary: 'Make it wider',
      set: [{ path: 'width', value: 3 }],
      pockets: [],
    });
    expect(design.ok).toBe(true);
    expect((await redisProposals.list('u1'))?.map(describeProposal)).toMatchObject([
      { kind: 'design', targetId: 'design_1_abc123', summary: 'Make it wider', changes: 1 },
      { kind: 'layout', targetId: 'aaaaaaaaaaaa', summary: 'Layout', changes: 1 },
    ]);
  });

  it('records what the maker did with a pending proposal, one time', async () => {
    const added = await redisProposals.add('u1', {
      kind: 'design',
      name: 'Screw bin',
      designId: 'design_1_abc123',
      summary: 'Ends with ,"status":"pending"}',
      set: [{ path: 'width', value: 3 }],
      pockets: [],
    });
    if (!added.ok) throw new Error(added.error.message);
    vi.advanceTimersByTime(5000);
    expect(await redisProposals.decide('u2', added.value.id, 'applied')).toMatchObject({
      ok: false,
      error: 'notPending',
    });
    expect((await redisProposals.decide('u1', added.value.id, 'applied')).ok).toBe(true);
    expect(await redisProposals.list('u1')).toEqual([
      { ...added.value, status: 'applied', decidedAt: added.value.createdAt + 5000 },
    ]);
    expect(await redisProposals.decide('u1', added.value.id, 'declined')).toMatchObject({
      ok: false,
      error: 'notPending',
    });
    expect((await redisProposals.list('u1'))?.[0].status).toBe('applied');
    mocks.redis = false;
    expect(await redisProposals.decide('u1', added.value.id, 'declined')).toMatchObject({
      ok: false,
      error: 'unavailable',
    });
  });

  it('keeps the newest decided proposals only, with each pending one', async () => {
    const over = 3;
    const ids: string[] = [];
    for (let at = 0; at < DECIDED_KEPT + over; at++) {
      const added = await redisProposals.add('u1', draft(`Set ${at}`));
      if (!added.ok) throw new Error(added.error.message);
      ids.push(added.value.id);
      vi.advanceTimersByTime(1000);
      if (at > 0)
        expect((await redisProposals.decide('u1', added.value.id, 'declined')).ok).toBe(true);
    }
    const hash = mocks.hashes.get('users:u1:proposals');
    expect(hash?.size).toBe(DECIDED_KEPT + 1);
    const listed = (await redisProposals.list('u1')) ?? [];
    expect(listed).toHaveLength(DECIDED_KEPT + 1);
    expect(listed.length).toBeLessThanOrEqual(200 - PROPOSAL_LIMITS.PENDING_MAX);
    // The oldest is pending, so it stays. The oldest decided ones go.
    expect(listed.at(-1)).toMatchObject({ id: ids[0], status: 'pending' });
    expect(hash?.has(ids[1])).toBe(false);
    expect(hash?.has(ids[over - 1])).toBe(false);
    expect(hash?.has(ids[over])).toBe(true);
  });

  it('answers that the decision is saved when the trim after it fails', async () => {
    const added = await redisProposals.add('u1', draft());
    if (!added.ok) throw new Error(added.error.message);
    mocks.readFails = true;
    expect((await redisProposals.decide('u1', added.value.id, 'applied')).ok).toBe(true);
    mocks.readFails = false;
    expect((await redisProposals.list('u1'))?.[0].status).toBe('applied');
  });
});
