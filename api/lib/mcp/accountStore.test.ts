import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  redis: true,
  allowed: true,
  full: false,
  blobs: [] as { path: string; value: unknown; options: unknown }[],
  entries: [] as { userId: string; kind: string; id: string; entry: unknown }[],
  quota: [] as unknown[],
  limited: [] as string[],
}));

vi.mock('../rateLimit.js', () => ({
  getRedis: () => (mocks.redis ? {} : null),
  checkRateLimit: (scope: string, action: string) => {
    mocks.limited.push(`${scope} ${action}`);
    return Promise.resolve({ allowed: mocks.allowed, retryAfterSeconds: 30 });
  },
}));
vi.mock('../userIndex.js', () => ({
  upsertEntry: (_redis: unknown, userId: string, kind: string, id: string, entry: unknown) => {
    mocks.entries.push({ userId, kind, id, entry });
    return Promise.resolve();
  },
}));
vi.mock('../blobStore.js', () => ({
  putJson: (path: string, value: unknown, options: unknown) => {
    mocks.blobs.push({ path, value, options });
    return Promise.resolve({});
  },
}));
vi.mock('../quota.js', () => ({
  checkQuota: (_redis: unknown, userId: string, kind: string, intent: unknown) => {
    mocks.quota.push([userId, kind, intent]);
    return Promise.resolve(
      mocks.full
        ? {
            ok: false,
            error: { type: 'QUOTA_EXCEEDED', reason: 'count', current: 201, limit: 200 },
          }
        : { ok: true }
    );
  },
}));
vi.mock('../serverEvents.js', () => ({
  recordSyncCommit: () => undefined,
  withRequestMetrics: (_route: string, handler: unknown) => handler,
}));

import { planForSave, readStoredLayout } from '../agent/index.js';
import { syncStore } from './accountStore.js';

const planned = planForSave(
  {
    title: 'Bench drawer',
    grid: { width: 4, depth: 3 },
    categories: ['Screws'],
    bins: [
      { label: 'M3', width: 1, depth: 1, height: 3, category: 'Screws', count: 2 },
      { label: 'Too wide', width: 9, depth: 1, height: 3 },
    ],
  },
  { origin: 'https://example.test' }
).layout;

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

beforeEach(() => {
  mocks.redis = true;
  mocks.allowed = true;
  mocks.full = false;
  mocks.blobs = [];
  mocks.entries = [];
  mocks.quota = [];
  mocks.limited = [];
});

describe('syncStore.addLayout', () => {
  it('writes a planned layout as a new item of the account, with the server clock', async () => {
    const before = Date.now();
    const saved = await syncStore.addLayout('u1', planned);
    if (!saved.ok) throw new Error(saved.error.message);
    expect(saved.value.id).toMatch(UUID);
    expect(saved.value.modifiedAt).toBeGreaterThanOrEqual(before);
    expect(mocks.limited).toEqual(['u1 sync.write']);
    expect(mocks.blobs).toHaveLength(1);
    const [blob] = mocks.blobs;
    expect(blob.path).toBe(`users/u1/layouts/${saved.value.id}.json`);
    expect(blob.options).toBeUndefined();
    expect(blob.value).toMatchObject({ modifiedAt: saved.value.modifiedAt, schemaVersion: 5 });
    const sizeBytes = Buffer.byteLength(
      JSON.stringify({ layout: (blob.value as { layout: unknown }).layout }),
      'utf8'
    );
    expect(mocks.quota).toEqual([['u1', 'layouts', { op: 'put', sizeBytes }]]);
    expect(mocks.entries).toEqual([
      {
        userId: 'u1',
        kind: 'layouts',
        id: saved.value.id,
        entry: { modifiedAt: saved.value.modifiedAt, sizeBytes },
      },
    ]);
  });

  it('stores a layout that the account reads give back whole', async () => {
    const saved = await syncStore.addLayout('u1', planned);
    if (!saved.ok) throw new Error(saved.error.message);
    const stored = (mocks.blobs[0].value as { layout: unknown }).layout;
    const read = readStoredLayout({
      id: saved.value.id,
      modifiedAt: saved.value.modifiedAt,
      layout: stored,
    });
    expect(read.data?.layout).toMatchObject({
      name: 'Bench drawer',
      bins: [{ label: 'M3', category: 'Screws' }, { label: 'M3' }],
      stashed: [{ label: 'Too wide' }],
    });
  });

  it('gives each save its own id', async () => {
    const a = await syncStore.addLayout('u1', planned);
    const b = await syncStore.addLayout('u1', planned);
    expect(a.ok && b.ok && a.value.id !== b.value.id).toBe(true);
  });

  it.each([
    ['Redis is not there', { redis: false }, 'unavailable', planned],
    ['the account is over its write limit', { allowed: false }, 'rate', planned],
    ['the value is no layout', {}, 'invalid', { name: 'x' }],
    ['the account is full', { full: true }, 'quota', planned],
  ] as const)('writes nothing when %s', async (_name, arrange, reason, layout) => {
    Object.assign(mocks, arrange);
    const saved = await syncStore.addLayout('u1', layout);
    expect(saved).toMatchObject({ ok: false, error: { reason } });
    expect(mocks.blobs).toEqual([]);
    expect(mocks.entries).toEqual([]);
  });
});
