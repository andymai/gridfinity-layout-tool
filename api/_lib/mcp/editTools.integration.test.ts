/**
 * apply_changes from the tool call to the stores, against a real Redis: the
 * index and the kept copy are Redis data, and a fake runs none of their
 * scripts. The blob store is in memory, with the tag of each blob and the
 * conditional write of the real one.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';

interface Holder {
  redis: unknown;
  blobs: Map<string, { value: unknown; etag: string; uploadedAt: number; sizeBytes: number }>;
  /** For a put that is this old, in ms. */
  age: number;
  put(path: string, value: unknown): void;
  /** Runs one time, between the kept copy and the write. */
  beforeWrite: (() => Promise<void>) | null;
}

const holder = vi.hoisted((): Holder => {
  const blobs: Holder['blobs'] = new Map();
  let writes = 0;
  const holder: Holder = {
    redis: null,
    blobs,
    put: (path, value) => {
      // A blob is JSON, so a key with no value is not in it.
      blobs.set(path, {
        value: JSON.parse(JSON.stringify(value)),
        etag: `"e${++writes}"`,
        uploadedAt: Date.now() - holder.age,
        sizeBytes: JSON.stringify(value).length,
      });
    },
    age: 0,
    beforeWrite: null,
  };
  return holder;
});

vi.mock('../rateLimit.js', () => ({
  getRedis: () => holder.redis,
  checkRateLimit: () => Promise.resolve({ allowed: true, retryAfterSeconds: 0 }),
}));
vi.mock('../blobStore.js', () => ({
  getJson: (path: string) =>
    Promise.resolve(structuredClone(holder.blobs.get(path)?.value) ?? null),
  getJsonVersion: (path: string) =>
    Promise.resolve(structuredClone(holder.blobs.get(path)) ?? null),
  putJsonIfMatch: (path: string, value: unknown, etag: string) => {
    if (holder.blobs.get(path)?.etag !== etag) return Promise.resolve(false);
    holder.put(path, value);
    return Promise.resolve(true);
  },
  deleteBlobIfMatch: (path: string, etag: string) => {
    if (holder.blobs.get(path)?.etag !== etag) return Promise.resolve(false);
    holder.blobs.delete(path);
    return Promise.resolve(true);
  },
  headBlob: (path: string) => Promise.resolve(holder.blobs.has(path) ? {} : null),
  putJson: (path: string, value: unknown) => {
    if (holder.blobs.has(path)) return Promise.reject(new Error('This blob already exists'));
    holder.put(path, value);
    return Promise.resolve({});
  },
}));
vi.mock('../serverEvents.js', () => ({
  recordSyncCommit: () => undefined,
  withRequestMetrics: (_route: string, handler: unknown) => handler,
}));

import { resource as designs } from '../../sync/designs/[id].js';
import { resource as folders } from '../../sync/folders/[id].js';
import { resource as layouts } from '../../sync/layouts/[id].js';
import { runDesignBin } from '../agent/index.js';
import { userProfileKey } from '../redisKeys.js';
import { getEntry, tombstone, upsertEntry } from '../userIndex.js';
import { syncSource } from './accountSource.js';
import { accountStore } from './accountStore.js';
import { registerEditTools } from './editTools.js';
import { createMcpServer } from './server.js';
import { VERSION_LIMITS, redisVersions } from './versionStore.js';
import type { VersionStore } from './versionStore.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const ID = 'aaaaaaaaaaaa';
const PATH = `users/u1/layouts/${ID}.json`;
const AT = Date.UTC(2026, 10, 3);
const LAYOUT = {
  version: '1.0',
  name: 'Bench drawer',
  folderId: 'folder_1_abc',
  drawer: { width: 4, depth: 3, height: 6 },
  gridUnitMm: 42,
  heightUnitMm: 7,
  printBedSize: 256,
  layers: [{ id: 'layer-1', name: 'Layer 1', height: 3 }],
  categories: [{ id: 'cat-1', name: 'Coral', color: '#ff0000' }],
  bins: [
    {
      id: 'b1',
      layerId: 'layer-1',
      x: 0,
      y: 0,
      width: 2,
      depth: 1,
      height: 3,
      label: 'Screws',
      category: 'cat-1',
      notes: '',
    },
  ],
};
const ENVELOPE = { layout: LAYOUT, modifiedAt: AT, schemaVersion: 3 };

const addBin = (x: number, label: string) => ({
  op: 'addBin',
  ref: label.toLowerCase(),
  layer: { id: 'layer-1' },
  x,
  y: 0,
  width: 1,
  depth: 1,
  height: 3,
  label,
});
const changes = (x: number, label: string) => ({
  layoutId: ID,
  summary: `Add a bin for ${label}`,
  ops: [addBin(x, label)],
});

// The real version store, with a pause after the copy for a test to write in.
const versions: VersionStore = {
  ...redisVersions,
  keep: async (...args) => {
    const kept = await redisVersions.keep(...args);
    const pause = holder.beforeWrite;
    holder.beforeWrite = null;
    await pause?.();
    return kept;
  },
};

async function connect(): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test', undefined, true);
  registerEditTools(
    server,
    { userId: 'u1', scopes: ['library:edit'], client: 'Desk Helper' },
    accountStore(versions, null),
    syncSource
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

interface StoredEnvelope {
  layout: { name: string; folderId?: string; bins: { label: string; x: number }[] };
  modifiedAt: number;
  schemaVersion: number;
}
const storedNow = (): StoredEnvelope => holder.blobs.get(PATH)?.value as StoredEnvelope;
const labels = (): string[] => storedNow().layout.bins.map((bin) => bin.label);

describe.skipIf(!REDIS_TEST_URL)('apply_changes (real Redis)', () => {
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
    holder.blobs.clear();
    holder.beforeWrite = null;
    holder.age = 0;
    await redis.set(userProfileKey('u1'), '{}');
    holder.put(PATH, ENVELOPE);
    await upsertEntry(redis, 'u1', 'layouts', ID, { modifiedAt: AT, sizeBytes: 400 });
  });

  it('changes the stored layout, moves its index entry, and keeps the copy from before', async () => {
    const client = await connect();
    const result = await client.callTool({ name: 'apply_changes', arguments: changes(2, 'Nuts') });
    expect(result.isError).toBeFalsy();
    const { versionId } = result.structuredContent as { versionId: string };

    expect(labels()).toEqual(['Screws', 'Nuts']);
    expect(storedNow().layout.folderId).toBe('folder_1_abc');
    expect(storedNow().schemaVersion).toBe(3);
    expect(storedNow().modifiedAt).toBeGreaterThan(AT);
    const entry = await getEntry(redis, 'u1', 'layouts', ID);
    expect(entry?.modifiedAt).toBe(storedNow().modifiedAt);
    expect(entry?.deletedAt).toBeUndefined();

    const copy = await redisVersions.read('u1', versionId);
    if (copy === null || copy === 'unavailable') throw new Error('the server kept no copy');
    expect(copy.envelope).toEqual(ENVELOPE);
    expect(copy.version).toMatchObject({
      kind: 'layout',
      itemId: ID,
      name: 'Bench drawer',
      cause: 'change',
      by: 'Desk Helper',
      note: 'Add a bin for Nuts',
    });
    const listed = await client.callTool({ name: 'list_versions', arguments: {} });
    expect((listed.content as { text: string }[])[0].text).toContain(
      'Its summary of the change: "Add a bin for Nuts"'
    );
  });

  it('runs a second change on the layout as the first one left it', async () => {
    const client = await connect();
    await client.callTool({ name: 'apply_changes', arguments: changes(2, 'Nuts') });
    const second = await client.callTool({
      name: 'apply_changes',
      arguments: changes(3, 'Washers'),
    });
    expect(second.isError).toBeFalsy();
    expect(labels()).toEqual(['Screws', 'Nuts', 'Washers']);
    const kept = await redisVersions.list('u1');
    expect(kept).toHaveLength(2);
  });

  it('writes one of two changes at the same time, and keeps a copy only for a change that it made', async () => {
    const client = await connect();
    const results = await Promise.all([
      client.callTool({ name: 'apply_changes', arguments: changes(2, 'Nuts') }),
      client.callTool({ name: 'apply_changes', arguments: changes(3, 'Washers') }),
    ]);
    const done = results.filter((result) => !result.isError);
    expect(done.length).toBeGreaterThanOrEqual(1);
    // Each change that reported success is in the stored layout.
    expect(storedNow().layout.bins).toHaveLength(1 + done.length);
    expect(await redisVersions.list('u1')).toHaveLength(done.length);
  });

  const DEVICE = {
    layout: { ...LAYOUT, name: 'Bench drawer, from the phone' },
    modifiedAt: AT + 5,
    schemaVersion: 5,
  };

  it.each([
    ['its blob and its index entry', true],
    ['its blob and not yet its index entry', false],
  ])('leaves the write of a device that wrote %s during the call', async (_name, indexed) => {
    holder.beforeWrite = async () => {
      holder.put(PATH, DEVICE);
      if (indexed) {
        await upsertEntry(redis, 'u1', 'layouts', ID, { modifiedAt: AT + 5, sizeBytes: 420 });
      }
    };
    const client = await connect();
    const result = await client.callTool({ name: 'apply_changes', arguments: changes(2, 'Nuts') });
    expect(result.isError).toBe(true);
    expect(storedNow()).toEqual(DEVICE);
    expect((await getEntry(redis, 'u1', 'layouts', ID))?.modifiedAt).toBe(indexed ? AT + 5 : AT);
    expect(await redisVersions.list('u1')).toEqual([]);
  });

  it('pushes no older copy out for a change that did not happen', async () => {
    for (let at = 0; at < VERSION_LIMITS.KEPT; at++) {
      const old = await redisVersions.keep(
        'u1',
        { kind: 'layout', itemId: ID, name: String(at), cause: 'change', by: 'Desk Helper' },
        ENVELOPE
      );
      if (old.ok) await redisVersions.confirm('u1', old.value);
    }
    const ids = async () => ((await redisVersions.list('u1')) ?? []).map((one) => one.id).sort();
    const before = await ids();
    expect(before).toHaveLength(VERSION_LIMITS.KEPT);

    holder.beforeWrite = () => Promise.resolve(holder.put(PATH, DEVICE));
    const client = await connect();
    const refused = await client.callTool({ name: 'apply_changes', arguments: changes(2, 'Nuts') });
    expect(refused.isError).toBe(true);
    expect(await ids()).toEqual(before);

    holder.put(PATH, ENVELOPE);
    const results = await Promise.all([
      client.callTool({ name: 'apply_changes', arguments: changes(2, 'Nuts') }),
      client.callTool({ name: 'apply_changes', arguments: changes(3, 'Washers') }),
    ]);
    // Each change that happened took the place of one older copy.
    const done = results.filter((result) => !result.isError).length;
    const after = await ids();
    expect(after).toHaveLength(VERSION_LIMITS.KEPT);
    expect(after.filter((id) => before.includes(id))).toHaveLength(VERSION_LIMITS.KEPT - done);
  });

  it('refuses while the index entry of a device write is not there yet', async () => {
    holder.put(PATH, DEVICE);
    const client = await connect();
    const result = await client.callTool({ name: 'apply_changes', arguments: changes(2, 'Nuts') });
    expect(result.isError).toBe(true);
    expect(storedNow()).toEqual(DEVICE);
  });

  it('takes up a blob that is ahead of its index entry with no writer left, then changes it', async () => {
    holder.age = 61_000;
    holder.put(PATH, DEVICE);
    holder.age = 0;
    const client = await connect();
    const result = await client.callTool({ name: 'apply_changes', arguments: changes(2, 'Nuts') });
    expect(result.isError).toBeFalsy();
    expect(labels()).toEqual(['Screws', 'Nuts']);
    expect(storedNow().layout.name).toBe('Bench drawer, from the phone');
    expect(await getEntry(redis, 'u1', 'layouts', ID)).toMatchObject({
      modifiedAt: storedNow().modifiedAt,
    });
    const [copy] = (await redisVersions.list('u1')) ?? [];
    expect(await redisVersions.read('u1', copy.id)).toMatchObject({ envelope: DEVICE });
  });

  it('changes nothing in the layout of a deleted account', async () => {
    await redis.del(userProfileKey('u1'));
    const client = await connect();
    const result = await client.callTool({ name: 'apply_changes', arguments: changes(2, 'Nuts') });
    expect(result.isError).toBe(true);
    expect(storedNow()).toEqual(ENVELOPE);
    expect(await redisVersions.list('u1')).toEqual([]);
  });

  describe('restore_version', () => {
    interface Listed {
      versions: { versionId: string; cause: string; targetId: string }[];
    }
    const listed = async (client: Client): Promise<Listed['versions']> => {
      const result = await client.callTool({ name: 'list_versions', arguments: {} });
      return (result.structuredContent as Listed).versions;
    };
    const asStored = (layout: unknown): unknown => {
      const built = layouts.buildPut(layout, 1, ID, { schemaVersion: 3 });
      if (!built.ok) throw new Error(built.error);
      return built.envelope.layout;
    };

    it('puts the layout back as it was before a change, and a second restore brings the change back', async () => {
      const client = await connect();
      const changed = await client.callTool({
        name: 'apply_changes',
        arguments: changes(2, 'Nuts'),
      });
      const before = (changed.structuredContent as { versionId: string }).versionId;
      const afterChange = structuredClone(storedNow());
      expect(await listed(client)).toEqual([
        expect.objectContaining({ versionId: before, cause: 'change', targetId: ID }),
      ]);

      const restored = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: before },
      });
      expect(restored.isError).toBeFalsy();
      expect(storedNow().layout).toEqual(asStored(LAYOUT));
      expect(storedNow().schemaVersion).toBe(3);
      expect(storedNow().modifiedAt).toBeGreaterThan(afterChange.modifiedAt);
      const entry = await getEntry(redis, 'u1', 'layouts', ID);
      expect(entry?.modifiedAt).toBe(storedNow().modifiedAt);

      const undo = (restored.structuredContent as { versionId: string }).versionId;
      expect((await listed(client)).map((one) => [one.versionId, one.cause])).toEqual([
        [undo, 'restore'],
        [before, 'change'],
      ]);

      const again = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: undo },
      });
      expect(again.isError).toBeFalsy();
      expect(storedNow().layout).toEqual(afterChange.layout);
      expect(await listed(client)).toHaveLength(3);
    });

    it('writes nothing for a layout that is as the version has it', async () => {
      const client = await connect();
      const changed = await client.callTool({
        name: 'apply_changes',
        arguments: changes(2, 'Nuts'),
      });
      const before = (changed.structuredContent as { versionId: string }).versionId;
      await client.callTool({ name: 'restore_version', arguments: { versionId: before } });
      const stored = structuredClone(storedNow());
      const copies = await listed(client);

      const same = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: before },
      });
      expect(same.isError).toBe(true);
      expect(storedNow()).toEqual(stored);
      expect(await listed(client)).toEqual(copies);
    });

    it('refuses when a device wrote during the restore, and keeps no copy for it', async () => {
      const client = await connect();
      const changed = await client.callTool({
        name: 'apply_changes',
        arguments: changes(2, 'Nuts'),
      });
      const before = (changed.structuredContent as { versionId: string }).versionId;
      const device = { ...ENVELOPE, layout: { ...LAYOUT, name: 'From the phone' } };
      holder.beforeWrite = () => Promise.resolve(holder.put(PATH, device));

      const refused = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: before },
      });
      expect(refused.isError).toBe(true);
      expect(storedNow().layout.name).toBe('From the phone');
      expect((await listed(client)).map((one) => one.versionId)).toEqual([before]);
    });

    it('lists the limit of versions while one more write is in progress', async () => {
      const draft = { kind: 'layout', itemId: ID, cause: 'change', by: 'Desk Helper' } as const;
      for (let at = 0; at < VERSION_LIMITS.KEPT; at++) {
        const old = await redisVersions.keep('u1', { ...draft, name: String(at) }, ENVELOPE);
        if (old.ok) await redisVersions.confirm('u1', old.value);
      }
      const running = await redisVersions.keep('u1', { ...draft, name: 'running' }, ENVELOPE);
      if (!running.ok) throw new Error(running.error.message);

      const client = await connect();
      const result = await client.callTool({ name: 'list_versions', arguments: {} });
      expect(result.isError).toBeFalsy();
      const ids = (result.structuredContent as Listed).versions.map((one) => one.versionId);
      expect(ids).toHaveLength(VERSION_LIMITS.KEPT);
      expect(ids).not.toContain(running.value.id);
    });

    it('restores no version of another account', async () => {
      const client = await connect();
      await redis.set(userProfileKey('u2'), '{}');
      const foreign = await redisVersions.keep(
        'u2',
        { kind: 'layout', itemId: ID, name: 'Theirs', cause: 'change', by: 'Desk Helper' },
        { layout: { ...LAYOUT, name: 'Theirs' }, modifiedAt: AT, schemaVersion: 3 }
      );
      if (!foreign.ok) throw new Error(foreign.error.message);
      const refused = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: foreign.value.id },
      });
      expect(refused.isError).toBe(true);
      expect(storedNow().layout.name).toBe('Bench drawer');
    });
  });

  describe('delete_layout', () => {
    const versionOf = (result: { structuredContent?: unknown }): string =>
      (result.structuredContent as { versionId: string }).versionId;
    const remove = (client: Client) =>
      client.callTool({ name: 'delete_layout', arguments: { layoutId: ID } });
    const asStored = (layout: unknown): unknown => {
      const built = layouts.buildPut(layout, 1, ID, { schemaVersion: 3 });
      if (!built.ok) throw new Error(built.error);
      return JSON.parse(JSON.stringify(built.envelope.layout)) as unknown;
    };
    const OTHER = 'bbbbbbbbbbbb';

    beforeEach(async () => {
      await upsertEntry(redis, 'u1', 'layouts', OTHER, { modifiedAt: AT, sizeBytes: 400 });
    });

    it('refuses the only layout of the account', async () => {
      await tombstone(redis, 'u1', 'layouts', OTHER, AT + 1);
      const client = await connect();
      const refused = await remove(client);
      expect(refused.isError).toBe(true);
      expect((refused.content as { text: string }[])[0].text).toBe(
        'Nothing changed. This is the only layout in the account, and the app keeps one at least.'
      );
      expect(holder.blobs.has(PATH)).toBe(true);
      expect(await redis.hlen('users:u1:assistant-versions')).toBe(0);
    });

    it('deletes the layout as a device does, and a restore of its version brings it back whole', async () => {
      const client = await connect();
      const deleted = await remove(client);
      expect(deleted.isError).toBeFalsy();
      expect(holder.blobs.has(PATH)).toBe(false);
      const gone = await getEntry(redis, 'u1', 'layouts', ID);
      expect(gone?.deletedAt).toBeGreaterThan(AT);
      expect(gone).toEqual({
        modifiedAt: gone?.deletedAt,
        sizeBytes: 0,
        deletedAt: gone?.deletedAt,
      });

      const listed = await client.callTool({ name: 'list_versions', arguments: {} });
      expect((listed.content as { text: string }[])[0].text).toContain(
        `- ${versionOf(deleted)}: layout "Bench drawer" (id ${ID}), as it was before "Desk Helper" deleted it on `
      );
      expect((await remove(client)).isError).toBe(true);

      const restored = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(deleted) },
      });
      expect(restored.isError).toBeFalsy();
      expect(restored.structuredContent).toEqual({
        kind: 'layout',
        targetId: ID,
        name: 'Bench drawer',
      });
      expect(storedNow().layout).toEqual(asStored(LAYOUT));
      expect(storedNow().schemaVersion).toBe(ENVELOPE.schemaVersion);
      const back = await getEntry(redis, 'u1', 'layouts', ID);
      expect(back?.deletedAt).toBeUndefined();
      expect(back?.modifiedAt).toBe(storedNow().modifiedAt);
      expect(back?.modifiedAt).toBeGreaterThan(gone?.deletedAt ?? 0);
      expect(await redisVersions.list('u1')).toHaveLength(1);

      const again = await remove(client);
      expect(again.isError).toBeFalsy();
      expect(await redisVersions.list('u1')).toHaveLength(2);
    });

    it('deletes nothing when a device wrote during the call, and keeps no copy for it', async () => {
      const client = await connect();
      const device = {
        ...ENVELOPE,
        layout: { ...LAYOUT, name: 'From a device' },
        modifiedAt: AT + 60_000,
      };
      holder.beforeWrite = () => Promise.resolve(holder.put(PATH, device));
      const deleted = await remove(client);
      expect(deleted.isError).toBe(true);
      expect((deleted.content as { text: string }[])[0].text).toBe(
        'Nothing changed. The layout changed during this call. Call the tool again.'
      );
      expect(storedNow().layout.name).toBe('From a device');
      expect((await getEntry(redis, 'u1', 'layouts', ID))?.deletedAt).toBeUndefined();
      expect(await redis.hlen('users:u1:assistant-versions')).toBe(0);
    });

    it('deletes nothing when the server has no room for the copy of one more deleted item', async () => {
      for (let at = 0; at < VERSION_LIMITS.DELETED_KEPT; at++) {
        const kept = await redisVersions.keep(
          'u1',
          {
            kind: 'layout',
            itemId: `b${String(at).padStart(11, '0')}`,
            name: 'Old',
            cause: 'delete',
            by: 'Desk Helper',
          },
          ENVELOPE
        );
        if (!kept.ok) throw new Error(kept.error.message);
        await redisVersions.confirm('u1', kept.value);
      }
      const deleted = await remove(await connect());
      expect(deleted.isError).toBe(true);
      expect((deleted.content as { text: string }[])[0].text).toBe(
        'Nothing changed. The server keeps the copies of 25 deleted items at most, each for 30 days, and it has no room for one more now. The maker can delete the item in the app.'
      );
      expect(storedNow().layout.name).toBe('Bench drawer');
      expect((await getEntry(redis, 'u1', 'layouts', ID))?.deletedAt).toBeUndefined();
    });

    it('brings back a layout that a device deleted, as an older version has it', async () => {
      const client = await connect();
      const renamed = await client.callTool({
        name: 'rename_item',
        arguments: { kind: 'layout', id: ID, name: 'Garage drawer' },
      });
      const deletedAt = storedNow().modifiedAt + 5;
      holder.blobs.delete(PATH);
      await tombstone(redis, 'u1', 'layouts', ID, deletedAt);

      const restored = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(renamed) },
      });
      expect(restored.isError).toBeFalsy();
      expect((restored.content as { text: string }[])[0].text).toContain(
        'Brought back deleted layout "Bench drawer" from version '
      );
      expect(storedNow().layout.name).toBe('Bench drawer');
      expect((await getEntry(redis, 'u1', 'layouts', ID))?.deletedAt).toBeUndefined();
    });

    it('deletes no layout of another account that has the same id', async () => {
      const theirs = `users/u2/layouts/${ID}.json`;
      holder.put(theirs, ENVELOPE);
      await upsertEntry(redis, 'u2', 'layouts', ID, { modifiedAt: AT, sizeBytes: 400 });
      const client = await connect();
      expect((await remove(client)).isError).toBeFalsy();
      expect(holder.blobs.has(PATH)).toBe(false);
      expect(holder.blobs.has(theirs)).toBe(true);
      expect((await getEntry(redis, 'u2', 'layouts', ID))?.deletedAt).toBeUndefined();
    });

    it('brings back a layout whose delete removed the blob and did not reach the index', async () => {
      const client = await connect();
      const deleted = await remove(client);
      await upsertEntry(redis, 'u1', 'layouts', ID, { modifiedAt: AT, sizeBytes: 400 });

      const restored = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(deleted) },
      });
      expect(restored.isError).toBeFalsy();
      expect(storedNow().layout).toEqual(asStored(LAYOUT));
      const back = await getEntry(redis, 'u1', 'layouts', ID);
      expect(back?.deletedAt).toBeUndefined();
      expect(back?.modifiedAt).toBe(storedNow().modifiedAt);
    });

    it('brings such a layout back in a full account, because its entry counts already', async () => {
      const client = await connect();
      const deleted = await remove(client);
      await upsertEntry(redis, 'u1', 'layouts', ID, { modifiedAt: AT, sizeBytes: 400 });
      for (let at = 0; at < 98; at++) {
        await upsertEntry(redis, 'u1', 'layouts', `c${String(at).padStart(11, '0')}`, {
          modifiedAt: AT,
          sizeBytes: 400,
        });
      }

      const restored = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(deleted) },
      });
      expect(restored.isError).toBeFalsy();
      expect((await getEntry(redis, 'u1', 'layouts', ID))?.deletedAt).toBeUndefined();

      const second = await remove(client);
      await upsertEntry(redis, 'u1', 'layouts', 'd00000000000', { modifiedAt: AT, sizeBytes: 400 });
      const refused = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(second) },
      });
      expect(refused.isError).toBe(true);
      expect((refused.content as { text: string }[])[0].text).toContain('The account is full');
    });

    it('lists a layout whose restore wrote the blob and did not reach the index', async () => {
      const client = await connect();
      const deleted = await remove(client);
      const tombstoned = await getEntry(redis, 'u1', 'layouts', ID);
      const at = (tombstoned?.modifiedAt ?? 0) + 1;
      holder.age = 61_000;
      holder.put(PATH, { ...ENVELOPE, modifiedAt: at });

      const first = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(deleted) },
      });
      expect(first.isError).toBe(true);
      const listed = await getEntry(redis, 'u1', 'layouts', ID);
      expect(listed?.deletedAt).toBeUndefined();
      expect(listed?.modifiedAt).toBe(at);

      const read = await client.callTool({ name: 'delete_layout', arguments: { layoutId: ID } });
      expect(read.isError).toBeFalsy();
    });

    it('brings nothing back over a blob that a device put there', async () => {
      const client = await connect();
      const deleted = await remove(client);
      holder.put(PATH, { ...ENVELOPE, modifiedAt: Date.now() + 1000 });
      const restored = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(deleted) },
      });
      expect(restored.isError).toBe(true);
      expect((await getEntry(redis, 'u1', 'layouts', ID))?.deletedAt).toBeDefined();
    });
  });

  describe('move_layout', () => {
    const BENCH = 'folder_2_bench';
    const move = (folderId: string | null) => ({
      name: 'move_layout',
      arguments: { layoutId: ID, folderId },
    });
    const putFolder = async (id: string, name: string, parentId: string | null): Promise<void> => {
      const built = folders.buildPut({ name, parentId, createdAt: 1 }, AT, id, {
        schemaVersion: 2,
      });
      if (!built.ok) throw new Error(built.error);
      holder.put(`users/u1/folders/${id}.json`, built.envelope);
      await upsertEntry(redis, 'u1', 'folders', id, { modifiedAt: AT, sizeBytes: built.sizeBytes });
    };

    beforeEach(async () => {
      await putFolder(LAYOUT.folderId, 'Garage', null);
      await putFolder(BENCH, 'Bench', LAYOUT.folderId);
    });

    it('changes only the folder of the stored layout, and a restore puts it back', async () => {
      const client = await connect();
      const before = structuredClone(storedNow());
      const moved = await client.callTool(move(BENCH));
      expect(moved.isError).toBeFalsy();
      expect(moved.structuredContent).toMatchObject({
        folder: { id: BENCH, path: ['Garage', 'Bench'] },
      });
      expect(storedNow().layout).toEqual({ ...before.layout, folderId: BENCH });
      expect(storedNow().schemaVersion).toBe(before.schemaVersion);
      const entry = await getEntry(redis, 'u1', 'layouts', ID);
      expect(entry?.modifiedAt).toBe(storedNow().modifiedAt);
      expect(storedNow().modifiedAt).toBeGreaterThan(AT);

      const { versionId } = moved.structuredContent as { versionId: string };
      const back = await client.callTool({ name: 'restore_version', arguments: { versionId } });
      expect(back.isError).toBeFalsy();
      expect(storedNow().layout).toEqual(before.layout);
    });

    it('takes the folder away for the top level', async () => {
      const client = await connect();
      const before = structuredClone(storedNow());
      const moved = await client.callTool(move(null));
      expect(moved.isError).toBeFalsy();
      const { folderId: _was, ...atTop } = before.layout;
      expect(storedNow().layout).toEqual(atTop);
      expect(await redisVersions.list('u1')).toHaveLength(1);
    });

    it('refuses a folder that a device deleted, and writes nothing', async () => {
      await tombstone(redis, 'u1', 'folders', BENCH, AT + 5);
      const client = await connect();
      const moved = await client.callTool(move(BENCH));
      expect(moved.isError).toBe(true);
      expect(storedNow().modifiedAt).toBe(AT);
      expect(await redisVersions.list('u1')).toEqual([]);
    });
  });

  describe('rename_item and tag_design', () => {
    const DESIGN_ID = 'design_1765000000000_abc123';
    const DESIGN_PATH = `users/u1/designs/${DESIGN_ID}.json`;
    interface StoredDesignEnvelope {
      design: { name: string; tags: string[]; params: Record<string, unknown> };
      modifiedAt: number;
      schemaVersion: number;
    }
    const designNow = (): StoredDesignEnvelope =>
      holder.blobs.get(DESIGN_PATH)?.value as StoredDesignEnvelope;
    const built = async (width: number, modifiedAt: number) => {
      const run = await runDesignBin(
        { name: 'Screw bin', set: [{ path: 'width', value: width }] },
        { origin: 'https://example.test' }
      );
      if (run.design === undefined) throw new Error(run.content);
      const put = designs.buildPut(
        { name: 'Screw bin', params: run.design.params, tags: ['M3'] },
        modifiedAt,
        DESIGN_ID,
        { schemaVersion: 2 }
      );
      if (!put.ok) throw new Error(put.error);
      return put;
    };
    const versionOf = (result: { structuredContent?: unknown }): string =>
      (result.structuredContent as { versionId: string }).versionId;

    beforeEach(async () => {
      const put = await built(2, AT);
      holder.put(DESIGN_PATH, put.envelope);
      await upsertEntry(redis, 'u1', 'designs', DESIGN_ID, {
        modifiedAt: AT,
        sizeBytes: put.sizeBytes,
      });
    });

    it('renames a layout and changes nothing else, and a restore gives the name back', async () => {
      const client = await connect();
      const before = structuredClone(storedNow());
      const renamed = await client.callTool({
        name: 'rename_item',
        arguments: { kind: 'layout', id: ID, name: 'Garage drawer' },
      });
      expect(renamed.isError).toBeFalsy();
      expect(storedNow().layout).toEqual({ ...before.layout, name: 'Garage drawer' });
      expect(storedNow().schemaVersion).toBe(before.schemaVersion);
      const entry = await getEntry(redis, 'u1', 'layouts', ID);
      expect(entry?.modifiedAt).toBe(storedNow().modifiedAt);

      const copy = await redisVersions.read('u1', versionOf(renamed));
      if (copy === null || copy === 'unavailable') throw new Error('the server kept no copy');
      expect(copy.version).toMatchObject({ kind: 'layout', name: 'Bench drawer', cause: 'change' });

      await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(renamed) },
      });
      expect(storedNow().layout.name).toBe('Bench drawer');
    });

    it('renames and tags a bin design, and leaves its settings as they are', async () => {
      const client = await connect();
      const before = structuredClone(designNow());
      const renamed = await client.callTool({
        name: 'rename_item',
        arguments: { kind: 'design', id: DESIGN_ID, name: 'M3 screw bin' },
      });
      const tagged = await client.callTool({
        name: 'tag_design',
        arguments: { designId: DESIGN_ID, add: ['Bolts', 'bolts'] },
      });
      expect(renamed.isError).toBeFalsy();
      expect(tagged.isError).toBeFalsy();

      expect(designNow().design).toEqual({
        ...before.design,
        name: 'M3 screw bin',
        tags: ['M3', 'Bolts'],
      });
      expect(designNow().schemaVersion).toBe(2);
      const entry = await getEntry(redis, 'u1', 'designs', DESIGN_ID);
      expect(entry?.modifiedAt).toBe(designNow().modifiedAt);
      expect(entry?.deletedAt).toBeUndefined();

      const listed = await client.callTool({
        name: 'list_versions',
        arguments: { targetId: DESIGN_ID },
      });
      expect(
        (listed.structuredContent as { versions: { kind: string; name: string }[] }).versions
      ).toEqual([
        expect.objectContaining({ kind: 'design', name: 'M3 screw bin' }),
        expect.objectContaining({ kind: 'design', name: 'Screw bin' }),
      ]);

      const restored = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(renamed) },
      });
      expect(restored.isError).toBeFalsy();
      expect(designNow().design).toEqual(before.design);
    });

    it('restores no bin design whose settings a device changed after the version', async () => {
      const client = await connect();
      const renamed = await client.callTool({
        name: 'rename_item',
        arguments: { kind: 'design', id: DESIGN_ID, name: 'M3 screw bin' },
      });
      const at = designNow().modifiedAt + 1000;
      const wider = await built(3, at);
      holder.put(DESIGN_PATH, wider.envelope);
      await upsertEntry(redis, 'u1', 'designs', DESIGN_ID, {
        modifiedAt: at,
        sizeBytes: wider.sizeBytes,
      });

      const refused = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(renamed) },
      });
      expect(refused.isError).toBe(true);
      expect(designNow().design.params.width).toBe(3);
      expect(designNow().modifiedAt).toBe(at);
      expect(await redisVersions.list('u1')).toHaveLength(1);
    });

    it('restores a rename of a design that the store held as the bare settings of an old app', async () => {
      const { params } = designNow().design;
      const at = AT + 1000;
      holder.put(DESIGN_PATH, { design: params, modifiedAt: at, schemaVersion: 1 });
      await upsertEntry(redis, 'u1', 'designs', DESIGN_ID, { modifiedAt: at, sizeBytes: 900 });

      const client = await connect();
      const renamed = await client.callTool({
        name: 'rename_item',
        arguments: { kind: 'design', id: DESIGN_ID, name: 'Old bin' },
      });
      expect(renamed.isError).toBeFalsy();
      expect(designNow().design).toEqual({ name: 'Old bin', params, tags: [] });

      const restored = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(renamed) },
      });
      expect(restored.isError).toBeFalsy();
      expect(designNow().design).toEqual({ name: '', params, tags: [] });
      expect(designNow().schemaVersion).toBe(1);

      const same = await client.callTool({
        name: 'restore_version',
        arguments: { versionId: versionOf(renamed) },
      });
      expect(same.isError).toBe(true);
    });

    it('gives a long layout name as the store holds it, and writes it one time only', async () => {
      const client = await connect();
      const long = `${'a'.repeat(63)} b`;
      const renamed = await client.callTool({
        name: 'rename_item',
        arguments: { kind: 'layout', id: ID, name: long },
      });
      expect(storedNow().layout.name).toBe('a'.repeat(63));
      expect((renamed.structuredContent as { name: string }).name).toBe(storedNow().layout.name);

      const again = await client.callTool({
        name: 'rename_item',
        arguments: { kind: 'layout', id: ID, name: long },
      });
      expect(again.isError).toBe(true);
      expect(await redisVersions.list('u1')).toHaveLength(1);
    });

    it('writes nothing for the name that the item has', async () => {
      const client = await connect();
      const same = await client.callTool({
        name: 'rename_item',
        arguments: { kind: 'design', id: DESIGN_ID, name: 'Screw bin' },
      });
      expect(same.isError).toBe(true);
      expect(designNow().modifiedAt).toBe(AT);
      expect(await redisVersions.list('u1')).toEqual([]);
    });
  });
});
