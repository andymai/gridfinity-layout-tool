/**
 * The account read tools from the tool call to the stores, against a real
 * Redis index. Each item goes in through the put builder of its sync
 * resource, as a device save does, and the blob store is in memory.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';

const holder = vi.hoisted(() => ({
  redis: null as unknown,
  blobs: new Map<string, unknown>(),
  reads: [] as string[],
}));

vi.mock('../rateLimit.js', () => ({ getRedis: () => holder.redis }));
vi.mock('../blobStore.js', () => ({
  getJson: (path: string) => {
    holder.reads.push(path);
    return Promise.resolve(structuredClone(holder.blobs.get(path)) ?? null);
  },
}));

import { resource as folders } from '../../sync/folders/[id].js';
import { resource as layouts } from '../../sync/layouts/[id].js';
import type { SyncEnvelope, SyncResourceConfig } from '../../sync/_lib/resourceHandler.js';
import { tombstone, upsertEntry } from '../userIndex.js';
import { syncSource } from './accountSource.js';
import { registerAccountTools } from './accountTools.js';
import { createMcpServer } from './server.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const AT = Date.UTC(2026, 10, 3);
const GARAGE = 'folder_1700000000001_garage';
const BENCH = 'folder_1700000000002_bench';
const ATTIC = 'folder_1700000000003_attic';
const GONE = 'folder_1700000000004_gone';
const FILED = 'aaaaaaaaaaaa';
const LOOSE = 'bbbbbbbbbbbb';
const ORPHAN = 'cccccccccccc';

const layout = (name: string, folderId?: string) => ({
  version: '1.0',
  name,
  ...(folderId === undefined ? {} : { folderId }),
  drawer: { width: 4, depth: 3, height: 6 },
  gridUnitMm: 42,
  heightUnitMm: 7,
  printBedSize: 256,
  layers: [{ id: 'layer-1', name: 'Layer 1', height: 3 }],
  categories: [],
  bins: [],
});

async function connect(): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test', undefined, true);
  registerAccountTools(
    server,
    { userId: 'u1', scopes: ['library:read'], client: 'Desk Helper' },
    syncSource
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

describe.skipIf(!REDIS_TEST_URL)('the folders of an account (real Redis)', () => {
  let redis: Redis;

  async function save<T extends SyncEnvelope>(
    resource: SyncResourceConfig<T>,
    id: string,
    payload: unknown,
    modifiedAt = AT
  ): Promise<void> {
    const built = resource.buildPut(payload, modifiedAt, id, { schemaVersion: 3 });
    if (!built.ok) throw new Error(built.error);
    holder.blobs.set(`users/u1/${resource.kind}/${id}.json`, built.envelope);
    await upsertEntry(redis, 'u1', resource.kind, id, { modifiedAt, sizeBytes: built.sizeBytes });
  }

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
    holder.reads.length = 0;
    await save(folders, GARAGE, { name: 'Garage', parentId: null, kind: 'place', createdAt: 1 });
    await save(folders, BENCH, { name: 'Bench', parentId: GARAGE, kind: 'unit', createdAt: 2 });
    await save(folders, ATTIC, { name: 'Attic', parentId: null, createdAt: 3 });
    await save(folders, GONE, { name: 'Old shed', parentId: null, createdAt: 4 });
    await tombstone(redis, 'u1', 'folders', GONE, AT + 5);
    holder.blobs.delete(`users/u1/folders/${GONE}.json`);
    await save(layouts, FILED, layout('Top drawer', BENCH), AT + 3);
    await save(layouts, LOOSE, layout('Loose parts'), AT + 2);
    await save(layouts, ORPHAN, layout('Shed shelf', GONE), AT + 1);
  });

  it('lists each live folder with its path', async () => {
    const result = await (await connect()).callTool({ name: 'list_my_folders', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      total: 3,
      folders: [
        { id: ATTIC, name: 'Attic', parentId: null, path: ['Attic'] },
        { id: GARAGE, name: 'Garage', parentId: null, path: ['Garage'], kind: 'place' },
        { id: BENCH, name: 'Bench', parentId: GARAGE, path: ['Garage', 'Bench'], kind: 'unit' },
      ],
    });
  });

  it('names the folder of each layout, and reads only the folders on those paths', async () => {
    const result = await (await connect()).callTool({ name: 'list_my_layouts', arguments: {} });
    expect(result.isError).toBeFalsy();
    const { layouts: listed } = result.structuredContent as {
      layouts: { id: string; folder: unknown }[];
    };
    expect(listed.map((one) => [one.id, one.folder])).toEqual([
      [FILED, { id: BENCH, path: ['Garage', 'Bench'] }],
      [LOOSE, null],
      // The folder of this layout was deleted, so the app shows the layout at the top level.
      [ORPHAN, null],
    ]);
    const text = (result.content as { text: string }[])[0].text;
    expect(text).toContain(`"Top drawer" (id "${FILED}")`);
    expect(text).toContain(`in folder "Garage / Bench" (id "${BENCH}")`);
    expect(holder.reads.filter((path) => path.includes('/folders/')).sort()).toEqual(
      [GARAGE, BENCH].map((id) => `users/u1/folders/${id}.json`)
    );
  });

  it('reads no folder when no listed layout is in one', async () => {
    await tombstone(redis, 'u1', 'layouts', FILED, AT + 9);
    await tombstone(redis, 'u1', 'layouts', ORPHAN, AT + 9);
    const result = await (await connect()).callTool({ name: 'list_my_layouts', arguments: {} });
    expect(result.structuredContent).toMatchObject({ total: 1, layouts: [{ folder: null }] });
    expect(holder.reads.some((path) => path.includes('/folders/'))).toBe(false);
  });
});
