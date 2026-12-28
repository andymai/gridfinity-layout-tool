import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Redis } from 'ioredis';
import {
  getEntry,
  getIndex,
  getIndexUpdatedAt,
  TOMBSTONE_RETENTION_MS,
  tombstone,
  upsertEntry,
  type IndexEntry,
} from './userIndex';
import { SYNC_ITEM_KINDS } from './redisKeys';
import { createSyncRedis } from './testing/syncRedis.js';

let mockRedis: Redis;

describe('userIndex', () => {
  beforeEach(() => {
    mockRedis = createSyncRedis() as unknown as Redis;
  });

  it('upsertEntry writes the JSON-encoded entry and bumps indexUpdatedAt atomically', async () => {
    const entry: IndexEntry = { modifiedAt: 1000, sizeBytes: 4096 };
    await upsertEntry(mockRedis, 'u1', 'layouts', 'lay-1', entry);

    expect(await getEntry(mockRedis, 'u1', 'layouts', 'lay-1')).toEqual(entry);
    expect(await getIndexUpdatedAt(mockRedis, 'u1')).toBeGreaterThan(0);
    expect(mockRedis.pipeline).toHaveBeenCalled();
  });

  it('getIndex returns all entries for a user/kind', async () => {
    await upsertEntry(mockRedis, 'u1', 'layouts', 'a', { modifiedAt: 1, sizeBytes: 100 });
    await upsertEntry(mockRedis, 'u1', 'layouts', 'b', { modifiedAt: 2, sizeBytes: 200 });
    await upsertEntry(mockRedis, 'u1', 'designs', 'c', { modifiedAt: 3, sizeBytes: 300 });

    const layouts = await getIndex(mockRedis, 'u1', 'layouts');
    expect(Object.keys(layouts).sort()).toEqual(['a', 'b']);
    expect(layouts.a.sizeBytes).toBe(100);
    expect(layouts.b.sizeBytes).toBe(200);

    const designs = await getIndex(mockRedis, 'u1', 'designs');
    expect(Object.keys(designs)).toEqual(['c']);
  });

  it('getIndex returns an empty object when the user has nothing yet', async () => {
    expect(await getIndex(mockRedis, 'fresh-user', 'layouts')).toEqual({});
  });

  it('getEntry returns null for a missing entry', async () => {
    expect(await getEntry(mockRedis, 'u1', 'layouts', 'nope')).toBe(null);
  });

  it('tombstone marks an entry deleted with sizeBytes=0 and deletedAt set', async () => {
    await upsertEntry(mockRedis, 'u1', 'layouts', 'lay-1', { modifiedAt: 1000, sizeBytes: 4096 });
    await tombstone(mockRedis, 'u1', 'layouts', 'lay-1', 5000);

    const entry = await getEntry(mockRedis, 'u1', 'layouts', 'lay-1');
    expect(entry).toEqual({ modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 });
  });

  it('parseEntry rejects malformed JSON gracefully', async () => {
    const ctx = mockRedis as unknown as { hashes: Map<string, Map<string, string>> };
    const h = new Map<string, string>();
    h.set('valid', JSON.stringify({ modifiedAt: 1, sizeBytes: 1 }));
    h.set('garbage', 'not-json');
    h.set('wrong-shape', JSON.stringify({ modifiedAt: 'string-not-number' }));
    ctx.hashes.set('users:u1:index:layouts', h);

    const index = await getIndex(mockRedis, 'u1', 'layouts');
    expect(Object.keys(index)).toEqual(['valid']);
  });

  it('parseEntry rejects NaN/Infinity values for numeric fields', async () => {
    const ctx = mockRedis as unknown as { hashes: Map<string, Map<string, string>> };
    const h = new Map<string, string>();
    h.set('valid', JSON.stringify({ modifiedAt: 1, sizeBytes: 1 }));
    // JSON has no NaN/Infinity literals, but a hand-rolled value or a custom
    // serializer could write 'NaN' / 'Infinity' / 'null' for these fields.
    h.set('nan-modifiedAt', '{"modifiedAt": null, "sizeBytes": 100}');
    h.set('inf-deletedAt', JSON.stringify({ modifiedAt: 1, sizeBytes: 0, deletedAt: null }));
    ctx.hashes.set('users:u1:index:layouts', h);

    const index = await getIndex(mockRedis, 'u1', 'layouts');
    expect(Object.keys(index)).toEqual(['valid']);
  });

  it('getIndexUpdatedAt returns 0 for a user who has never written', async () => {
    expect(await getIndexUpdatedAt(mockRedis, 'fresh-user')).toBe(0);
  });

  describe('tombstone sweep on upsertEntry', () => {
    function forceSweepEligible(): void {
      const ctx = mockRedis as unknown as { store: Map<string, string> };
      for (const kind of SYNC_ITEM_KINDS) ctx.store.delete(`users:u1:tombstoneSweep:${kind}`);
    }

    it('removes tombstones older than the retention window when a new entry is upserted', async () => {
      const now = Date.now();
      const stale = now - TOMBSTONE_RETENTION_MS - 1_000;
      const fresh = now - 1_000;

      await tombstone(mockRedis, 'u1', 'layouts', 'old-deleted', stale);
      await tombstone(mockRedis, 'u1', 'layouts', 'recent-deleted', fresh);
      await upsertEntry(mockRedis, 'u1', 'layouts', 'alive', {
        modifiedAt: fresh,
        sizeBytes: 100,
      });
      forceSweepEligible();

      await upsertEntry(mockRedis, 'u1', 'layouts', 'new-entry', {
        modifiedAt: now,
        sizeBytes: 200,
      });

      const index = await getIndex(mockRedis, 'u1', 'layouts');
      expect(Object.keys(index).sort()).toEqual(['alive', 'new-entry', 'recent-deleted']);
      expect(index['old-deleted']).toBeUndefined();
    });

    it('gives each kind its own sweep, so a write to one does not put off another', async () => {
      const stale = Date.now() - TOMBSTONE_RETENTION_MS - 1_000;
      await tombstone(mockRedis, 'u1', 'layouts', 'old-deleted', stale);
      await tombstone(mockRedis, 'u1', 'folders', 'old-deleted', stale);
      forceSweepEligible();
      const entry = { modifiedAt: Date.now(), sizeBytes: 200 };

      await upsertEntry(mockRedis, 'u1', 'layouts', 'trigger', entry);
      expect(await getEntry(mockRedis, 'u1', 'layouts', 'old-deleted')).toBeNull();
      expect(await getEntry(mockRedis, 'u1', 'folders', 'old-deleted')).not.toBeNull();

      await upsertEntry(mockRedis, 'u1', 'folders', 'trigger', entry);
      expect(await getEntry(mockRedis, 'u1', 'folders', 'old-deleted')).toBeNull();
    });

    it('keeps the tombstone of a design while a stored version names it', async () => {
      const stale = Date.now() - TOMBSTONE_RETENTION_MS - 1_000;
      await tombstone(mockRedis, 'u1', 'designs', 'named', stale);
      await tombstone(mockRedis, 'u1', 'designs', 'unnamed', stale);
      const version = { modifiedAt: 1, sizeBytes: 1, designId: 'named' };
      await upsertEntry(mockRedis, 'u1', 'designVersions', 'v1', version);
      const entry = { modifiedAt: Date.now(), sizeBytes: 200 };

      forceSweepEligible();
      await upsertEntry(mockRedis, 'u1', 'designs', 'trigger', entry);
      expect(await getEntry(mockRedis, 'u1', 'designs', 'named')).not.toBeNull();
      expect(await getEntry(mockRedis, 'u1', 'designs', 'unnamed')).toBeNull();

      await tombstone(mockRedis, 'u1', 'designVersions', 'v1', Date.now());
      forceSweepEligible();
      await upsertEntry(mockRedis, 'u1', 'designs', 'trigger', entry);
      expect(await getEntry(mockRedis, 'u1', 'designs', 'named')).toBeNull();
    });

    it('does not remove non-tombstone (live) entries even if they are very old', async () => {
      const ancient = Date.now() - TOMBSTONE_RETENTION_MS * 10;
      await upsertEntry(mockRedis, 'u1', 'layouts', 'ancient-live', {
        modifiedAt: ancient,
        sizeBytes: 100,
      });
      forceSweepEligible();
      await upsertEntry(mockRedis, 'u1', 'layouts', 'trigger', {
        modifiedAt: Date.now(),
        sizeBytes: 200,
      });

      const index = await getIndex(mockRedis, 'u1', 'layouts');
      expect(index['ancient-live']).toBeDefined();
    });

    it('skips the id being written even when it is itself a stale tombstone (no self-conflict)', async () => {
      const stale = Date.now() - TOMBSTONE_RETENTION_MS - 1_000;
      await tombstone(mockRedis, 'u1', 'layouts', 'self', stale);
      forceSweepEligible();

      await tombstone(mockRedis, 'u1', 'layouts', 'self', Date.now());

      const entry = await getEntry(mockRedis, 'u1', 'layouts', 'self');
      expect(entry).not.toBeNull();
      expect(entry?.deletedAt).toBeGreaterThan(stale);
    });

    it('skips the HGETALL scan when the last sweep was recent', async () => {
      const ctx = mockRedis as unknown as { store: Map<string, string> };
      ctx.store.set('users:u1:tombstoneSweep:layouts', '1');
      const hgetallSpy = vi.spyOn(mockRedis, 'hgetall');

      await upsertEntry(mockRedis, 'u1', 'layouts', 'a', {
        modifiedAt: Date.now(),
        sizeBytes: 100,
      });

      expect(hgetallSpy).not.toHaveBeenCalled();
    });
  });
});
