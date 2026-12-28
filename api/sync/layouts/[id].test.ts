/**
 * Tests for /api/sync/layouts/[id]. Covers GET/PUT/DELETE plus the LWW +
 * tombstone state machine.
 *
 * Mocks happen at: rateLimit (Redis + checkRateLimit), session
 * (requireSession), blobStore (putJson/getTaggedJson/deleteBlob). We don't
 * mock userIndex / quota — they run against the same in-memory Redis,
 * exercising the full state-write path.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createSyncRedis } from '../../_lib/testing/syncRedis.js';
import { logger } from '../../_lib/logger.js';

const blobStore = new Map<string, unknown>();

const mockRedis = createSyncRedis();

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
    blobStore.set(path, JSON.parse(JSON.stringify(value)));
    return { url: `https://blob/${path}` };
  }),
  getTaggedJson: vi.fn(async (path: string) => {
    const value = blobStore.get(path);
    return value === undefined ? null : { value, tagMatches: true, uploadedAt: Date.now() };
  }),
  holdsJson: vi.fn(async () => false),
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
    // Default to a valid base36-timestamp id: timestamp + '-' + 7-char random.
    query: { id: opts.id ?? 'lszwz1k7v-8j2kqp1' },
    body: opts.body,
    headers: { 'sec-fetch-site': 'same-origin', 'x-requested-with': 'gflt' },
  } as unknown as VercelRequest;
}

const VALID_LAYOUT = {
  version: '1.0',
  name: 'Test Layout',
  drawer: { width: 5, depth: 5, height: 3 },
  bins: [],
  layers: [{ id: 'layer-1', name: 'Layer 1', height: 2 }],
  categories: [{ id: 'cat-1', name: 'Default', color: '#ff0000' }],
  printBedSize: 256,
  gridUnitMm: 42,
  heightUnitMm: 7,
};

const PLAIN_BIN = {
  id: 'bin-1',
  layerId: 'layer-1',
  x: 0,
  y: 0,
  width: 2,
  depth: 1,
  height: 2,
  category: 'cat-1',
  label: '',
  notes: '',
};

beforeEach(() => {
  mockRedis.reset();
  blobStore.clear();
  vi.clearAllMocks();
});

describe('GET', () => {
  it('returns 404 when no entry exists', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    expect(res._status).toBe(404);
  });

  it('returns the envelope and index entry for a live layout', async () => {
    // Seed a live layout.
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({
        method: 'PUT',
        body: { layout: VALID_LAYOUT, modifiedAt: 1000 },
      }),
      makeRes() as unknown as VercelResponse
    );

    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    expect(res._status).toBe(200);
    const body = res._body as {
      envelope: { modifiedAt: number };
      indexEntry: { modifiedAt: number };
    };
    expect(body.envelope.modifiedAt).toBe(1000);
    expect(body.indexEntry.modifiedAt).toBe(1000);
  });

  it('round-trips the measured drawer, plate settings and design link at schema 2', async () => {
    const { default: handler } = await import('./[id]');
    const plate = {
      magnetHoles: false,
      magnetDiameter: 6,
      magnetDepth: 2,
      paddingLeft: 10.5,
      paddingRight: 10.5,
      paddingFront: 0,
      paddingBack: 21,
    };
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          layout: {
            ...VALID_LAYOUT,
            drawer: { ...VALID_LAYOUT.drawer, measuredMm: { width: 220, depth: 215, height: 30 } },
            baseplateParams: plate,
            activeBaseplateId: 'baseplate_1700000000000_ab12cd',
          },
          modifiedAt: 1000,
          schemaVersion: 2,
        },
      }),
      makeRes() as unknown as VercelResponse
    );

    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    const body = res._body as {
      envelope: { schemaVersion: number; layout: Record<string, unknown> };
    };
    expect(body.envelope.schemaVersion).toBe(2);
    expect(body.envelope.layout).toMatchObject({
      drawer: { measuredMm: { width: 220, depth: 215, height: 30 } },
      baseplateParams: plate,
      activeBaseplateId: 'baseplate_1700000000000_ab12cd',
    });
  });

  it('round-trips per-bin drawer-fit fields and items at schema 4', async () => {
    const { default: handler } = await import('./[id]');
    const fit = {
      clearanceHeight: 1,
      extendToMargin: true,
      marginTaper: { profile: 'fillet', bandHeight: 14 },
      overhang: { left: 0, right: 7, front: 0, back: 0 },
      items: [{ id: 'i1', name: 'M3 screws', qty: 40 }],
    };
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          layout: {
            ...VALID_LAYOUT,
            bins: [
              {
                id: 'bin-1',
                layerId: 'layer-1',
                x: 0,
                y: 0,
                width: 2,
                depth: 2,
                height: 2,
                category: 'cat-1',
                label: 'Screws',
                notes: '',
                ...fit,
              },
            ],
          },
          modifiedAt: 1000,
          schemaVersion: 4,
        },
      }),
      makeRes() as unknown as VercelResponse
    );

    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    const body = res._body as {
      envelope: { schemaVersion: number; layout: { bins: Record<string, unknown>[] } };
    };
    expect(body.envelope.schemaVersion).toBe(4);
    expect(body.envelope.layout.bins[0]).toMatchObject(fit);
  });

  it.each([2, 3])('keeps version %i when an older client declares it', async (declared) => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({
        method: 'PUT',
        body: { layout: VALID_LAYOUT, modifiedAt: 1000, schemaVersion: declared },
      }),
      makeRes() as unknown as VercelResponse
    );

    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    expect((res._body as { envelope: { schemaVersion: number } }).envelope.schemaVersion).toBe(
      declared
    );
  });

  it('keeps a stash bin over the size limit, which an older app could make', async () => {
    const { default: handler } = await import('./[id]');
    const long = { ...PLAIN_BIN, id: 'long', layerId: '__staging__', width: 60 };
    const put = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { layout: { ...VALID_LAYOUT, bins: [PLAIN_BIN, long] }, modifiedAt: 1000 },
      }),
      put as unknown as VercelResponse
    );
    expect(put._status).toBe(200);

    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    const { envelope } = res._body as { envelope: { layout: { bins: unknown[] } } };
    expect(envelope.layout.bins).toEqual([
      expect.objectContaining({ id: 'bin-1', width: 2 }),
      expect.objectContaining({ id: 'long', width: 60 }),
    ]);
  });

  it('stores an unknown declared version as version 1', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({
        method: 'PUT',
        body: { layout: VALID_LAYOUT, modifiedAt: 1000, schemaVersion: 9 },
      }),
      makeRes() as unknown as VercelResponse
    );

    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    expect((res._body as { envelope: { schemaVersion: number } }).envelope.schemaVersion).toBe(1);
  });

  it('stores a write from a client that declares no schema as version 1', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 1000 } }),
      makeRes() as unknown as VercelResponse
    );

    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    expect((res._body as { envelope: { schemaVersion: number } }).envelope.schemaVersion).toBe(1);
  });

  it('returns 410 Gone when the entry is tombstoned', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 1000 } }),
      makeRes() as unknown as VercelResponse
    );
    await handler(makeReq({ method: 'DELETE' }), makeRes() as unknown as VercelResponse);

    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    expect(res._status).toBe(410);
  });
});

describe('PUT — LWW + tombstone', () => {
  it('creates a new entry on first write', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 1000 } }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
  });

  it('records sizeBytes for the post-sanitization payload, not the raw request', async () => {
    const { default: handler } = await import('./[id]');
    // Extra top-level fields the share validator drops. Without the
    // post-validation size fix, the index would record the request-size
    // (including these bytes) while the blob would store the smaller
    // sanitized layout — drifting the two apart.
    const dirty = { ...VALID_LAYOUT, garbage: 'x'.repeat(200), alsoGarbage: true };
    await handler(
      makeReq({ method: 'PUT', body: { layout: dirty, modifiedAt: 1000 } }),
      makeRes() as unknown as VercelResponse
    );

    const storedEnvelope = [...blobStore.values()][0] as { layout: unknown };
    const indexHash = [...mockRedis.hashes.values()].find((h) => h.size > 0);
    const encoded = [...(indexHash?.values() ?? [])][0];
    const entry = JSON.parse(encoded ?? '{}') as { sizeBytes: number };

    const expected = Buffer.byteLength(JSON.stringify({ layout: storedEnvelope.layout }), 'utf8');
    expect(entry.sizeBytes).toBe(expected);
    // Sanity: the dirty payload was strictly larger than what we stored.
    const requestBytes = Buffer.byteLength(JSON.stringify({ layout: dirty }), 'utf8');
    expect(entry.sizeBytes).toBeLessThan(requestBytes);
  });

  it('rejects with 409 when the existing entry is newer (stale write)', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 5000 } }),
      makeRes() as unknown as VercelResponse
    );

    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 1000 } }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(409);
    const body = res._body as { stored: { modifiedAt: number } };
    expect(body.stored.modifiedAt).toBe(5000);
  });

  it('accepts a write whose modifiedAt is newer than the existing entry', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 1000 } }),
      makeRes() as unknown as VercelResponse
    );

    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 2000 } }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
  });

  it('rejects with 410 when a stale edit would resurrect a newer tombstone', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 1000 } }),
      makeRes() as unknown as VercelResponse
    );
    // Delete (tombstone now ~ Date.now())
    await handler(makeReq({ method: 'DELETE' }), makeRes() as unknown as VercelResponse);
    // Stale edit (modifiedAt < tombstone) → 410.
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 500 } }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(410);
  });

  it('allows a newer-than-tombstone edit to resurrect the entry', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 1000 } }),
      makeRes() as unknown as VercelResponse
    );
    await handler(makeReq({ method: 'DELETE' }), makeRes() as unknown as VercelResponse);
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: Date.now() + 60_000 } }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
  });

  it('equal-ms LWW: tiebreaker is deterministic and complementary across orderings', async () => {
    const { default: handler } = await import('./[id]');
    const A = { ...VALID_LAYOUT, name: 'Aardvark' };
    const B = { ...VALID_LAYOUT, name: 'Zebra' };

    await handler(
      makeReq({ method: 'PUT', body: { layout: A, modifiedAt: 1000 } }),
      makeRes() as unknown as VercelResponse
    );
    const res1 = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { layout: B, modifiedAt: 1000 } }),
      res1 as unknown as VercelResponse
    );

    mockRedis.reset();
    blobStore.clear();
    await handler(
      makeReq({ method: 'PUT', body: { layout: B, modifiedAt: 1000 } }),
      makeRes() as unknown as VercelResponse
    );
    const res2 = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { layout: A, modifiedAt: 1000 } }),
      res2 as unknown as VercelResponse
    );

    // Asymmetry across orderings proves determinism: auto-409 yields [409,409], unconditional [200,200].
    const statuses = [res1._status, res2._status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  // The validator writes a key for every optional field, and the stored copy has none of them.
  it('equal-ms LWW: identical payloads return 200 without a second write', async () => {
    const { default: handler } = await import('./[id]');
    const { putJson } = await import('../../_lib/blobStore');
    const layout = { ...VALID_LAYOUT, bins: [PLAIN_BIN] };
    const first = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { layout, modifiedAt: 1000 } }),
      first as unknown as VercelResponse
    );
    expect(putJson).toHaveBeenCalledTimes(1);
    expect(mockRedis.pipeline).toHaveBeenCalledTimes(1);

    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { layout, modifiedAt: 1000 } }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
    expect(JSON.stringify(res._body)).toBe(JSON.stringify(first._body));
    expect(putJson).toHaveBeenCalledTimes(1);
    expect(mockRedis.pipeline).toHaveBeenCalledTimes(1);
  });

  it('rejects 400 when modifiedAt is missing or non-numeric', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 'now' } }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  it.each([
    ['a bad layer', { layers: [{ id: 'layer-1' }] }, 'layers'],
    ['a bad bin', { bins: [{ id: 'bin-1' }] }, 'bins'],
    ['a bad category', { categories: [{ id: 'cat-1' }] }, 'categories'],
    ['a drawer out of range', { drawer: { width: 500, depth: 5, height: 3 } }, 'drawer'],
    ['two missing fields', { version: '', name: '' }, 'version,name'],
  ])('logs which part of the layout it rejected for %s', async (_label, change, field) => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { layout: { ...VALID_LAYOUT, ...change }, modifiedAt: 1000 },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
    expect(warn).toHaveBeenCalledWith(
      'sync/layouts rejected the payload',
      expect.objectContaining({ field })
    );
    warn.mockRestore();
  });
});

describe('DELETE', () => {
  it('returns 204 and tombstones an existing layout', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 1000 } }),
      makeRes() as unknown as VercelResponse
    );
    const res = makeRes();
    await handler(makeReq({ method: 'DELETE' }), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    // GET now yields 410.
    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    expect(getRes._status).toBe(410);
  });

  it('is idempotent: 204 even when nothing exists', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(makeReq({ method: 'DELETE' }), res as unknown as VercelResponse);
    expect(res._status).toBe(204);
  });

  it('is idempotent on repeated DELETE: skips deleteBlob on already-tombstoned entries', async () => {
    const { default: handler } = await import('./[id]');
    const blobStoreMod = await import('../../_lib/blobStore');
    const deleteBlobMock = blobStoreMod.deleteBlob as ReturnType<typeof vi.fn>;

    // First delete (live → tombstone) hits deleteBlob once.
    await handler(
      makeReq({ method: 'PUT', body: { layout: VALID_LAYOUT, modifiedAt: 1000 } }),
      makeRes() as unknown as VercelResponse
    );
    await handler(makeReq({ method: 'DELETE' }), makeRes() as unknown as VercelResponse);
    const callsAfterFirst = deleteBlobMock.mock.calls.length;

    // Second delete (already tombstoned) must NOT touch deleteBlob.
    const secondRes = makeRes();
    await handler(makeReq({ method: 'DELETE' }), secondRes as unknown as VercelResponse);
    expect(secondRes._status).toBe(204);
    expect(deleteBlobMock.mock.calls.length).toBe(callsAfterFirst);
  });
});

describe('id validation', () => {
  it('returns 400 for a malformed id', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'GET', id: 'not!a$valid_id' }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  it('accepts a UUID', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'GET', id: '12345678-1234-1234-1234-123456789abc' }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(404); // valid id, just no entry
  });
});

describe('rate limiting', () => {
  it('returns 429 when the limiter rejects', async () => {
    const rateLimit = await import('../../_lib/rateLimit');
    (rateLimit.checkRateLimit as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetAt: Date.now() + 60_000,
      retryAfterSeconds: 30,
    });
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    expect(res._status).toBe(429);
  });
});

describe('auth', () => {
  it('does nothing when requireSession returns null (handler returns)', async () => {
    const session = await import('../../_lib/session');
    (session.requireSession as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    // requireSession is responsible for sending the 401 response — handler
    // just bails. This test asserts the handler doesn't proceed past auth.
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    expect(res._status).toBe(0);
  });
});
