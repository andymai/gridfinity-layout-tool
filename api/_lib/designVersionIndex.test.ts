import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import { syncItemBlobPath, userIndexKey } from './redisKeys.js';
import { getEntry, tombstone, upsertEntry } from './userIndex.js';
import type { IndexEntry } from './userIndex.js';
import { getQuotaCaps } from './quota.js';
import { createSyncRedis } from './testing/syncRedis.js';
import {
  HIDDEN_VERSION_KEEP_MS,
  checkVersionQuota,
  settleVersions,
  versionsWithDesign,
} from './designVersionIndex.js';

const blobs = new Map<string, unknown>();
const unreadable = new Set<string>();

vi.mock('./blobStore', () => ({
  getJson: vi.fn(async (path: string) => {
    if (unreadable.has(path)) throw new Error('The store did not answer');
    return blobs.get(path) ?? null;
  }),
  deleteBlob: vi.fn(async (path: string) => {
    blobs.delete(path);
  }),
}));

const USER = 'u1';
const fake = createSyncRedis();
const redis = fake as unknown as Redis;
const pathOf = (id: string): string => syncItemBlobPath(USER, 'designVersions', id);
const versionEntry = (id: string): Promise<IndexEntry | null> =>
  getEntry(redis, USER, 'designVersions', id);

function seedVersion(id: string, designId: string, { named }: { named: boolean }): void {
  const entry: IndexEntry = { modifiedAt: 1000, sizeBytes: 10, ...(named ? { designId } : {}) };
  void fake.hset(userIndexKey(USER, 'designVersions'), id, JSON.stringify(entry));
  blobs.set(pathOf(id), { designVersion: { designId }, modifiedAt: 1000, schemaVersion: 1 });
}

beforeEach(async () => {
  fake.reset();
  blobs.clear();
  unreadable.clear();
  await upsertEntry(redis, USER, 'designs', 'kept', { modifiedAt: 1, sizeBytes: 1 });
});

describe('versionsWithDesign', () => {
  const designs = {
    live: { modifiedAt: 1, sizeBytes: 1 },
    gone: { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 },
  };
  const view = (entry: IndexEntry) => versionsWithDesign({ v: entry }, designs);

  it('lists a version of a live design without the id of the design', () => {
    const entry = { modifiedAt: 2, sizeBytes: 3 };
    expect(view({ ...entry, designId: 'live' })).toEqual({ v: entry });
    expect(view(entry)).toEqual({ v: entry });
  });

  it('gives a version of a deleted design as deleted with it', () => {
    expect(view({ modifiedAt: 2, sizeBytes: 3, designId: 'gone' })).toEqual({ v: designs.gone });
  });

  it('leaves out a version that is newer than the delete of its design', () => {
    expect(view({ modifiedAt: 6000, sizeBytes: 3, designId: 'gone' })).toEqual({});
  });

  it('lists a version that came before its design', () => {
    const entry = { modifiedAt: 2, sizeBytes: 3 };
    expect(view({ ...entry, designId: 'constructor' })).toEqual({ v: entry });
  });

  it('keeps the tombstone of a version', () => {
    const entry = { modifiedAt: 7, sizeBytes: 0, deletedAt: 7 };
    expect(view(entry)).toEqual({ v: entry });
  });
});

describe('checkVersionQuota', () => {
  const { maxCount } = getQuotaCaps('designVersions');
  const fill = (designId: string, named: boolean): void => {
    for (let at = 0; at < maxCount; at++) seedVersion(`v${at}`, designId, { named });
  };
  const check = (designId: string) =>
    checkVersionQuota(redis, USER, designId, { op: 'put', sizeBytes: 10 });

  it.each([
    ['names its design', true],
    ['is from before the index named the design', false],
  ])('does not count a version of a deleted design that %s', async (_, named) => {
    fill('gone', named);
    await tombstone(redis, USER, 'designs', 'gone', Date.now());
    expect(await check('kept')).toEqual({ ok: true });
  });

  it('does not count a version whose design left no trace', async () => {
    fill('swept', false);
    expect(await check('kept')).toEqual({ ok: true });
  });

  it('counts the versions of a live design', async () => {
    fill('kept', false);
    expect(await check('kept')).toMatchObject({ ok: false, error: { reason: 'count' } });
  });

  it('takes a version that came before its design into an account full of old orphans', async () => {
    fill('swept', false);
    await settleVersions(redis, USER);
    expect(await check('new')).toEqual({ ok: true });
  });

  it('counts a version that came before its design', async () => {
    fill('kept', true);
    expect(await check('new')).toMatchObject({ ok: false, error: { reason: 'count' } });
  });

  it('limits the versions of deleted designs apart', async () => {
    fill('gone', true);
    await tombstone(redis, USER, 'designs', 'gone', Date.now());
    expect(await check('gone')).toMatchObject({ ok: false, error: { reason: 'count' } });
  });
});

describe('settleVersions', () => {
  it('names the design of each version that it can read', async () => {
    seedVersion('v1', 'kept', { named: false });
    seedVersion('v2', 'kept', { named: false });
    unreadable.add(pathOf('v2'));
    await settleVersions(redis, USER);
    expect(await versionEntry('v1')).toEqual({ modifiedAt: 1000, sizeBytes: 10, designId: 'kept' });
    expect(await versionEntry('v2')).toEqual({ modifiedAt: 1000, sizeBytes: 10 });
  });

  it('removes an old version whose design left no trace, and no version that waits', async () => {
    seedVersion('orphan', 'swept', { named: false });
    seedVersion('waiting', 'new', { named: true });
    await settleVersions(redis, USER);
    expect([...blobs.keys()]).toEqual([pathOf('waiting')]);
    const deletedAt = 999;
    expect(await versionEntry('orphan')).toEqual({
      modifiedAt: deletedAt,
      sizeBytes: 0,
      deletedAt,
    });
    expect(await versionEntry('waiting')).toMatchObject({ designId: 'new' });
  });

  it('keeps an old version whose design comes while it is read', async () => {
    seedVersion('v1', 'late', { named: false });
    const { getJson } = await import('./blobStore.js');
    vi.mocked(getJson).mockImplementationOnce(async (path) => {
      await upsertEntry(redis, USER, 'designs', 'late', { modifiedAt: 1, sizeBytes: 1 });
      return blobs.get(path) ?? null;
    });
    await settleVersions(redis, USER);
    expect(await versionEntry('v1')).toMatchObject({ designId: 'late' });
    expect(blobs.has(pathOf('v1'))).toBe(true);
  });

  it('deletes a version only when its design is long gone', async () => {
    const longAgo = Date.now() - HIDDEN_VERSION_KEEP_MS - 1000;
    seedVersion('old', 'gone', { named: false });
    seedVersion('recent', 'gone-now', { named: true });
    seedVersion('live', 'kept', { named: true });
    await tombstone(redis, USER, 'designs', 'gone', longAgo);
    await tombstone(redis, USER, 'designs', 'gone-now', Date.now());

    await settleVersions(redis, USER);

    expect([...blobs.keys()].sort()).toEqual([pathOf('live'), pathOf('recent')]);
    expect(await versionEntry('old')).toEqual({
      modifiedAt: longAgo,
      sizeBytes: 0,
      deletedAt: longAgo,
    });
  });
});
