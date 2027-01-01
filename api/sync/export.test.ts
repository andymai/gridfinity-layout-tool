import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { communityDesignBlobPath } from '../_lib/communityStore';
import { communityDesignKey } from '../_lib/redisKeys';
import { createSyncRedis } from '../_lib/testing/syncRedis.js';

let redisSets: Map<string, Set<string>>;
const blobStore = new Map<string, unknown>();

const mockRedis = {
  ...createSyncRedis(),
  smembers: vi.fn(async (k: string) => Array.from(redisSets.get(k) ?? [])),
};

vi.mock('../_lib/rateLimit', () => ({
  getRedis: () => mockRedis,
  getClientIP: () => '127.0.0.1',
  checkRateLimit: vi.fn(async () => ({
    allowed: true,
    remaining: 100,
    resetAt: Date.now() + 60_000,
  })),
}));

vi.mock('../_lib/session', () => ({
  requireSession: vi.fn(async () => ({
    userId: 'user-1',
    provider: 'google',
    createdAt: Date.now(),
    expiresAt: Date.now() + 60_000,
  })),
}));

vi.mock('../_lib/blobStore', () => ({
  putJson: vi.fn(),
  getJson: vi.fn(async (path: string) => blobStore.get(path) ?? null),
  deleteBlob: vi.fn(),
  headBlob: vi.fn(async () => null),
}));

interface MockRes {
  _status: number;
  _body: unknown;
  _chunks: Buffer[];
  _headers: Record<string, string>;
  _ended: boolean;
  headersSent: boolean;
  status(code: number): MockRes;
  json(body: unknown): MockRes;
  send(body: unknown): MockRes;
  write(chunk: Uint8Array | Buffer | string): boolean;
  end(): MockRes;
  setHeader(k: string, v: string): MockRes;
}

function makeRes(): MockRes {
  return {
    _status: 0,
    _body: null,
    _chunks: [],
    _headers: {},
    _ended: false,
    headersSent: false,
    status(code) {
      this._status = code;
      return this;
    },
    json(body) {
      this._body = body;
      return this;
    },
    send(body) {
      this._body = body;
      return this;
    },
    write(chunk) {
      this.headersSent = true;
      const buf =
        typeof chunk === 'string'
          ? Buffer.from(chunk)
          : Buffer.isBuffer(chunk)
            ? chunk
            : Buffer.from(chunk);
      this._chunks.push(buf);
      return true;
    },
    end() {
      this._ended = true;
      // Consolidate streamed chunks into `_body` so existing assertions still work.
      if (this._chunks.length > 0) {
        this._body = Buffer.concat(this._chunks);
      }
      return this;
    },
    setHeader(k, v) {
      this._headers[k] = v;
      return this;
    },
  };
}

function makeReq(): VercelRequest {
  return {
    method: 'GET',
    query: {},
    headers: {},
  } as unknown as VercelRequest;
}

async function seedItem(
  kind: 'layouts' | 'designs',
  id: string,
  modifiedAt: number,
  envelope: unknown,
  opts: { tombstone?: boolean } = {}
): Promise<void> {
  const userIndex = await import('../_lib/userIndex');
  if (opts.tombstone) {
    await userIndex.tombstone(mockRedis as never, 'user-1', kind, id, modifiedAt);
  } else {
    await userIndex.upsertEntry(mockRedis as never, 'user-1', kind, id, {
      modifiedAt,
      sizeBytes: 100,
    });
    blobStore.set(`users/user-1/${kind}/${id}.json`, envelope);
  }
}

beforeEach(() => {
  mockRedis.reset();
  redisSets = new Map();
  blobStore.clear();
  vi.clearAllMocks();
  vi.stubEnv('TOKEN_SALT', 'test-salt');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/sync/export', () => {
  it('returns an empty zip with just manifest.json for a fresh user', async () => {
    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(200);
    expect(res._headers['Content-Type']).toBe('application/zip');
    expect(res._headers['Content-Disposition']).toMatch(/^attachment; filename=/);
    expect(Buffer.isBuffer(res._body)).toBe(true);

    const { unzipSync, strFromU8 } = await import('fflate');
    const zip = unzipSync(new Uint8Array(res._body as Buffer));
    const names = Object.keys(zip);
    expect(names).toContain('manifest.json');
    expect(names.filter((n) => n.startsWith('layouts/'))).toEqual([]);
    expect(names.filter((n) => n.startsWith('community/'))).toEqual([]);

    const manifest = JSON.parse(strFromU8(zip['manifest.json']));
    expect(manifest.community).toEqual([]);
  });

  it('names the Ask AI credits of the account', async () => {
    await mockRedis.hset('users:user-1:credits', 'balance', '7');
    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    const { unzipSync, strFromU8 } = await import('fflate');
    const zip = unzipSync(new Uint8Array(res._body as Buffer));
    expect(JSON.parse(strFromU8(zip['manifest.json'])).askAiCredits).toBe(7);
    expect(JSON.parse(strFromU8(zip['manifest.json']))).not.toHaveProperty('askAiPass');
  });

  it('names a running pass of the account and its allowance', async () => {
    const now = Date.now();
    const pass = { passUntil: now + 60_000, allowance: 200_000, allowanceAt: now + 30_000 };
    for (const [field, value] of Object.entries(pass)) {
      await mockRedis.hset('users:user-1:credits', field, String(value));
    }
    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    const { unzipSync, strFromU8 } = await import('fflate');
    const zip = unzipSync(new Uint8Array(res._body as Buffer));
    expect(JSON.parse(strFromU8(zip['manifest.json'])).askAiPass).toEqual({
      until: now + 60_000,
      allowanceMicroUsd: 200_000,
      capMicroUsd: 1_500_000,
      boughtUntil: now + 60_000,
      refillRoomMicroUsd: 1_300_000,
    });
  });

  it('names a Supporter with no end without an end, which JSON cannot hold', async () => {
    const gift = { allowance: 400_000, giftLeft: 400_000, allowanceAt: Date.now() };
    for (const [field, value] of Object.entries(gift)) {
      await mockRedis.hset('users:user-1:credits', field, String(value));
    }
    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    const { unzipSync, strFromU8 } = await import('fflate');
    const zip = unzipSync(new Uint8Array(res._body as Buffer));
    expect(JSON.parse(strFromU8(zip['manifest.json'])).askAiPass).toEqual({
      noEnd: true,
      allowanceMicroUsd: 400_000,
      capMicroUsd: 1_500_000,
    });
  });

  it('includes published community designs in the manifest and as files', async () => {
    redisSets.set('community:published:user-1', new Set(['cd-2', 'cd-1']));
    const recordOne = {
      id: 'cd-1',
      authorPublicId: 'pub-1',
      name: 'Socket tray',
      params: { width: 2 },
      status: 'live',
    };
    const recordTwo = {
      id: 'cd-2',
      authorPublicId: 'pub-1',
      name: 'Bit holder',
      params: { width: 1 },
      status: 'hidden',
    };
    blobStore.set(communityDesignBlobPath('cd-1'), recordOne);
    blobStore.set(communityDesignBlobPath('cd-2'), recordTwo);

    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(200);

    const { unzipSync, strFromU8 } = await import('fflate');
    const zip = unzipSync(new Uint8Array(res._body as Buffer));
    expect(Object.keys(zip).sort()).toEqual([
      'community/cd-1.json',
      'community/cd-2.json',
      'manifest.json',
    ]);

    const manifest = JSON.parse(strFromU8(zip['manifest.json']));
    expect(manifest.community).toEqual(['cd-1', 'cd-2']);
    expect(JSON.parse(strFromU8(zip['community/cd-1.json']))).toEqual(recordOne);
    expect(JSON.parse(strFromU8(zip['community/cd-2.json']))).toEqual(recordTwo);
  });

  it('takes the cover photo of a design from its card, not from the stored record', async () => {
    redisSets.set('community:published:user-1', new Set(['cd-new', 'cd-old']));
    blobStore.set(communityDesignBlobPath('cd-new'), { id: 'cd-new' });
    blobStore.set(communityDesignBlobPath('cd-old'), {
      id: 'cd-old',
      coverPhotoUrl: 'https://blob.example/removed.webp',
    });
    await mockRedis.hset(
      communityDesignKey('cd-new'),
      'coverPhotoUrl',
      'https://blob.example/new.webp'
    );
    await mockRedis.hset(communityDesignKey('cd-old'), 'coverPhotoUrl', '');

    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    const { unzipSync, strFromU8 } = await import('fflate');
    const zip = unzipSync(new Uint8Array(res._body as Buffer));
    expect(JSON.parse(strFromU8(zip['community/cd-new.json']))).toEqual({
      id: 'cd-new',
      coverPhotoUrl: 'https://blob.example/new.webp',
    });
    expect(JSON.parse(strFromU8(zip['community/cd-old.json']))).toEqual({
      id: 'cd-old',
      coverPhotoUrl: '',
    });
  });

  it('skips a published design whose record blob is missing', async () => {
    redisSets.set('community:published:user-1', new Set(['cd-1', 'cd-gone']));
    blobStore.set(communityDesignBlobPath('cd-1'), { id: 'cd-1', status: 'live' });

    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    const { unzipSync, strFromU8 } = await import('fflate');
    const zip = unzipSync(new Uint8Array(res._body as Buffer));
    expect(zip).toHaveProperty('community/cd-1.json');
    expect(zip).not.toHaveProperty('community/cd-gone.json');
    const manifest = JSON.parse(strFromU8(zip['manifest.json']));
    expect(manifest.community).toEqual(['cd-1', 'cd-gone']);
  });

  it('packages live layouts and designs into separate folders', async () => {
    await seedItem('layouts', 'lay-1', 1000, {
      layout: { name: 'L1' },
      modifiedAt: 1000,
      schemaVersion: 1,
    });
    await seedItem('designs', 'des-1', 2000, {
      design: { width: 2 },
      modifiedAt: 2000,
      schemaVersion: 1,
    });

    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(200);

    const { unzipSync, strFromU8 } = await import('fflate');
    const zip = unzipSync(new Uint8Array(res._body as Buffer));
    expect(Object.keys(zip).sort()).toEqual([
      'designs/des-1.json',
      'layouts/lay-1.json',
      'manifest.json',
    ]);

    const manifest = JSON.parse(strFromU8(zip['manifest.json']));
    expect(manifest.layouts['lay-1'].modifiedAt).toBe(1000);
    expect(manifest.designs['des-1'].modifiedAt).toBe(2000);
    expect(manifest.exportedAt).toBeGreaterThan(0);
  });

  it('packages the mesh files the account holds, which designs name by hash', async () => {
    const hash = 'a'.repeat(64);
    const gone = 'b'.repeat(64);
    const bytes = new Uint8Array([71, 77, 65, 49, 1, 2, 3]);
    mockRedis.hashes.set(
      'users:user-1:meshes',
      new Map([
        [hash, JSON.stringify({ sizeBytes: bytes.length, url: 'https://blob.test/meshes/a' })],
        [gone, JSON.stringify({ sizeBytes: 9, url: 'https://blob.test/meshes/b' })],
      ])
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === 'https://blob.test/meshes/a'
          ? new Response(bytes, { status: 200 })
          : new Response(null, { status: 404 })
      )
    );

    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    vi.unstubAllGlobals();

    const { unzipSync, strFromU8 } = await import('fflate');
    const zip = unzipSync(new Uint8Array(res._body as Buffer));
    expect(Array.from(zip[`meshes/${hash}`])).toEqual(Array.from(bytes));
    expect(zip[`meshes/${gone}`]).toBeUndefined();
    const manifest = JSON.parse(strFromU8(zip['manifest.json']));
    expect(manifest.meshes).toEqual({
      [hash]: { sizeBytes: bytes.length },
      [gone]: { sizeBytes: 9 },
    });
  });

  it('skips tombstoned items in both the manifest and the file list', async () => {
    await seedItem('layouts', 'lay-live', 1000, {
      layout: { name: 'L' },
      modifiedAt: 1000,
      schemaVersion: 1,
    });
    await seedItem('layouts', 'lay-dead', 2000, null, { tombstone: true });

    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    const { unzipSync, strFromU8 } = await import('fflate');
    const zip = unzipSync(new Uint8Array(res._body as Buffer));
    expect(zip).toHaveProperty('layouts/lay-live.json');
    expect(zip).not.toHaveProperty('layouts/lay-dead.json');

    const manifest = JSON.parse(strFromU8(zip['manifest.json']));
    expect(manifest.layouts).toHaveProperty('lay-live');
    expect(manifest.layouts).not.toHaveProperty('lay-dead');
  });

  it('streams chunks via res.write/res.end rather than buffering with res.send', async () => {
    await seedItem('layouts', 'lay-1', 1000, {
      layout: { name: 'L1' },
      modifiedAt: 1000,
      schemaVersion: 1,
    });

    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    expect(res._chunks.length).toBeGreaterThan(0);
    expect(res._ended).toBe(true);
    expect(res.headersSent).toBe(true);
  });

  it('returns 429 when rate-limited', async () => {
    const rateLimit = await import('../_lib/rateLimit');
    (rateLimit.checkRateLimit as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetAt: Date.now() + 60_000,
      retryAfterSeconds: 30,
    });
    const { default: handler } = await import('./export');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(429);
  });
});
