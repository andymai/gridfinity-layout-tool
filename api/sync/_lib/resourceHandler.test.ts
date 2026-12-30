/**
 * Tests for the shared GET/PUT/DELETE skeleton behind all four sync
 * resources. Driven through a minimal fake resource config rather than one
 * of the real endpoints, so the LWW/tombstone/quota/blob-write-pair
 * mechanics are exercised directly instead of transitively.
 *
 * Mocks happen at: rateLimit (Redis + checkRateLimit), session
 * (requireSession), blobStore (putJson/getTaggedJson/deleteBlob) — same style as
 * api/sync/layouts/[id].test.ts. userIndex / quota run against the same
 * in-memory Redis, exercising the full state-write path.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BlobError, BlobNotFoundError, del as sdkDel, head as sdkHead } from '@vercel/blob';
import type * as VercelBlob from '@vercel/blob';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ErrorCode, SYNC_ACCOUNT_HEADER, SYNC_DELETED_AT_HEADER } from '../../_lib/shared';
import { logger } from '../../_lib/logger';
import { createSyncResourceHandler, type SyncResourceConfig } from './resourceHandler';
import type * as BlobStore from '../../_lib/blobStore';
import type * as ServerEvents from '../../_lib/serverEvents';
import { createSyncRedis } from '../../_lib/testing/syncRedis.js';
import {
  deleteBlob,
  deleteBlobIfMatch,
  getTaggedJson,
  headBlob,
  putJson,
} from '../../_lib/blobStore';
import { getSessionCookieName } from '../../_lib/cookies';
import {
  accountDeletionKey,
  sessionKey,
  userIndexKey,
  userIndexUpdatedAtKey,
} from '../../_lib/redisKeys';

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

const recordSyncCommit = vi.hoisted(() => vi.fn());
vi.mock('../../_lib/serverEvents', async (importOriginal) => ({
  ...(await importOriginal<typeof ServerEvents>()),
  recordSyncCommit,
}));

vi.mock('@vercel/blob', async (importOriginal) => ({
  ...(await importOriginal<typeof VercelBlob>()),
  del: vi.fn(),
  head: vi.fn(),
}));

vi.mock('../../_lib/blobStore', async (importOriginal) => ({
  DamagedJsonError: (await importOriginal<typeof BlobStore>()).DamagedJsonError,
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
  headBlob: vi.fn(async (path: string) =>
    blobStore.has(path) ? { etag: JSON.stringify(blobStore.get(path)) } : null
  ),
  deleteBlobIfMatch: vi.fn(async (path: string, etag: string) => {
    if (JSON.stringify(blobStore.get(path)) !== etag) return false;
    return blobStore.delete(path);
  }),
}));

interface MockRes {
  _status: number;
  _body: unknown;
  _ended: boolean;
  _headers: Record<string, string>;
  status(code: number): MockRes;
  json(body: unknown): MockRes;
  end(): MockRes;
  setHeader(name: string, value: string): MockRes;
}

function makeRes(): MockRes {
  return {
    _status: 0,
    _body: null,
    _ended: false,
    _headers: {},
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
    setHeader(name, value) {
      this._headers[name] = value;
      return this;
    },
  };
}

function makeReq(opts: {
  method?: string;
  id?: string;
  body?: unknown;
  account?: string;
  deletedAt?: string;
}): VercelRequest {
  return {
    method: opts.method ?? 'GET',
    query: { id: opts.id ?? 'fake-item-1' },
    body: opts.body,
    headers: {
      'sec-fetch-site': 'same-origin',
      'x-requested-with': 'gflt',
      cookie: `${getSessionCookieName()}=tok`,
      ...(opts.account === undefined ? {} : { [SYNC_ACCOUNT_HEADER.toLowerCase()]: opts.account }),
      ...(opts.deletedAt === undefined
        ? {}
        : { [SYNC_DELETED_AT_HEADER.toLowerCase()]: opts.deletedAt }),
    },
  } as unknown as VercelRequest;
}

interface FakeEnvelope {
  value: string;
  modifiedAt: number;
  schemaVersion: number;
}

interface FakePayload {
  value: string;
  /** Explicit override so quota tests can force a byte count without a huge string literal. */
  sizeBytes?: number;
}

const FAKE_DELETED_ERROR = 'Fake resource was deleted on another device.';
const FAKE_INVALID_ID_ERROR = 'Invalid fake id';

const fakeConfig: SyncResourceConfig<FakeEnvelope> = {
  kind: 'layouts',
  payloadKey: 'thing',
  isValidId: (id) => /^[a-z0-9-]+$/.test(id),
  invalidIdError: FAKE_INVALID_ID_ERROR,
  deletedError: FAKE_DELETED_ERROR,
  buildPut: (payload, modifiedAt) => {
    const p = payload as FakePayload | undefined;
    if (typeof p?.value !== 'string') {
      return {
        ok: false,
        status: 400,
        error: 'value must be a string',
        code: ErrorCode.VALIDATION_ERROR,
      };
    }
    return {
      ok: true,
      envelope: { value: p.value, modifiedAt, schemaVersion: 1 },
      sizeBytes: p.sizeBytes ?? Buffer.byteLength(p.value, 'utf8'),
      tiebreakerCandidate: p.value,
    };
  },
  storedComparable: (stored) => stored.value,
};

const handler = createSyncResourceHandler<FakeEnvelope>(fakeConfig);

function putReq(opts: { id?: string; value: string; modifiedAt: number; sizeBytes?: number }) {
  return makeReq({
    method: 'PUT',
    id: opts.id,
    body: { thing: { value: opts.value, sizeBytes: opts.sizeBytes }, modifiedAt: opts.modifiedAt },
  });
}

beforeEach(() => {
  mockRedis.reset();
  blobStore.clear();
  vi.clearAllMocks();
});

describe('GET', () => {
  it('returns 404 when no entry exists', async () => {
    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    expect(res._status).toBe(404);
  });

  it('returns the envelope and index entry for a live resource', async () => {
    await handler(
      putReq({ value: 'hello', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );
    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    expect(res._status).toBe(200);
    const body = res._body as {
      envelope: FakeEnvelope;
      indexEntry: { modifiedAt: number };
    };
    expect(body.envelope.value).toBe('hello');
    expect(body.envelope.modifiedAt).toBe(1000);
    expect(body.indexEntry.modifiedAt).toBe(1000);
  });

  it('returns 410 Gone with the tombstone index entry when deleted', async () => {
    await handler(
      putReq({ value: 'hello', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );
    await handler(makeReq({ method: 'DELETE' }), makeRes() as unknown as VercelResponse);

    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);
    expect(res._status).toBe(410);
    const body = res._body as { code: string; indexEntry: { deletedAt?: number } };
    expect(body.code).toBe(ErrorCode.NOT_FOUND);
    expect(body.indexEntry.deletedAt).toBeDefined();
  });
});

describe('PUT — request validation', () => {
  it('rejects 400 when the body is missing', async () => {
    const res = makeRes();
    await handler(makeReq({ method: 'PUT' }), res as unknown as VercelResponse);
    expect(res._status).toBe(400);
  });

  it('rejects 400 when modifiedAt is missing or non-numeric', async () => {
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { thing: { value: 'x' }, modifiedAt: 'now' } }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  it("propagates buildPut's rejection status/error/code verbatim", async () => {
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { thing: { value: 42 }, modifiedAt: 1000 } }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
    const body = res._body as { error: string; code: string };
    expect(body.error).toBe('value must be a string');
    expect(body.code).toBe(ErrorCode.VALIDATION_ERROR);
  });

  // The client only shows a generic toast for a rejected push, so this log is
  // the one record of why a valid-looking local item cannot sync.
  it('logs why it rejected the payload, without the payload', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    await handler(
      makeReq({ method: 'PUT', body: { thing: { value: 42 }, modifiedAt: 1000 } }),
      makeRes() as unknown as VercelResponse
    );

    expect(warn).toHaveBeenCalledWith('sync/layouts rejected the payload', {
      userId: 'user-1',
      status: 400,
      code: ErrorCode.VALIDATION_ERROR,
      reason: null,
      field: 'value',
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('42');
    warn.mockRestore();
  });
});

describe('PUT — LWW conflict', () => {
  it('creates a new entry on first write', async () => {
    const res = makeRes();
    await handler(putReq({ value: 'v1', modifiedAt: 1000 }), res as unknown as VercelResponse);
    expect(res._status).toBe(200);
  });

  it('accepts a write whose modifiedAt is strictly newer than the existing entry', async () => {
    await handler(
      putReq({ value: 'v1', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );
    const res = makeRes();
    await handler(putReq({ value: 'v2', modifiedAt: 2000 }), res as unknown as VercelResponse);
    expect(res._status).toBe(200);
  });

  it('rejects with 409 and returns the stored envelope when the remote copy is newer', async () => {
    await handler(
      putReq({ value: 'newer', modifiedAt: 5000 }),
      makeRes() as unknown as VercelResponse
    );
    const res = makeRes();
    await handler(putReq({ value: 'stale', modifiedAt: 1000 }), res as unknown as VercelResponse);
    expect(res._status).toBe(409);
    const body = res._body as {
      code: string;
      stored: { value: string; modifiedAt: number };
      indexEntry: { modifiedAt: number };
    };
    expect(body.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(body.stored.value).toBe('newer');
    expect(body.stored.modifiedAt).toBe(5000);
    expect(body.indexEntry.modifiedAt).toBe(5000);
  });
});

describe('PUT — equal-ms tiebreaker', () => {
  it('is deterministic and complementary across arrival orderings', async () => {
    await handler(
      putReq({ value: 'aardvark', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );
    const res1 = makeRes();
    await handler(putReq({ value: 'zebra', modifiedAt: 1000 }), res1 as unknown as VercelResponse);

    mockRedis.reset();
    blobStore.clear();
    await handler(
      putReq({ value: 'zebra', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );
    const res2 = makeRes();
    await handler(
      putReq({ value: 'aardvark', modifiedAt: 1000 }),
      res2 as unknown as VercelResponse
    );

    const statuses = [res1._status, res2._status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  it('answers a repeat of the stored write with the success shape, and writes nothing', async () => {
    const { putJson } = await import('../../_lib/blobStore');
    const first = makeRes();
    await handler(putReq({ value: 'same', modifiedAt: 1000 }), first as unknown as VercelResponse);
    expect(putJson).toHaveBeenCalledTimes(1);
    expect(mockRedis.pipeline).toHaveBeenCalledTimes(1);

    const res = makeRes();
    await handler(putReq({ value: 'same', modifiedAt: 1000 }), res as unknown as VercelResponse);
    expect(res._status).toBe(200);
    expect(res._body).toEqual({
      envelope: { value: 'same', modifiedAt: 1000, schemaVersion: 1 },
      indexEntry: { modifiedAt: 1000, sizeBytes: 4 },
    });
    expect(res._body).toEqual(first._body);
    expect(putJson).toHaveBeenCalledTimes(1);
    expect(mockRedis.pipeline).toHaveBeenCalledTimes(1);
    expect(recordSyncCommit).toHaveBeenCalledTimes(1);
  });

  // A read puts the body in the CDN, which then serves it over the next save.
  it('knows a repeat of the stored write by the tag of the blob, and reads no body', async () => {
    const { getTaggedJson, holdsJson, putJson } = await import('../../_lib/blobStore');
    const first = makeRes();
    await handler(putReq({ value: 'same', modifiedAt: 5000 }), first as unknown as VercelResponse);
    vi.mocked(getTaggedJson).mockClear();
    vi.mocked(putJson).mockClear();
    vi.mocked(holdsJson).mockResolvedValueOnce(true);

    const res = makeRes();
    await handler(putReq({ value: 'same', modifiedAt: 5000 }), res as unknown as VercelResponse);

    expect(res._status).toBe(200);
    expect(res._body).toEqual(first._body);
    const stored = { value: 'same', modifiedAt: 5000, schemaVersion: 1 };
    expect(holdsJson).toHaveBeenLastCalledWith([...blobStore.keys()][0], stored);
    expect(getTaggedJson).not.toHaveBeenCalled();
    expect(putJson).not.toHaveBeenCalled();
  });

  it('repairs index/blob divergence: a missing blob skips the tiebreaker and lets the candidate write through', async () => {
    await handler(
      putReq({ value: 'first', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );
    blobStore.clear();

    const res = makeRes();
    await handler(putReq({ value: 'second', modifiedAt: 1000 }), res as unknown as VercelResponse);
    expect(res._status).toBe(200);

    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    const body = getRes._body as { envelope: FakeEnvelope };
    expect(body.envelope.value).toBe('second');
  });

  // Two racing writes can leave the previous body under the newer entry for
  // good. Both directions, since the hash of one of the two values is the higher.
  it.each([
    ['one', 'two'],
    ['two', 'one'],
  ])(
    'accepts a repeat of the stored write when the read returns the body before it (%s, then %s)',
    async (previous, current) => {
      const { getTaggedJson } = await import('../../_lib/blobStore');
      await handler(
        putReq({ value: previous, modifiedAt: 1000 }),
        makeRes() as unknown as VercelResponse
      );
      const [previousBody] = blobStore.values();
      await handler(
        putReq({ value: current, modifiedAt: 2000 }),
        makeRes() as unknown as VercelResponse
      );

      vi.mocked(getTaggedJson).mockResolvedValueOnce({
        value: previousBody,
        tagMatches: true,
        uploadedAt: Date.now(),
      });
      const res = makeRes();
      await handler(putReq({ value: current, modifiedAt: 2000 }), res as unknown as VercelResponse);
      expect(res._status).toBe(200);
      expect(res._body).toEqual({
        envelope: { value: current, modifiedAt: 2000, schemaVersion: 1 },
        indexEntry: { modifiedAt: 2000, sizeBytes: 3 },
      });
      expect([...blobStore.values()]).toEqual([
        { value: current, modifiedAt: 2000, schemaVersion: 1 },
      ]);
    }
  );
});

// Each writer stores the body first and the entry a moment later.
describe('PUT between the body and the entry of a newer save', () => {
  // Both directions, since the hash of one of the two values is the higher.
  it.each([
    ['one', 'two'],
    ['two', 'one'],
  ])('refuses a repeat of the save before it (%s, then %s)', async (value, newer) => {
    const { putJson } = await import('../../_lib/blobStore');
    const put = async (body: string, modifiedAt: number): Promise<MockRes> => {
      const res = makeRes();
      await handler(putReq({ value: body, modifiedAt }), res as unknown as VercelResponse);
      return res;
    };
    await put(value, 1000);
    const replies: MockRes[] = [];
    vi.mocked(putJson).mockImplementationOnce(async (path, stored) => {
      blobStore.set(path, stored);
      replies.push(await put(value, 1000));
      return {} as Awaited<ReturnType<typeof putJson>>;
    });
    expect((await put(newer, 2000))._status).toBe(200);

    const current = { value: newer, modifiedAt: 2000, schemaVersion: 1 };
    expect(replies.map((res) => res._status)).toEqual([409]);
    expect(replies[0]._body).toMatchObject({ stored: current });
    expect([...blobStore.values()]).toEqual([current]);
  });
});

describe('a body with another tag than the blob', () => {
  const MINUTE = 60_000;
  const asRes = (res: MockRes) => res as unknown as VercelResponse;
  const envelope = (value: string, modifiedAt: number): FakeEnvelope => ({
    value,
    modifiedAt,
    schemaVersion: 1,
  });

  /** The store holds `v2` at 2000, and the next read gets `body` instead. */
  async function serveInstead(body: FakeEnvelope, blobAgeMs: number): Promise<void> {
    await handler(putReq({ value: 'v2', modifiedAt: 2000 }), asRes(makeRes()));
    const { getTaggedJson, putJson } = await import('../../_lib/blobStore');
    vi.mocked(putJson).mockClear();
    vi.mocked(getTaggedJson).mockResolvedValueOnce({
      value: body,
      tagMatches: false,
      uploadedAt: Date.now() - blobAgeMs,
    });
  }

  async function send(req: VercelRequest): Promise<MockRes> {
    const res = makeRes();
    await handler(req, asRes(res));
    return res;
  }

  it.each([
    ['the version before', envelope('v1', 1000)],
    ['another body with the same time', envelope('v1', 2000)],
  ])('answers a GET with %s, marked as stale', async (_name, body) => {
    await serveInstead(body, 4 * MINUTE);

    const res = await send(makeReq({ method: 'GET' }));
    expect(res._status).toBe(200);
    expect(res._headers['X-Sync-Stale']).toBe('1');
    expect(res._body).toEqual({
      envelope: body,
      indexEntry: { modifiedAt: 2000, sizeBytes: 2 },
    });

    const next = await send(makeReq({ method: 'GET' }));
    expect(next._headers).not.toHaveProperty('X-Sync-Stale');
    expect(next._body).toMatchObject({ envelope: envelope('v2', 2000) });
  });

  it('refuses an upload older than the entry with that body, marked as stale', async () => {
    await serveInstead(envelope('v1', 1000), 0);

    const res = await send(putReq({ value: 'late', modifiedAt: 1500 }));
    expect(res._status).toBe(409);
    expect(res._headers['X-Sync-Stale']).toBe('1');
    expect(res._body).toMatchObject({
      stored: envelope('v1', 1000),
      indexEntry: { modifiedAt: 2000 },
    });
  });

  // The body from before the entry's time says nothing about a tie. One with the
  // same time does: the hash of 'v2' is higher than the hash of 'v1'.
  it.each([
    ['v2', 'the version before', envelope('v1', 1000)],
    ['other', 'the version before', envelope('v1', 1000)],
    ['v2', 'a body that it beats', envelope('v1', 2000)],
  ])('stores a tie (upload of %s, the CDN has %s)', async (value, _name, body) => {
    await serveInstead(body, 0);

    const res = await send(putReq({ value, modifiedAt: 2000 }));
    expect(res._status).toBe(200);
    expect(res._headers).not.toHaveProperty('X-Sync-Stale');
    expect(res._body).toEqual({
      envelope: envelope(value, 2000),
      indexEntry: { modifiedAt: 2000, sizeBytes: value.length },
    });
    expect([...blobStore.values()]).toEqual([envelope(value, 2000)]);
  });

  // The upload was stored, and then something else was. That can be a newer save
  // whose entry is still to come, so a second write could go over it.
  it('answers a repeat of the save that the CDN has with 200, and writes nothing', async () => {
    await serveInstead(envelope('v1', 2000), 0);

    const res = await send(putReq({ value: 'v1', modifiedAt: 2000 }));
    expect(res._status).toBe(200);
    expect(res._body).toMatchObject({ envelope: envelope('v1', 2000) });
    expect([...blobStore.values()]).toEqual([envelope('v2', 2000)]);
  });

  it('refuses an upload that loses a tie against the save that the CDN has', async () => {
    await serveInstead(envelope('v1', 2000), 0);

    const res = await send(putReq({ value: 'late', modifiedAt: 2000 }));
    expect(res._status).toBe(409);
    expect(res._headers['X-Sync-Stale']).toBe('1');
    expect(res._body).toMatchObject({ stored: envelope('v1', 2000) });
    expect([...blobStore.values()]).toEqual([envelope('v2', 2000)]);
  });

  // A CDN reply can have no tag at all. A mark on every one of them would make
  // each open device read the whole manifest on every poll.
  describe('of a blob that is 5 minutes old', () => {
    it('serves the body without the mark, and logs it', async () => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
      await serveInstead(envelope('v2', 2000), 5 * MINUTE);

      const res = await send(makeReq({ method: 'GET' }));
      expect(res._status).toBe(200);
      expect(res._headers).not.toHaveProperty('X-Sync-Stale');
      expect(res._body).toMatchObject({ envelope: envelope('v2', 2000) });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith('sync/layouts served a body with another tag', {
        userId: 'user-1',
        blobAgeMs: expect.any(Number),
      });
      warn.mockRestore();
    });

    it('sends the body with a 409, and lets it decide a tie', async () => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
      await serveInstead(envelope('v2', 2000), 5 * MINUTE);
      const older = await send(putReq({ value: 'late', modifiedAt: 1500 }));
      expect(older._status).toBe(409);
      expect(older._headers).not.toHaveProperty('X-Sync-Stale');
      expect(older._body).toMatchObject({ stored: envelope('v2', 2000) });

      await serveInstead(envelope('v2', 2000), 5 * MINUTE);
      const { putJson } = await import('../../_lib/blobStore');
      expect((await send(putReq({ value: 'v2', modifiedAt: 2000 })))._status).toBe(200);
      expect(putJson).not.toHaveBeenCalled();
      warn.mockRestore();
    });
  });

  // An old race can leave this state for good, so a mark here would never end.
  it('serves a body that is older than the entry when its tag is right', async () => {
    await handler(putReq({ value: 'v2', modifiedAt: 2000 }), asRes(makeRes()));
    for (const path of blobStore.keys()) blobStore.set(path, envelope('v1', 1000));

    const res = await send(makeReq({ method: 'GET' }));
    expect(res._status).toBe(200);
    expect(res._headers).not.toHaveProperty('X-Sync-Stale');
    expect(res._body).toMatchObject({ envelope: envelope('v1', 1000) });
  });
});

describe('DELETE and tombstone protection', () => {
  it('tombstones a live entry and deletes its blob, returning 204', async () => {
    await handler(
      putReq({ value: 'v1', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );
    const res = makeRes();
    await handler(makeReq({ method: 'DELETE' }), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    const blobStoreMod = await import('../../_lib/blobStore');
    expect(blobStoreMod.deleteBlob).toHaveBeenCalledTimes(1);
  });

  it('is idempotent (204) when nothing ever existed, and writes a tombstone', async () => {
    const res = makeRes();
    await handler(makeReq({ method: 'DELETE' }), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    expect(getRes._status).toBe(410);
  });

  it('is idempotent on repeated DELETE and skips deleteBlob when already tombstoned', async () => {
    const blobStoreMod = await import('../../_lib/blobStore');
    const deleteBlobMock = blobStoreMod.deleteBlob as ReturnType<typeof vi.fn>;

    await handler(
      putReq({ value: 'v1', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );
    await handler(makeReq({ method: 'DELETE' }), makeRes() as unknown as VercelResponse);
    expect(deleteBlobMock).toHaveBeenCalledTimes(1);

    const res = makeRes();
    await handler(makeReq({ method: 'DELETE' }), res as unknown as VercelResponse);
    expect(res._status).toBe(204);
    expect(deleteBlobMock).toHaveBeenCalledTimes(1);
  });

  it('blocks resurrection: a stale PUT older than the tombstone gets 410 with the resource-specific message', async () => {
    await handler(
      putReq({ value: 'v1', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );
    // DELETE tombstones at Date.now(), far newer than the modifiedAt values below.
    await handler(makeReq({ method: 'DELETE' }), makeRes() as unknown as VercelResponse);

    const res = makeRes();
    await handler(putReq({ value: 'v2', modifiedAt: 1500 }), res as unknown as VercelResponse);
    expect(res._status).toBe(410);
    const body = res._body as { error: string; code: string; indexEntry: { deletedAt?: number } };
    expect(body.error).toBe(FAKE_DELETED_ERROR);
    expect(body.code).toBe(ErrorCode.NOT_FOUND);
    expect(body.indexEntry.deletedAt).toBeDefined();

    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    expect(getRes._status).toBe(410);
  });

  // A client stamps modifiedAt with its own clock, and the tombstone takes the
  // server's. A device whose clock runs fast must not leave its copy newer than
  // the deletion of that copy.
  it('tombstones after the deleted version when that version is stamped ahead of the server clock', async () => {
    const ahead = Date.now() + 5 * 60 * 60 * 1000;
    await handler(
      putReq({ value: 'v1', modifiedAt: ahead }),
      makeRes() as unknown as VercelResponse
    );
    await handler(makeReq({ method: 'DELETE' }), makeRes() as unknown as VercelResponse);

    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    const body = getRes._body as { indexEntry: { deletedAt?: number } };
    expect(body.indexEntry.deletedAt).toBeGreaterThan(ahead);

    const res = makeRes();
    await handler(putReq({ value: 'v1', modifiedAt: ahead }), res as unknown as VercelResponse);
    expect(res._status).toBe(410);
  });

  it('allows a PUT newer than the tombstone to resurrect the entry', async () => {
    await handler(
      putReq({ value: 'v1', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );
    await handler(makeReq({ method: 'DELETE' }), makeRes() as unknown as VercelResponse);

    const res = makeRes();
    await handler(
      putReq({ value: 'v2', modifiedAt: Date.now() + 60_000 }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
  });
});

describe('DELETE with the time of the delete', () => {
  const PATH = 'users/user-1/layouts/fake-item-1.json';
  const INDEX = userIndexKey('user-1', 'layouts');
  const NOW = 1_800_000_000_000;

  async function send(req: VercelRequest): Promise<MockRes> {
    const res = makeRes();
    await handler(req, res as unknown as VercelResponse);
    return res;
  }
  const put = (value: string, modifiedAt: number) => send(putReq({ value, modifiedAt }));
  const del = (deletedAt: number | string) =>
    send(makeReq({ method: 'DELETE', deletedAt: String(deletedAt) }));
  const entry = (): unknown =>
    JSON.parse(mockRedis.hashes.get(INDEX)?.get('fake-item-1') ?? 'null') as unknown;
  const tombstoneAt = (at: number) => ({ modifiedAt: at, sizeBytes: 0, deletedAt: at });

  function beforeIndexWrite(during: () => Promise<unknown>): void {
    const write = mockRedis.eval.getMockImplementation();
    mockRedis.eval.mockImplementationOnce(async (...args) => {
      await during();
      return write?.(...args) ?? 0;
    });
  }

  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
  });

  afterEach(() => {
    vi.mocked(Date.now).mockRestore();
  });

  it('deletes an older edit, with the time of the delete', async () => {
    await put('v1', 1000);

    expect((await del(2000))._status).toBe(204);
    expect(entry()).toEqual(tombstoneAt(2000));
    expect(blobStore.has(PATH)).toBe(false);
    expect(recordSyncCommit).toHaveBeenLastCalledWith('layouts', 'delete');
  });

  it.each([
    ['now', 1000, NOW],
    ['just after an edit that is ahead of the server clock', NOW + 5000, NOW + 5001],
  ])('limits a time in the far future to %s', async (_name, modifiedAt, expected) => {
    await put('v1', modifiedAt);

    expect((await del(NOW + 1e9))._status).toBe(204);
    expect(entry()).toEqual(tombstoneAt(expected));
  });

  it('keeps an edit that is later than the delete, and answers 409 with it', async () => {
    await put('renamed', 3000);
    recordSyncCommit.mockClear();

    const res = await del(2000);
    expect(res._status).toBe(409);
    expect(res._body).toEqual({
      error: 'A newer version already exists.',
      code: ErrorCode.VALIDATION_ERROR,
      stored: { value: 'renamed', modifiedAt: 3000, schemaVersion: 1 },
      indexEntry: { modifiedAt: 3000, sizeBytes: 7 },
    });
    expect(entry()).toEqual({ modifiedAt: 3000, sizeBytes: 7 });
    expect(blobStore.has(PATH)).toBe(true);
    expect(recordSyncCommit).not.toHaveBeenCalled();
  });

  it('lets the delete win when both times are equal', async () => {
    await put('v1', 2000);

    expect((await del(2000))._status).toBe(204);
    expect(entry()).toEqual(tombstoneAt(2000));
    expect(blobStore.has(PATH)).toBe(false);
    expect((await put('v1', 2000))._status).toBe(410);
  });

  it('moves the time of an earlier delete only to a later one', async () => {
    await put('v1', 1000);
    await del(2000);
    recordSyncCommit.mockClear();

    expect((await del(3000))._status).toBe(204);
    expect(entry()).toEqual(tombstoneAt(3000));
    expect((await del(2500))._status).toBe(204);
    expect(entry()).toEqual(tombstoneAt(3000));
    expect(recordSyncCommit).not.toHaveBeenCalled();
  });

  it.each([
    ['the time of the delete', 2000, 2000],
    ['now for a later time', NOW + 5000, NOW],
  ])('gives an item that the account never had %s', async (_name, deletedAt, expected) => {
    expect((await del(deletedAt))._status).toBe(204);
    expect(entry()).toEqual(tombstoneAt(expected));
  });

  it('compares again when a later PUT lands between the read and the write', async () => {
    await put('v1', 1000);
    beforeIndexWrite(() => put('v2', 3000));

    const res = await del(2000);
    expect(res._status).toBe(409);
    expect(res._body).toMatchObject({
      stored: { value: 'v2', modifiedAt: 3000 },
      indexEntry: { modifiedAt: 3000 },
    });
    expect(entry()).toEqual({ modifiedAt: 3000, sizeBytes: 2 });
    expect(blobStore.get(PATH)).toMatchObject({ value: 'v2' });
  });

  it('deletes an earlier PUT that lands between the read and the write', async () => {
    await put('v1', 1000);
    beforeIndexWrite(() => put('v2', 1500));

    expect((await del(2000))._status).toBe(204);
    expect(entry()).toEqual(tombstoneAt(2000));
    expect(blobStore.has(PATH)).toBe(false);
  });

  it('keeps the file of a later PUT that lands right after the tombstone', async () => {
    await put('v1', 1000);
    vi.mocked(getTaggedJson).mockImplementationOnce(async (path) => {
      const value = blobStore.get(path);
      await put('v2', 3000);
      return { value, tagMatches: true, uploadedAt: NOW };
    });

    await del(2000);
    expect(entry()).toEqual({ modifiedAt: 3000, sizeBytes: 2 });
    expect(blobStore.get(PATH)).toMatchObject({ value: 'v2' });
  });

  it('keeps the file of a later PUT that has not written its entry yet', async () => {
    await put('v1', 1000);
    vi.mocked(putJson).mockImplementationOnce(async (path, value) => {
      blobStore.set(path, value);
      await del(2000);
      return {} as Awaited<ReturnType<typeof putJson>>;
    });

    expect((await put('v2', 3000))._status).toBe(200);
    expect(entry()).toEqual({ modifiedAt: 3000, sizeBytes: 2 });
    expect(blobStore.get(PATH)).toMatchObject({ value: 'v2' });
  });

  it('asks for another try while the CDN serves the body from before a new file', async () => {
    await put('v1', 1000);
    const before = blobStore.get(PATH);
    await put('v2', 1500);
    const serveOld = (uploadedAt: number) =>
      vi
        .mocked(getTaggedJson)
        .mockResolvedValueOnce({ value: before, tagMatches: false, uploadedAt });

    serveOld(NOW - 59_000);
    expect((await del(2000))._status).toBe(503);
    expect(entry()).toEqual(tombstoneAt(2000));
    expect(blobStore.get(PATH)).toMatchObject({ value: 'v2' });

    serveOld(NOW - 60_000);
    expect((await del(2000))._status).toBe(204);
    expect(blobStore.has(PATH)).toBe(false);
  });

  it.each([
    ['replaces the file', true],
    ['stores the first file', false],
  ])('asks for another try when an earlier PUT %s before the index read', async (_name, had) => {
    if (had) await put('v1', 1000);
    vi.mocked(headBlob).mockImplementationOnce(async (path) => {
      const etag = JSON.stringify(blobStore.get(path));
      await put('v2', 1500);
      return had ? ({ etag } as Awaited<ReturnType<typeof headBlob>>) : null;
    });

    expect((await del(2000))._status).toBe(503);
    expect(entry()).toEqual(tombstoneAt(2000));
    expect((await del(2000))._status).toBe(204);
    expect(entry()).toEqual(tombstoneAt(2000));
    expect(blobStore.has(PATH)).toBe(false);
  });

  it.each(['{"modifiedAt":1,"sizeBytes":0,"deletedAt":null}', 'not-json'])(
    'deletes an item with the malformed record %s',
    async (record) => {
      await put('v1', 1000);
      mockRedis.hashes.get(INDEX)?.set('fake-item-1', record);

      expect((await del(2000))._status).toBe(204);
      expect(entry()).toEqual(tombstoneAt(2000));
      expect(blobStore.has(PATH)).toBe(false);
    }
  );

  it('removes the file at the next try when the store failed after the tombstone', async () => {
    await put('v1', 1000);
    vi.mocked(deleteBlobIfMatch).mockRejectedValueOnce(new Error('blob store unavailable'));

    expect((await del(2000))._status).toBe(500);
    expect(blobStore.has(PATH)).toBe(true);
    expect((await del(2000))._status).toBe(204);
    expect(entry()).toEqual(tombstoneAt(2000));
    expect(blobStore.has(PATH)).toBe(false);
  });

  it('answers 204 when the file disappears between the read and the delete', async () => {
    await put('v1', 1000);
    const actual = await vi.importActual<typeof BlobStore>('../../_lib/blobStore');
    vi.mocked(deleteBlobIfMatch).mockImplementationOnce((path, etag) => {
      blobStore.delete(path);
      return actual.deleteBlobIfMatch(path, etag);
    });
    vi.mocked(sdkDel).mockRejectedValueOnce(new BlobError('The specified key does not exist.'));
    vi.mocked(sdkHead).mockRejectedValueOnce(new BlobNotFoundError());
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined);

    expect((await del(2000))._status).toBe(204);
    expect(entry()).toEqual(tombstoneAt(2000));
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  describe('of a file that the server reads from the store', () => {
    const CUT_OFF = '{"value":"v1","modif';

    async function serve(
      answer: () => Promise<Response>,
      { uploadedAt = NOW }: { uploadedAt?: number } = {}
    ): Promise<void> {
      const actual = await vi.importActual<typeof BlobStore>('../../_lib/blobStore');
      vi.mocked(getTaggedJson).mockImplementationOnce(actual.getTaggedJson);
      vi.mocked(sdkHead).mockResolvedValueOnce({
        url: 'https://blob/x.json',
        etag: '"abc"',
        uploadedAt: new Date(uploadedAt),
      } as Awaited<ReturnType<typeof sdkHead>>);
      vi.stubGlobal('fetch', vi.fn(answer));
    }
    const body = (text: string, etag = '"abc"') =>
      Promise.resolve(new Response(text, { headers: { etag } }));

    beforeEach(async () => {
      await put('v1', 1000);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it.each([
      ['cut off JSON', CUT_OFF],
      ['no content', ''],
      ['the JSON value null', 'null'],
    ])('removes a file with %s', async (_name, text) => {
      await serve(() => body(text));

      expect((await del(2000))._status).toBe(204);
      expect(entry()).toEqual(tombstoneAt(2000));
      expect(blobStore.has(PATH)).toBe(false);
    });

    it('keeps a whole file with a later edit', async () => {
      await serve(() => body('{"value":"v2","modifiedAt":3000,"schemaVersion":1}'));

      expect((await del(2000))._status).toBe(204);
      expect(blobStore.has(PATH)).toBe(true);
    });

    it.each([CUT_OFF, '', 'null'])(
      'answers 409 with no copy when the entry is later than the delete and the file is "%s"',
      async (text) => {
        await put('v2', 3000);
        await serve(() => body(text));

        const res = await del(2000);
        expect(res._status).toBe(409);
        expect(res._body).toMatchObject({ stored: null, indexEntry: { modifiedAt: 3000 } });
        expect(entry()).toEqual({ modifiedAt: 3000, sizeBytes: 2 });
        expect(blobStore.has(PATH)).toBe(true);
      }
    );

    it('gives an error for a later entry when the store does not answer', async () => {
      await put('v2', 3000);
      await serve(() => Promise.reject(new TypeError('fetch failed')));

      expect((await del(2000))._status).toBe(500);
      expect(blobStore.has(PATH)).toBe(true);
    });

    it('keeps the file that a new save puts in place of a damaged one', async () => {
      await serve(() => {
        blobStore.set(PATH, { value: 'v2', modifiedAt: 3000, schemaVersion: 1 });
        return body(CUT_OFF);
      });

      expect((await del(2000))._status).toBe(503);
      expect(blobStore.get(PATH)).toMatchObject({ value: 'v2' });
    });

    it.each([CUT_OFF, 'null'])(
      'asks for another try while the damaged body %s can hide a new file',
      async (text) => {
        await serve(() => body(text, '"old"'), { uploadedAt: NOW - 59_000 });
        expect((await del(2000))._status).toBe(503);
        expect(blobStore.has(PATH)).toBe(true);

        await serve(() => body(text, '"old"'), { uploadedAt: NOW - 60_000 });
        expect((await del(2000))._status).toBe(204);
        expect(blobStore.has(PATH)).toBe(false);
      }
    );

    it.each([
      ['does not answer', () => Promise.reject(new TypeError('fetch failed'))],
      ['answers 503', () => Promise.resolve(new Response(CUT_OFF, { status: 503 }))],
      [
        'stops in the middle of the file',
        () =>
          Promise.resolve(
            new Response(
              new ReadableStream({
                start: (controller) => controller.error(new TypeError('terminated')),
              })
            )
          ),
      ],
    ])('gives an error and removes nothing when the store %s', async (_name, answer) => {
      await serve(answer);

      expect((await del(2000))._status).toBe(500);
      expect(blobStore.has(PATH)).toBe(true);
      expect(deleteBlobIfMatch).not.toHaveBeenCalled();
    });
  });

  it('answers 503 when the entry changes at each try, and keeps the item', async () => {
    await put('v1', 1000);
    for (let i = 0; i < 5; i++) mockRedis.eval.mockResolvedValueOnce(0);

    expect((await del(2000))._status).toBe(503);
    expect(entry()).toEqual({ modifiedAt: 1000, sizeBytes: 2 });
    expect(blobStore.has(PATH)).toBe(true);
  });

  it('leaves no record when the account is deleted meanwhile', async () => {
    await put('v1', 1000);
    mockRedis.store.set(accountDeletionKey('user-1'), '1');

    expect((await del(2000))._status).toBe(401);
    expect(mockRedis.hashes.has(INDEX)).toBe(false);
    expect(blobStore.has(PATH)).toBe(false);
  });

  it.each(['', ' ', 'yesterday', 'NaN', 'Infinity', '1000, 2000'])(
    'answers 400 to the time "%s", and keeps the item',
    async (deletedAt) => {
      await put('v1', 1000);

      const res = await del(deletedAt);
      expect(res._status).toBe(400);
      expect(res._body).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
      expect(entry()).toEqual({ modifiedAt: 1000, sizeBytes: 2 });
      expect(blobStore.has(PATH)).toBe(true);
    }
  );
});

describe('PUT — quota enforcement', () => {
  it('rejects 413 with a bytes reason when a single write exceeds the per-kind byte cap', async () => {
    const res = makeRes();
    // fakeConfig.kind is 'layouts': maxBytes is 10 * 1024 * 1024 (api/_lib/quota.ts).
    await handler(
      putReq({ value: 'x', modifiedAt: 1000, sizeBytes: 11 * 1024 * 1024 }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(413);
    const body = res._body as { code: string; error: string };
    expect(body.code).toBe(ErrorCode.SIZE_LIMIT);
    expect(body.error).toBe('Quota exceeded (bytes): 11534336 of 10485760.');

    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    expect(getRes._status).toBe(404);
  });

  it('rejects 413 with a count reason once the per-kind item cap (100) is exceeded', async () => {
    for (let i = 0; i < 100; i++) {
      const res = makeRes();
      await handler(
        putReq({ id: `item-${i}`, value: 'v', modifiedAt: 1000 }),
        res as unknown as VercelResponse
      );
      expect(res._status).toBe(200);
    }

    const res = makeRes();
    await handler(
      putReq({ id: 'item-100', value: 'v', modifiedAt: 1000 }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(413);
    const body = res._body as { code: string; error: string };
    expect(body.code).toBe(ErrorCode.SIZE_LIMIT);
    expect(body.error).toBe('Quota exceeded (count): 101 of 100.');
  }, 20_000);
});

describe('PUT — blob write failure', () => {
  it('does not create an index entry when the blob write fails on first write', async () => {
    const blobStoreMod = await import('../../_lib/blobStore');
    (blobStoreMod.putJson as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('blob store unavailable')
    );

    const res = makeRes();
    await handler(putReq({ value: 'v1', modifiedAt: 1000 }), res as unknown as VercelResponse);
    expect(res._status).toBe(500);

    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    expect(getRes._status).toBe(404);
  });

  it('leaves the prior envelope and index entry untouched when an overwrite blob write fails', async () => {
    await handler(
      putReq({ value: 'original', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );

    const blobStoreMod = await import('../../_lib/blobStore');
    (blobStoreMod.putJson as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('blob store unavailable')
    );

    const res = makeRes();
    await handler(putReq({ value: 'updated', modifiedAt: 2000 }), res as unknown as VercelResponse);
    expect(res._status).toBe(500);

    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    expect(getRes._status).toBe(200);
    const body = getRes._body as { envelope: FakeEnvelope; indexEntry: { modifiedAt: number } };
    expect(body.envelope.value).toBe('original');
    expect(body.envelope.modifiedAt).toBe(1000);
    expect(body.indexEntry.modifiedAt).toBe(1000);
  });
});

describe('a request that names the account of its page', () => {
  const asRes = (res: MockRes) => res as unknown as VercelResponse;

  it('refuses a PUT for another account, and writes nothing', async () => {
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        account: 'user-2',
        body: { thing: { value: 'v1' }, modifiedAt: 1000 },
      }),
      asRes(res)
    );

    expect(res._status).toBe(409);
    expect(res._body).toMatchObject({ code: ErrorCode.ACCOUNT_MISMATCH });
    expect(putJson).not.toHaveBeenCalled();
    expect(await mockRedis.hgetall(userIndexKey('user-1', 'layouts'))).toEqual({});
    expect(recordSyncCommit).not.toHaveBeenCalled();
  });

  it('refuses a DELETE for another account, and keeps the item', async () => {
    await handler(putReq({ value: 'v1', modifiedAt: 1000 }), asRes(makeRes()));
    vi.clearAllMocks();

    const res = makeRes();
    await handler(makeReq({ method: 'DELETE', account: 'user-2' }), asRes(res));

    expect(res._status).toBe(409);
    expect(res._body).toMatchObject({ code: ErrorCode.ACCOUNT_MISMATCH });
    expect(deleteBlob).not.toHaveBeenCalled();
    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), asRes(getRes));
    expect(getRes._status).toBe(200);
  });

  it('refuses a GET for another account, and sends no item', async () => {
    await handler(putReq({ value: 'v1', modifiedAt: 1000 }), asRes(makeRes()));

    const res = makeRes();
    await handler(makeReq({ method: 'GET', account: 'user-2' }), asRes(res));
    expect(res._status).toBe(409);
    expect(res._body).toMatchObject({ code: ErrorCode.ACCOUNT_MISMATCH });
    expect(res._body).not.toHaveProperty('envelope');
  });

  it('takes a PUT and a DELETE that name the account of the session', async () => {
    const put = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        account: 'user-1',
        body: { thing: { value: 'v1' }, modifiedAt: 1000 },
      }),
      asRes(put)
    );
    const del = makeRes();
    await handler(makeReq({ method: 'DELETE', account: 'user-1' }), asRes(del));

    expect(put._status).toBe(200);
    expect(del._status).toBe(204);
  });
});

describe('sync commit metrics', () => {
  const asRes = (res: MockRes) => res as unknown as VercelResponse;

  it('counts one put for each accepted write', async () => {
    await handler(putReq({ value: 'v1', modifiedAt: 1000 }), asRes(makeRes()));
    await handler(putReq({ value: 'v2', modifiedAt: 2000 }), asRes(makeRes()));

    expect(recordSyncCommit.mock.calls).toEqual([
      ['layouts', 'put'],
      ['layouts', 'put'],
    ]);
  });

  it('counts no put for a rejected, conflicting or failed write', async () => {
    await handler(putReq({ value: 'newer', modifiedAt: 5000 }), asRes(makeRes()));
    recordSyncCommit.mockClear();

    await handler(
      makeReq({ method: 'PUT', body: { thing: { value: 42 }, modifiedAt: 6000 } }),
      asRes(makeRes())
    );
    await handler(putReq({ value: 'stale', modifiedAt: 1000 }), asRes(makeRes()));
    const blobStoreMod = await import('../../_lib/blobStore');
    (blobStoreMod.putJson as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('blob store unavailable')
    );
    await handler(putReq({ value: 'later', modifiedAt: 7000 }), asRes(makeRes()));

    expect(recordSyncCommit).not.toHaveBeenCalled();
  });

  it('counts a delete for a live entry and for one that never existed', async () => {
    await handler(putReq({ id: 'live', value: 'v1', modifiedAt: 1000 }), asRes(makeRes()));
    recordSyncCommit.mockClear();

    await handler(makeReq({ method: 'DELETE', id: 'live' }), asRes(makeRes()));
    await handler(makeReq({ method: 'DELETE', id: 'never' }), asRes(makeRes()));

    expect(recordSyncCommit.mock.calls).toEqual([
      ['layouts', 'delete'],
      ['layouts', 'delete'],
    ]);
  });

  it('counts no delete when the entry is already a tombstone', async () => {
    await handler(makeReq({ method: 'DELETE' }), asRes(makeRes()));
    recordSyncCommit.mockClear();

    await handler(makeReq({ method: 'DELETE' }), asRes(makeRes()));

    expect(recordSyncCommit).not.toHaveBeenCalled();
  });
});

describe('id validation', () => {
  it('returns 400 for an id the resource config rejects', async () => {
    const res = makeRes();
    await handler(makeReq({ method: 'GET', id: 'Not Valid!' }), res as unknown as VercelResponse);
    expect(res._status).toBe(400);
    const body = res._body as { error: string };
    expect(body.error).toBe(FAKE_INVALID_ID_ERROR);
  });
});

describe('an account that is deleted while a request writes', () => {
  const PATH = 'users/user-1/layouts/fake-item-1.json';
  const INDEX = userIndexKey('user-1', 'layouts');
  const UPDATED_AT = userIndexUpdatedAtKey('user-1');

  /** What `DELETE /api/sync/account` does first. */
  function startDeletion(): void {
    mockRedis.store.set(accountDeletionKey('user-1'), '1');
    mockRedis.store.delete(sessionKey('tok'));
  }

  /** Runs `during` after the file is stored and before its index entry is. */
  function whileStoring(during: () => void): void {
    vi.mocked(putJson).mockImplementationOnce(async (path, value) => {
      blobStore.set(path, value);
      during();
      return {
        url: `https://blob/${path}`,
        downloadUrl: `https://blob/${path}?download=1`,
        pathname: path,
        contentType: 'application/json',
        contentDisposition: 'inline',
        etag: '"1"',
      };
    });
  }

  beforeEach(() => {
    mockRedis.store.set(sessionKey('tok'), '{}');
  });

  it('takes a late save back', async () => {
    whileStoring(startDeletion);
    const res = makeRes();
    await handler(putReq({ value: 'late', modifiedAt: 1000 }), res as unknown as VercelResponse);

    expect(res._status).toBe(401);
    expect(blobStore.has(PATH)).toBe(false);
    expect(mockRedis.hashes.has(INDEX)).toBe(false);
    expect(mockRedis.store.has(UPDATED_AT)).toBe(false);
    expect(recordSyncCommit).not.toHaveBeenCalled();
  });

  it('leaves no record of a late delete', async () => {
    await handler(
      putReq({ value: 'hello', modifiedAt: 1000 }),
      makeRes() as unknown as VercelResponse
    );
    vi.mocked(deleteBlob).mockImplementationOnce(async (path) => {
      blobStore.delete(path);
      startDeletion();
      mockRedis.hashes.delete(INDEX);
    });
    const res = makeRes();
    await handler(makeReq({ method: 'DELETE' }), res as unknown as VercelResponse);

    expect(res._status).toBe(401);
    expect(mockRedis.hashes.has(INDEX)).toBe(false);
    expect(mockRedis.store.has(UPDATED_AT)).toBe(false);
  });

  it('leaves no record of a late delete of an item that the account never had', async () => {
    startDeletion();
    const res = makeRes();
    await handler(makeReq({ method: 'DELETE' }), res as unknown as VercelResponse);

    expect(res._status).toBe(401);
    expect(mockRedis.hashes.has(INDEX)).toBe(false);
    expect(mockRedis.store.has(UPDATED_AT)).toBe(false);
  });

  it('keeps a save when the person only signed out', async () => {
    whileStoring(() => mockRedis.store.delete(sessionKey('tok')));
    const res = makeRes();
    await handler(putReq({ value: 'kept', modifiedAt: 1000 }), res as unknown as VercelResponse);

    expect(res._status).toBe(200);
    expect(blobStore.has(PATH)).toBe(true);
    expect(mockRedis.hashes.get(INDEX)?.has('fake-item-1')).toBe(true);
    expect(mockRedis.store.has(UPDATED_AT)).toBe(true);
  });

  it('keeps a save of somebody who signed in again right after the deletion', async () => {
    mockRedis.store.set(accountDeletionKey('user-1'), '1');
    const res = makeRes();
    await handler(putReq({ value: 'new', modifiedAt: 1000 }), res as unknown as VercelResponse);

    expect(res._status).toBe(200);
    expect(blobStore.has(PATH)).toBe(true);
  });
});
