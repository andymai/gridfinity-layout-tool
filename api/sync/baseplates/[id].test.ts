/**
 * Tests for /api/sync/baseplates/[id]. The LWW + tombstone state machine is
 * shared with /api/sync/layouts and /api/sync/designs, so the focus here is
 * the baseplate-specific validation + envelope contract.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

let redisStore: Map<string, string>;
let redisHashes: Map<string, Map<string, string>>;
const blobStore = new Map<string, unknown>();

const mockRedis = {
  get: vi.fn(async (k: string) => redisStore.get(k) ?? null),
  set: vi.fn(async (k: string, v: string) => {
    redisStore.set(k, v);
    return 'OK';
  }),
  hget: vi.fn(async (k: string, f: string) => redisHashes.get(k)?.get(f) ?? null),
  hset: vi.fn(async (k: string, f: string, v: string) => {
    const h = redisHashes.get(k) ?? new Map<string, string>();
    h.set(f, v);
    redisHashes.set(k, h);
    return 1;
  }),
  hgetall: vi.fn(async (k: string) => {
    const h = redisHashes.get(k);
    return h ? Object.fromEntries(h) : {};
  }),
  pipeline: vi.fn(() => makePipeline()),
};

function makePipeline() {
  const queue: Array<() => [Error | null, unknown]> = [];
  const pipe = {
    set: (k: string, v: string) => {
      queue.push(() => {
        redisStore.set(k, v);
        return [null, 'OK'];
      });
      return pipe;
    },
    hset: (k: string, f: string, v: string) => {
      queue.push(() => {
        const h = redisHashes.get(k) ?? new Map<string, string>();
        h.set(f, v);
        redisHashes.set(k, h);
        return [null, 1];
      });
      return pipe;
    },
    exec: vi.fn(async () => queue.map((fn) => fn())),
  };
  return pipe;
}

vi.mock('../../_lib/rateLimit', () => ({
  getRedis: () => mockRedis,
  getClientIP: () => '127.0.0.1',
  checkRateLimit: vi.fn(async () => ({
    allowed: true,
    remaining: 100,
    resetAt: Date.now() + 60_000,
  })),
}));

vi.mock('../../_lib/session', () => ({
  requireSession: vi.fn(async () => ({
    userId: 'user-1',
    provider: 'google',
    createdAt: Date.now(),
    expiresAt: Date.now() + 60_000,
  })),
}));

vi.mock('../../_lib/blobStore', () => ({
  putJson: vi.fn(async (path: string, value: unknown) => {
    blobStore.set(path, value);
    return { url: `https://blob/${path}` };
  }),
  getJson: vi.fn(async (path: string) => blobStore.get(path) ?? null),
  deleteBlob: vi.fn(async (path: string) => {
    blobStore.delete(path);
  }),
  headBlob: vi.fn(async () => null),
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

function makeReq(opts: { method?: string; id?: string; body?: unknown }): VercelRequest {
  return {
    method: opts.method ?? 'GET',
    query: { id: opts.id ?? 'baseplate_1771464121030_9ltk1f' },
    body: opts.body,
    headers: { 'sec-fetch-site': 'same-origin', 'x-requested-with': 'gflt' },
  } as unknown as VercelRequest;
}

const VALID_BASEPLATE = {
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  lightweight: true,
};

beforeEach(() => {
  redisStore = new Map();
  redisHashes = new Map();
  blobStore.clear();
  vi.clearAllMocks();
});

describe('PUT', () => {
  it('creates a new baseplate entry with the wrapper { name, params } payload', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { baseplate: { name: 'My Plate', params: VALID_BASEPLATE }, modifiedAt: 1000 },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
    const body = res._body as {
      envelope: { schemaVersion: number; baseplate: { name: string; params: unknown } };
    };
    expect(body.envelope.schemaVersion).toBe(1);
    expect(body.envelope.baseplate.name).toBe('My Plate');
    expect((body.envelope.baseplate.params as { magnetDiameter: number }).magnetDiameter).toBe(6.5);
  });

  it('drops unknown top-level param keys before persisting', async () => {
    const { default: handler } = await import('./[id]');
    const dirty = { ...VALID_BASEPLATE, __proto__junk: 1, garbage: 'x' };
    await handler(
      makeReq({
        method: 'PUT',
        body: { baseplate: { name: 'Test', params: dirty }, modifiedAt: 1000 },
      }),
      makeRes() as unknown as VercelResponse
    );
    const storedEnvelope = [...blobStore.values()][0] as {
      baseplate: { params: Record<string, unknown> };
    };
    expect(storedEnvelope.baseplate.params.garbage).toBeUndefined();
    expect(storedEnvelope.baseplate.params.magnetDiameter).toBe(6.5);
  });

  it('keeps magnet pop-out holes across a PUT and GET', async () => {
    const { default: handler } = await import('./[id]');
    const params = { ...VALID_BASEPLATE, magnetHoles: true, magnetPopOutHoles: true };
    const putRes = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { baseplate: { name: 'Pop-out Plate', params }, modifiedAt: 1000 },
      }),
      putRes as unknown as VercelResponse
    );
    expect(putRes._status).toBe(200);

    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    expect(getRes._status).toBe(200);
    const body = getRes._body as {
      envelope: { baseplate: { params: { magnetPopOutHoles?: boolean } } };
    };
    expect(body.envelope.baseplate.params.magnetPopOutHoles).toBe(true);
  });

  it('keeps underside magnet crush ribs across a PUT and GET', async () => {
    const { default: handler } = await import('./[id]');
    const mountMagnets = { enabled: true, diameter: 6.5, depth: 2, crushRibs: true };
    const putRes = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          baseplate: { name: 'Ribbed Plate', params: { ...VALID_BASEPLATE, mountMagnets } },
          modifiedAt: 1000,
        },
      }),
      putRes as unknown as VercelResponse
    );
    expect(putRes._status).toBe(200);

    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    expect(getRes._status).toBe(200);
    const body = getRes._body as {
      envelope: { baseplate: { params: { mountMagnets: unknown } } };
    };
    expect(body.envelope.baseplate.params.mountMagnets).toEqual(mountMagnets);
  });

  it('accepts a bare-params shape and stores it with an empty name', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { baseplate: VALID_BASEPLATE, modifiedAt: 1000 } }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
    const body = res._body as { envelope: { baseplate: { name: string } } };
    expect(body.envelope.baseplate.name).toBe('');
  });

  it('rejects invalid params with 400', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          baseplate: { name: 'x', params: { ...VALID_BASEPLATE, magnetDiameter: 999 } },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  it('rejects an out-of-range per-corner radius', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          baseplate: {
            name: 'x',
            params: { ...VALID_BASEPLATE, cornerRadii: { tl: 2, tr: 2, bl: 2, br: 5101 } },
          },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  it('accepts valid per-corner radii up to the client max (5100mm)', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          baseplate: {
            name: 'x',
            params: { ...VALID_BASEPLATE, cornerRadii: { tl: 2, tr: 150, bl: 250, br: 5100 } },
          },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
  });

  it('rejects when modifiedAt is missing or non-numeric', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { baseplate: { name: 'x', params: VALID_BASEPLATE }, modifiedAt: 'now' },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  it('replaces an existing entry when the incoming modifiedAt is newer (LWW)', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({
        method: 'PUT',
        body: { baseplate: { name: 'Old', params: VALID_BASEPLATE }, modifiedAt: 1000 },
      }),
      makeRes() as unknown as VercelResponse
    );
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { baseplate: { name: 'New', params: VALID_BASEPLATE }, modifiedAt: 2000 },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    const body = getRes._body as { envelope: { baseplate: { name: string } } };
    expect(body.envelope.baseplate.name).toBe('New');
  });

  it('rejects 409 when remote is newer', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({
        method: 'PUT',
        body: { baseplate: { name: 'x', params: VALID_BASEPLATE }, modifiedAt: 5000 },
      }),
      makeRes() as unknown as VercelResponse
    );
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { baseplate: { name: 'x', params: VALID_BASEPLATE }, modifiedAt: 1000 },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(409);
  });

  it('returns 413 when the live count would exceed the quota cap', async () => {
    const { default: handler } = await import('./[id]');
    // Fill 100 live entries (the cap), then the 101st must 413.
    for (let i = 0; i < 100; i++) {
      await handler(
        makeReq({
          method: 'PUT',
          id: `baseplate_${i}_x`,
          body: { baseplate: { name: `p${i}`, params: VALID_BASEPLATE }, modifiedAt: 1000 },
        }),
        makeRes() as unknown as VercelResponse
      );
    }
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        id: 'baseplate_999_z',
        body: { baseplate: { name: 'overflow', params: VALID_BASEPLATE }, modifiedAt: 1000 },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(413);
  });
});

describe('GET / DELETE roundtrip', () => {
  it('round-trips PUT → GET (with name) → DELETE → GET=410', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({
        method: 'PUT',
        body: { baseplate: { name: 'Round Trip', params: VALID_BASEPLATE }, modifiedAt: 1000 },
      }),
      makeRes() as unknown as VercelResponse
    );
    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    expect(getRes._status).toBe(200);
    const getBody = getRes._body as { envelope: { baseplate: { name: string } } };
    expect(getBody.envelope.baseplate.name).toBe('Round Trip');
    const delRes = makeRes();
    await handler(makeReq({ method: 'DELETE' }), delRes as unknown as VercelResponse);
    expect(delRes._status).toBe(204);
    const goneRes = makeRes();
    await handler(makeReq({ method: 'GET' }), goneRes as unknown as VercelResponse);
    expect(goneRes._status).toBe(410);
  });
});

describe('id validation', () => {
  it('returns 400 for a malformed id', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'GET', id: '!!not-valid!!' }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  it('accepts the generateBaseplateDesignId shape (baseplate_<ts>_<base36>)', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'GET', id: 'baseplate_1771464121030_9ltk1f' }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(404);
  });

  it('accepts legacy share id shapes (aligned with designs/layouts)', async () => {
    const { default: handler } = await import('./[id]');
    const legacyIds = [
      '3f2504e0-4f89-41d3-9a0c-0305e82c3301', // UUID
      'lq4h9x2-abc1def', // base36 timestamp + 7-char suffix
      'abc123XYZ789', // 12-char alphanumeric
    ];
    for (const id of legacyIds) {
      const res = makeRes();
      await handler(makeReq({ method: 'GET', id }), res as unknown as VercelResponse);
      expect(res._status).toBe(404);
    }
  });
});
