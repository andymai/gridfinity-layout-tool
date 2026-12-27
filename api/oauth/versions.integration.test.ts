/**
 * The versions endpoint against a real Redis: an assistant changes and deletes
 * layouts through its tools, and the maker lists and restores the kept copies
 * through the handler. The blob store is in memory, with the tag of each blob
 * and the conditional write of the real one.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';

interface Holder {
  redis: unknown;
  userId: string;
  blobs: Map<string, { value: unknown; etag: string; uploadedAt: number; sizeBytes: number }>;
  put(path: string, value: unknown): void;
}

const holder = vi.hoisted((): Holder => {
  const blobs: Holder['blobs'] = new Map();
  let writes = 0;
  return {
    redis: null,
    userId: 'u1',
    blobs,
    put: (path, value) => {
      blobs.set(path, {
        value: JSON.parse(JSON.stringify(value)),
        etag: `"e${++writes}"`,
        uploadedAt: Date.now(),
        sizeBytes: JSON.stringify(value).length,
      });
    },
  };
});

vi.mock('../_lib/rateLimit.js', () => ({
  getRedis: () => holder.redis,
  checkRateLimit: () => Promise.resolve({ allowed: true, retryAfterSeconds: 0 }),
  getClientIP: () => '198.51.100.7',
}));
vi.mock('../_lib/session.js', () => ({
  requireSession: () => Promise.resolve({ userId: holder.userId }),
}));
vi.mock('../_lib/blobStore.js', () => ({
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
vi.mock('../_lib/serverEvents.js', () => ({
  recordSyncCommit: () => undefined,
  withRequestMetrics: (_route: string, handler: unknown) => handler,
}));

import { syncSource } from '../_lib/mcp/accountSource.js';
import { accountStore } from '../_lib/mcp/accountStore.js';
import { registerEditTools } from '../_lib/mcp/editTools.js';
import { createMcpServer } from '../_lib/mcp/server.js';
import { redisVersions } from '../_lib/mcp/versionStore.js';
import { userProfileKey } from '../_lib/redisKeys.js';
import { getEntry, upsertEntry } from '../_lib/userIndex.js';
import handler from './versions.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const ID = 'aaaaaaaaaaaa';
const OTHER = 'bbbbbbbbbbbb';
const AT = Date.UTC(2026, 10, 3);
const path = (id: string): string => `users/u1/layouts/${id}.json`;
const layout = (name: string) => ({
  version: '1.0',
  name,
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
});

async function assistant(): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test', undefined, true);
  registerEditTools(
    server,
    { userId: 'u1', scopes: ['library:edit'], client: 'Desk Helper' },
    accountStore(redisVersions, null),
    syncSource
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

interface Answer {
  status: number;
  body: Record<string, unknown>;
}
async function maker(method: 'GET' | 'POST', body?: unknown): Promise<Answer> {
  const answer: Answer = { status: 0, body: {} };
  const res = {
    status(code: number) {
      answer.status = code;
      return res;
    },
    json(value: Record<string, unknown>) {
      answer.body = value;
      return res;
    },
    end: () => res,
    setHeader: () => res,
  };
  await handler(
    {
      method,
      headers: { 'content-type': 'application/json' },
      query: {},
      body,
    } as unknown as VercelRequest,
    res as unknown as VercelResponse
  );
  return answer;
}

interface Listed {
  id: string;
  itemId: string;
  cause: string;
  by: string;
  note?: string;
}
const listed = async (): Promise<Listed[]> => (await maker('GET')).body.versions as Listed[];
const labels = (id: string): string[] =>
  (holder.blobs.get(path(id))?.value as { layout: { bins: { label: string }[] } }).layout.bins.map(
    (bin) => bin.label
  );

describe.skipIf(!REDIS_TEST_URL)('the versions endpoint (real Redis)', () => {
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
    holder.userId = 'u1';
    await redis.set(userProfileKey('u1'), '{}');
    for (const [id, name] of [
      [ID, 'Bench drawer'],
      [OTHER, 'Wall rack'],
    ]) {
      holder.put(path(id), { layout: layout(name), modifiedAt: AT, schemaVersion: 3 });
      await upsertEntry(redis, 'u1', 'layouts', id, { modifiedAt: AT, sizeBytes: 400 });
    }
  });

  const addNuts = async (client: Client): Promise<void> => {
    const result = await client.callTool({
      name: 'apply_changes',
      arguments: {
        layoutId: ID,
        summary: 'Add a bin for nuts',
        ops: [
          {
            op: 'addBin',
            ref: 'nuts',
            layer: { id: 'layer-1' },
            x: 2,
            y: 0,
            width: 1,
            depth: 1,
            height: 3,
            label: 'Nuts',
          },
        ],
      },
    });
    if (result.isError) throw new Error(JSON.stringify(result.content));
  };

  it('lists the change of an assistant, and puts the layout back as it was before', async () => {
    await addNuts(await assistant());
    expect(labels(ID)).toEqual(['Screws', 'Nuts']);

    const [version, ...rest] = await listed();
    expect(rest).toEqual([]);
    expect(version).toMatchObject({
      itemId: ID,
      kind: 'layout',
      name: 'Bench drawer',
      cause: 'change',
      by: 'Desk Helper',
      note: 'Add a bin for nuts',
    });
    expect(version).not.toHaveProperty('bytes');

    const restored = await maker('POST', { id: version.id });
    expect(restored).toEqual({
      status: 200,
      body: { kind: 'layout', itemId: ID, name: 'Bench drawer' },
    });
    expect(labels(ID)).toEqual(['Screws']);
    const entry = await getEntry(redis, 'u1', 'layouts', ID);
    expect(entry?.modifiedAt).toBeGreaterThan(AT);

    // The restore kept the layout with the nuts, so the maker can go back to it also.
    const after = await listed();
    expect(after.map((one) => [one.cause, one.by])).toEqual([
      ['restore', 'the maker, in the app'],
      ['change', 'Desk Helper'],
    ]);
    expect((await maker('POST', { id: after[0].id })).status).toBe(200);
    expect(labels(ID)).toEqual(['Screws', 'Nuts']);
  });

  it('says that the layout is as the version has it, and writes nothing', async () => {
    await addNuts(await assistant());
    const [version] = await listed();
    expect((await maker('POST', { id: version.id })).status).toBe(200);
    const again = await maker('POST', { id: version.id });
    expect(again).toEqual({
      status: 409,
      body: {
        error: 'VALIDATION_ERROR',
        code: 'VALIDATION_ERROR',
        reason: 'refused',
        detail: 'same',
      },
    });
    expect(await listed()).toHaveLength(2);
  });

  it('brings back a layout that an assistant deleted', async () => {
    const client = await assistant();
    const deleted = await client.callTool({ name: 'delete_layout', arguments: { layoutId: ID } });
    expect(deleted.isError).toBeFalsy();
    expect(holder.blobs.has(path(ID))).toBe(false);

    const [version] = await listed();
    expect(version).toMatchObject({ itemId: ID, cause: 'delete', by: 'Desk Helper' });
    expect((await maker('POST', { id: version.id })).status).toBe(200);
    expect(labels(ID)).toEqual(['Screws']);
    expect(await getEntry(redis, 'u1', 'layouts', ID)).not.toHaveProperty('deletedAt');
  });

  it('gives another account no version of this one', async () => {
    await addNuts(await assistant());
    const [version] = await listed();
    holder.userId = 'u2';
    expect(await listed()).toEqual([]);
    expect((await maker('POST', { id: version.id })).status).toBe(404);
    expect(labels(ID)).toEqual(['Screws', 'Nuts']);
  });
});
