import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createSyncRedis } from '../_lib/testing/syncRedis.js';

const mockRedis = createSyncRedis();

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

interface MockRes {
  _status: number;
  _body: unknown;
  _ended: boolean;
  status(code: number): MockRes;
  json(body: unknown): MockRes;
  end(): MockRes;
  setHeader(): MockRes;
}

function makeRes(): MockRes {
  return {
    _status: 0,
    _body: null,
    _ended: false,
    status(code) {
      this._status = code;
      return this;
    },
    json(body) {
      this._body = body;
      return this;
    },
    end() {
      this._ended = true;
      return this;
    },
    setHeader() {
      return this;
    },
  };
}

function makeReq(
  opts: { ifModifiedSince?: string; served?: string; account?: string } = {}
): VercelRequest {
  const headers: Record<string, string> = {};
  if (opts.account !== undefined) headers['x-sync-account'] = opts.account;
  if (opts.ifModifiedSince) headers['if-modified-since'] = opts.ifModifiedSince;
  if (opts.served !== undefined) headers['x-sync-served'] = opts.served;
  return {
    method: 'GET',
    query: {},
    headers,
  } as unknown as VercelRequest;
}

async function seedEntry(
  kind: 'layouts' | 'designs' | 'cutoutItems' | 'settings',
  id: string,
  modifiedAt: number
): Promise<void> {
  const userIndex = await import('../_lib/userIndex');
  await userIndex.upsertEntry(mockRedis as never, 'user-1', kind, id, {
    modifiedAt,
    sizeBytes: 100,
  });
}

beforeEach(() => {
  mockRedis.reset();
  vi.clearAllMocks();
});

describe('GET /api/sync/manifest', () => {
  it('returns empty manifest with indexUpdatedAt=0 for a fresh user', async () => {
    const { default: handler } = await import('./manifest');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(200);
    expect(res._body).toEqual({
      layouts: {},
      designs: {},
      baseplates: {},
      designVersions: {},
      folders: {},
      indexUpdatedAt: 0,
    });
  });

  it.each([undefined, '9999999999999'])(
    'refuses a request for another account, with If-Modified-Since %s',
    async (ifModifiedSince) => {
      await seedEntry('layouts', 'lay-1', 1000);
      const { default: handler } = await import('./manifest');
      const res = makeRes();
      await handler(
        makeReq({ account: 'user-2', ifModifiedSince }),
        res as unknown as VercelResponse
      );
      expect(res._status).toBe(409);
      expect(res._body).toEqual({
        error: 'Another account is signed in now.',
        code: 'ACCOUNT_MISMATCH',
      });
    }
  );

  it('answers a request that names the account of the session', async () => {
    await seedEntry('layouts', 'lay-1', 1000);
    const { default: handler } = await import('./manifest');
    const res = makeRes();
    await handler(makeReq({ account: 'user-1' }), res as unknown as VercelResponse);
    expect(res._status).toBe(200);
    expect(res._body).toMatchObject({ layouts: { 'lay-1': { modifiedAt: 1000 } } });
  });

  it('lists the cutout library only while its sync is switched on', async () => {
    await seedEntry('cutoutItems', 'clib_1', 3000);
    const { default: handler } = await import('./manifest');

    const off = makeRes();
    await handler(makeReq(), off as unknown as VercelResponse);
    expect(off._body).not.toHaveProperty('cutoutItems');
    expect(off._body).not.toHaveProperty('cutoutFolders');

    vi.stubEnv('CUTOUT_LIBRARY_SYNC_ENABLED', 'true');
    const on = makeRes();
    await handler(makeReq(), on as unknown as VercelResponse);
    expect(on._body).toMatchObject({
      cutoutItems: { clib_1: { modifiedAt: 3000 } },
      cutoutFolders: {},
    });
    vi.unstubAllEnvs();
  });

  it('lists the settings only while their sync is switched on', async () => {
    await seedEntry('settings', 'print', 4000);
    const { default: handler } = await import('./manifest');

    const off = makeRes();
    await handler(makeReq(), off as unknown as VercelResponse);
    expect(off._body).not.toHaveProperty('settings');

    vi.stubEnv('SETTINGS_SYNC_ENABLED', 'true');
    const on = makeRes();
    await handler(makeReq(), on as unknown as VercelResponse);
    expect(on._body).toMatchObject({ settings: { print: { modifiedAt: 4000 } } });
    expect(on._body).not.toHaveProperty('cutoutItems');

    const since = String((on._body as { indexUpdatedAt: number }).indexUpdatedAt);
    const stale = makeRes();
    await handler(
      makeReq({ ifModifiedSince: since, served: '' }),
      stale as unknown as VercelResponse
    );
    expect(stale._status).toBe(200);
    const current = makeRes();
    await handler(
      makeReq({ ifModifiedSince: since, served: 'settings' }),
      current as unknown as VercelResponse
    );
    expect(current._status).toBe(304);
    vi.unstubAllEnvs();
  });

  it('skips its 304 when the client reads a different set of gated kinds', async () => {
    await seedEntry('layouts', 'lay-1', 1000);
    const { default: handler } = await import('./manifest');
    const first = makeRes();
    await handler(makeReq(), first as unknown as VercelResponse);
    const since = String((first._body as { indexUpdatedAt: number }).indexUpdatedAt);

    vi.stubEnv('CUTOUT_LIBRARY_SYNC_ENABLED', 'true');
    const switched = makeRes();
    await handler(
      makeReq({ ifModifiedSince: since, served: '' }),
      switched as unknown as VercelResponse
    );
    expect(switched._status).toBe(200);
    expect(switched._body).toHaveProperty('cutoutItems');

    const current = makeRes();
    await handler(
      makeReq({ ifModifiedSince: since, served: 'cutoutItems,cutoutFolders' }),
      current as unknown as VercelResponse
    );
    expect(current._status).toBe(304);
    vi.unstubAllEnvs();
  });

  it('returns the index hashes plus indexUpdatedAt', async () => {
    await seedEntry('layouts', 'lay-1', 1000);
    await seedEntry('designs', 'des-1', 2000);
    const { default: handler } = await import('./manifest');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(200);
    const body = res._body as {
      layouts: Record<string, { modifiedAt: number }>;
      designs: Record<string, { modifiedAt: number }>;
      indexUpdatedAt: number;
    };
    expect(body.layouts['lay-1'].modifiedAt).toBe(1000);
    expect(body.designs['des-1'].modifiedAt).toBe(2000);
    expect(body.indexUpdatedAt).toBeGreaterThan(0);
  });

  it('returns 304 when If-Modified-Since matches the cached timestamp', async () => {
    await seedEntry('layouts', 'lay-1', 1000);
    const stamp = Number(mockRedis.store.get('users:user-1:indexUpdatedAt'));
    expect(stamp).toBeGreaterThan(0);

    const { default: handler } = await import('./manifest');
    const res = makeRes();
    await handler(makeReq({ ifModifiedSince: String(stamp) }), res as unknown as VercelResponse);
    expect(res._status).toBe(304);
  });

  it('returns 200 when If-Modified-Since is older than the cached timestamp', async () => {
    await seedEntry('layouts', 'lay-1', 1000);
    const { default: handler } = await import('./manifest');
    const res = makeRes();
    await handler(makeReq({ ifModifiedSince: '0' }), res as unknown as VercelResponse);
    expect(res._status).toBe(200);
  });

  it('ignores a malformed If-Modified-Since header', async () => {
    await seedEntry('layouts', 'lay-1', 1000);
    const { default: handler } = await import('./manifest');
    const res = makeRes();
    await handler(makeReq({ ifModifiedSince: 'not-a-number' }), res as unknown as VercelResponse);
    expect(res._status).toBe(200);
  });

  it('returns 429 when rate-limited', async () => {
    const rateLimit = await import('../_lib/rateLimit');
    (rateLimit.checkRateLimit as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetAt: Date.now() + 60_000,
      retryAfterSeconds: 30,
    });
    const { default: handler } = await import('./manifest');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(429);
  });
});
