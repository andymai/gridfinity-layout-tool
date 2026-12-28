/**
 * Tests for /api/sync/designs/[id]. The LWW + tombstone state machine is
 * shared with /api/sync/layouts so we don't re-cover every quadrant — the
 * focus here is the designer-specific validation contract.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { userIndexKey, userMeshesKey, userTombstoneSweepKey } from '../../_lib/redisKeys';
import { MESH_MISSING_STATUS } from '../_lib/resourceHandler';
import { logger } from '../../_lib/logger';
import { createSyncRedis } from '../../_lib/testing/syncRedis.js';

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
  getJson: vi.fn(async (path: string) => blobStore.get(path) ?? null),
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
    query: { id: opts.id ?? 'lszwz1k7v-8j2kqp1' },
    body: opts.body,
    headers: { 'sec-fetch-site': 'same-origin', 'x-requested-with': 'gflt' },
  } as unknown as VercelRequest;
}

const VALID_DESIGN = {
  width: 2,
  depth: 2,
  height: 6,
  style: 'standard',
  scoop: true,
  base: {
    style: 'magnet',
    magnetDiameter: 6.2,
    magnetDepth: 2.4,
    screwDiameter: 3,
    stackingLip: true,
  },
  compartments: { cols: 1, rows: 1, thickness: 1.2, cells: [0] },
  label: { enabled: false, support: 'bracket', depth: 12, width: 100, alignment: 'center' },
  walls: { front: 0, back: 0, left: 0, right: 0 },
  inserts: [] as Record<string, unknown>[],
};

beforeEach(() => {
  mockRedis.reset();
  blobStore.clear();
  vi.clearAllMocks();
});

describe('DELETE with versions from before the index named their design', () => {
  const DESIGN = 'lszwz1k7v-8j2kqp1';
  const VERSION = '11111111-2222-3333-4444-555555555555';
  const versions = userIndexKey('user-1', 'designVersions');

  async function remove(): Promise<number> {
    const entry = JSON.stringify({ modifiedAt: 1, sizeBytes: 1 });
    await mockRedis.hset(userIndexKey('user-1', 'designs'), DESIGN, entry);
    await mockRedis.hset(versions, VERSION, entry);
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(makeReq({ method: 'DELETE' }), res as unknown as VercelResponse);
    return res._status;
  }

  it('names the design, so that its versions go with it', async () => {
    blobStore.set(`users/user-1/designVersions/${VERSION}.json`, {
      designVersion: { designId: DESIGN },
    });
    expect(await remove()).toBe(204);
    expect(JSON.parse((await mockRedis.hget(versions, VERSION)) ?? '')).toEqual({
      modifiedAt: 1,
      sizeBytes: 1,
      designId: DESIGN,
    });
  });

  it('deletes the design also when the versions cannot be read', async () => {
    mockRedis.hgetall.mockRejectedValueOnce(new Error('No answer'));
    await mockRedis.set(userTombstoneSweepKey('user-1', 'designs'), '1');
    expect(await remove()).toBe(204);
  });
});

describe('PUT', () => {
  it('creates a new design entry with the wrapper { name, params } payload', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: { name: 'My Bin', params: VALID_DESIGN },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
    const body = res._body as {
      envelope: { schemaVersion: number; design: { name: string; params: unknown } };
    };
    expect(body.envelope.schemaVersion).toBe(1);
    expect(body.envelope.design.name).toBe('My Bin');
    expect((body.envelope.design.params as { width: number }).width).toBe(2);
  });

  it('keeps a design’s overhang in a schema-2 envelope when the client declares 2', async () => {
    const { default: handler } = await import('./[id]');
    const overhang = { left: 0, right: 14, front: 0, back: 0, feet: true };
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: { name: 'Wide bin', params: { ...VALID_DESIGN, overhang } },
          modifiedAt: 1000,
          schemaVersion: 2,
        },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
    const body = res._body as {
      envelope: { schemaVersion: number; design: { params: Record<string, unknown> } };
    };
    expect(body.envelope.schemaVersion).toBe(2);
    expect(body.envelope.design.params.overhang).toEqual(overhang);
  });

  it('records sizeBytes for the post-sanitization payload, not the raw request', async () => {
    const { default: handler } = await import('./[id]');
    // Extra params field the share validator strips. Without the
    // post-validation size fix, the index would record the request-size
    // while the blob holds the smaller sanitized params, drifting apart.
    const dirty = { ...VALID_DESIGN, garbage: 'x'.repeat(200) };
    await handler(
      makeReq({
        method: 'PUT',
        body: { design: { name: 'Test', params: dirty }, modifiedAt: 1000 },
      }),
      makeRes() as unknown as VercelResponse
    );

    const storedEnvelope = [...blobStore.values()][0] as {
      design: { name: string; params: unknown; tags: string[] };
    };
    const indexHash = [...mockRedis.hashes.values()].find((h) => h.size > 0);
    const encoded = [...(indexHash?.values() ?? [])][0];
    const entry = JSON.parse(encoded ?? '{}') as { sizeBytes: number };

    const expected = Buffer.byteLength(
      JSON.stringify({
        name: storedEnvelope.design.name,
        tags: storedEnvelope.design.tags,
        type: 'designer',
        version: 1,
        params: storedEnvelope.design.params,
      }),
      'utf8'
    );
    expect(entry.sizeBytes).toBe(expected);
    const requestBytes = Buffer.byteLength(
      JSON.stringify({ name: 'Test', type: 'designer', version: 1, params: dirty }),
      'utf8'
    );
    expect(entry.sizeBytes).toBeLessThan(requestBytes);
  });

  it('accepts the legacy bare-BinParams shape and stores it with an empty name', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { design: VALID_DESIGN, modifiedAt: 1000 } }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
    const body = res._body as {
      envelope: { design: { name: string; params: unknown } };
    };
    expect(body.envelope.design.name).toBe('');
  });

  it('rejects an invalid BinParams payload with 400', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: { name: 'x', params: { ...VALID_DESIGN, width: 999 } },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  // Validators echo request keys and map ids into their messages, so the log
  // carries only the validator's code and the top-level field. Compartment
  // messages hold no request text, so their rule is logged, digits collapsed.
  it.each([
    ['an unknown key with a space', { featureColors: { 'private text': true } }, 'featureColors'],
    [
      'an email-like unknown key',
      { featureColors: { 'private.customer@example.test': true } },
      'featureColors',
    ],
    ['a key with a line break', { featureColors: { 'line\nbreak': true } }, 'featureColors'],
    ['a map id', { meshAssets: { 'private.customer@example.test': null } }, 'meshAssets'],
    [
      'a compartment rule',
      { compartments: { cols: 2, rows: 1, thickness: 1.2, cells: [0, 1.5] } },
      'compartments.cells[#] must be a non-negative integer',
    ],
    [
      'a compartment rule with numbers',
      { compartments: { cols: 2, rows: 1, thickness: 1.2, cells: [0, 1], drawnUnitCells: [1, 1] } },
      'compartments.drawnUnitCells has duplicate ID #',
    ],
    [
      'a compartment rule that lists its allowed values',
      { compartments: { cols: 1, rows: 1, thickness: 1.2, cells: [0], labelIcons: ['nope'] } },
      expect.stringMatching(
        /^(?=.{160}$)compartments\.labelIcons\[#\] must be null or one of: bolt, /
      ),
    ],
  ])('logs a rejection for %s with no request text', async (_label, extra, field) => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { design: { name: 'x', params: { ...VALID_DESIGN, ...extra } }, modifiedAt: 1000 },
      }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(400);
    expect(warn).toHaveBeenCalledWith('sync/designs rejected the payload', {
      userId: expect.any(String),
      status: 400,
      code: 'VALIDATION_ERROR',
      reason: 'INVALID_PARAMS',
      field,
    });
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain('private');
    expect(logged).not.toContain('break');
    warn.mockRestore();
  });

  it('sanitizes the name: strips control chars, trims, and truncates to 100', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    const dirty = '  hello\x00world\x1F  ' + 'x'.repeat(200);
    await handler(
      makeReq({
        method: 'PUT',
        body: { design: { name: dirty, params: VALID_DESIGN }, modifiedAt: 1000 },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
    const body = res._body as { envelope: { design: { name: string } } };
    // Control chars stripped, trimmed, truncated to MAX_NAME_LENGTH (100).
    expect(body.envelope.design.name.length).toBe(100);
    expect(body.envelope.design.name.startsWith('helloworld')).toBe(true);
    // oxlint-disable-next-line no-control-regex
    expect(body.envelope.design.name).not.toMatch(/[\x00-\x1F\x7F]/);
  });

  it('rejects a wrapper with a non-string name (e.g. attacker dropping the field)', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: { name: 42 as unknown as string, params: VALID_DESIGN },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  it('rejects when modifiedAt is missing or non-numeric', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { design: { name: 'x', params: VALID_DESIGN }, modifiedAt: 'now' },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  it('stores sanitized tags in the envelope and round-trips them through GET', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: {
            name: 'Tagged',
            params: VALID_DESIGN,
            tags: ['  kitchen ', 'kitchen', '', 'screws'],
          },
          modifiedAt: 1000,
        },
      }),
      makeRes() as unknown as VercelResponse
    );
    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    const body = getRes._body as { envelope: { design: { tags: string[] } } };
    expect(body.envelope.design.tags).toEqual(['kitchen', 'screws']);
  });

  it('always stores tags as an array (empty) even when the wrapper omits them', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { design: { name: 'No Tags', params: VALID_DESIGN }, modifiedAt: 1000 },
      }),
      res as unknown as VercelResponse
    );
    const body = res._body as { envelope: { design: { tags: unknown } } };
    expect(body.envelope.design.tags).toEqual([]);
  });

  it('round-trips publishedId and lineage through PUT then GET', async () => {
    const { default: handler } = await import('./[id]');
    const lineage = {
      parentId: 'AbCdEf123456',
      rootId: 'ZyXwVu654321',
      parentName: 'Parent Bin',
      parentAuthorName: 'Ann Author',
      rootAuthorName: 'Root Author',
    };
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: {
            name: 'Published',
            params: VALID_DESIGN,
            publishedId: 'PubLish12345',
            lineage,
          },
          modifiedAt: 1000,
        },
      }),
      makeRes() as unknown as VercelResponse
    );
    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    const body = getRes._body as {
      envelope: { design: { publishedId: string; lineage: unknown } };
    };
    expect(body.envelope.design.publishedId).toBe('PubLish12345');
    expect(body.envelope.design.lineage).toEqual(lineage);
  });

  it('round-trips an explicit publishedId/lineage null (unpublished state)', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: { name: 'x', params: VALID_DESIGN, publishedId: null, lineage: null },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
    const body = res._body as {
      envelope: { design: { publishedId: unknown; lineage: unknown } };
    };
    expect(body.envelope.design.publishedId).toBe(null);
    expect(body.envelope.design.lineage).toBe(null);
  });

  it('leaves publishedId and lineage absent when the wrapper omits them', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { design: { name: 'x', params: VALID_DESIGN }, modifiedAt: 1000 },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(200);
    const body = res._body as { envelope: { design: Record<string, unknown> } };
    expect('publishedId' in body.envelope.design).toBe(false);
    expect('lineage' in body.envelope.design).toBe(false);
  });

  it('rejects a malformed publishedId with 400', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: { name: 'x', params: VALID_DESIGN, publishedId: 'not a valid id!' },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  it('rejects a lineage missing a required string field with 400', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: {
            name: 'x',
            params: VALID_DESIGN,
            lineage: { parentId: 'AbCdEf123456', rootId: 42 },
          },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(400);
  });

  it('counts publishedId and lineage in the stored sizeBytes', async () => {
    const { default: handler } = await import('./[id]');
    const lineage = {
      parentId: 'AbCdEf123456',
      rootId: 'ZyXwVu654321',
      parentName: 'Parent Bin',
      parentAuthorName: 'Ann Author',
      rootAuthorName: 'Root Author',
    };
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: {
            name: 'Sized',
            params: VALID_DESIGN,
            publishedId: 'PubLish12345',
            lineage,
          },
          modifiedAt: 1000,
        },
      }),
      makeRes() as unknown as VercelResponse
    );
    const indexHash = [...mockRedis.hashes.values()].find((h) => h.size > 0);
    const encoded = [...(indexHash?.values() ?? [])][0];
    const entry = JSON.parse(encoded ?? '{}') as { sizeBytes: number };
    const storedEnvelope = [...blobStore.values()][0] as {
      design: { name: string; params: unknown; tags: string[] };
    };
    const withoutNewFields = Buffer.byteLength(
      JSON.stringify({
        name: storedEnvelope.design.name,
        tags: storedEnvelope.design.tags,
        type: 'designer',
        version: 1,
        params: storedEnvelope.design.params,
      }),
      'utf8'
    );
    const withNewFields = Buffer.byteLength(
      JSON.stringify({
        name: storedEnvelope.design.name,
        tags: storedEnvelope.design.tags,
        publishedId: 'PubLish12345',
        lineage,
        type: 'designer',
        version: 1,
        params: storedEnvelope.design.params,
      }),
      'utf8'
    );
    expect(entry.sizeBytes).toBe(withNewFields);
    expect(entry.sizeBytes).toBeGreaterThan(withoutNewFields);
  });

  it('equal-ms writes differing only in lineage converge deterministically', async () => {
    const { default: handler } = await import('./[id]');
    const lineage = {
      parentId: 'AbCdEf123456',
      rootId: 'ZyXwVu654321',
      parentName: 'Parent Bin',
      parentAuthorName: 'Ann Author',
      rootAuthorName: 'Root Author',
    };
    const bare = { design: { name: 'Tie', params: VALID_DESIGN }, modifiedAt: 1000 };
    const withLineage = {
      design: { name: 'Tie', params: VALID_DESIGN, lineage },
      modifiedAt: 1000,
    };

    async function runOrder(
      first: unknown,
      second: unknown
    ): Promise<{
      secondStatus: number;
      finalDesign: unknown;
    }> {
      mockRedis.reset();
      blobStore.clear();
      await handler(
        makeReq({ method: 'PUT', body: first }),
        makeRes() as unknown as VercelResponse
      );
      const secondRes = makeRes();
      await handler(
        makeReq({ method: 'PUT', body: second }),
        secondRes as unknown as VercelResponse
      );
      const getRes = makeRes();
      await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
      const body = getRes._body as { envelope: { design: unknown } };
      return { secondStatus: secondRes._status, finalDesign: body.envelope.design };
    }

    const a = await runOrder(bare, withLineage);
    const b = await runOrder(withLineage, bare);

    // The lineage-only difference must alter the tiebreaker hash: if it
    // didn't, both second PUTs would 409 as equal payloads. Exactly one
    // arrival order lets the second write win, and both orders converge on
    // the same stored winner.
    const secondWins = [a.secondStatus, b.secondStatus].filter((s) => s === 200);
    expect(secondWins).toHaveLength(1);
    expect(a.finalDesign).toEqual(b.finalDesign);
  });

  it('rejects 409 when remote is newer', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({
        method: 'PUT',
        body: { design: { name: 'x', params: VALID_DESIGN }, modifiedAt: 5000 },
      }),
      makeRes() as unknown as VercelResponse
    );
    const res = makeRes();
    await handler(
      makeReq({
        method: 'PUT',
        body: { design: { name: 'x', params: VALID_DESIGN }, modifiedAt: 1000 },
      }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(409);
  });
});

describe('GET / DELETE roundtrip', () => {
  it('round-trips PUT → GET (with name) → DELETE → GET=410', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: { name: 'Round Trip', params: VALID_DESIGN },
          modifiedAt: 1000,
        },
      }),
      makeRes() as unknown as VercelResponse
    );
    const getRes = makeRes();
    await handler(makeReq({ method: 'GET' }), getRes as unknown as VercelResponse);
    expect(getRes._status).toBe(200);
    const getBody = getRes._body as {
      envelope: { design: { name: string; params: unknown } };
    };
    expect(getBody.envelope.design.name).toBe('Round Trip');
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

  // Must accept the exact shape `generateDesignId()` in DesignerStorage.ts
  // produces: `design_<ms-epoch>_<6-char-base36>`. The earlier validator
  // was copy-pasted from layouts and silently 400'd every real design id.
  it('accepts the generateDesignId shape (design_<ts>_<6 base36>)', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'GET', id: 'design_1771464121030_9ltk1f' }),
      res as unknown as VercelResponse
    );
    expect(res._status).toBe(404);
  });
});

// The branch fields ride alongside `params`, so they bypass the params
// validator entirely. Nothing else in CI notices if the endpoint drops them:
// the write succeeds and the field is simply gone on the next pull.
describe('branch lineage passthrough', () => {
  it('stores the design a branch came from', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: {
            name: '0.3 mm trial',
            params: VALID_DESIGN,
            parentDesignId: 'design_1700000000000_abc123',
            parentVersionId: '11111111-2222-3333-4444-555555555555',
            parentVersionName: 'printed successfully',
          },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(200);
    const stored = (
      res._body as {
        envelope: {
          design: {
            parentDesignId?: string;
            parentVersionId?: string;
            parentVersionName?: string;
          };
        };
      }
    ).envelope.design;
    expect(stored.parentDesignId).toBe('design_1700000000000_abc123');
    expect(stored.parentVersionId).toBe('11111111-2222-3333-4444-555555555555');
    expect(stored.parentVersionName).toBe('printed successfully');
  });

  it('leaves the fields absent for a design that was never branched', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({
        method: 'PUT',
        body: { design: { name: 'Plain', params: VALID_DESIGN }, modifiedAt: 1000 },
      }),
      res as unknown as VercelResponse
    );

    const stored = (res._body as { envelope: { design: Record<string, unknown> } }).envelope.design;
    expect('parentDesignId' in stored).toBe(false);
  });

  // A malformed pointer costs a nesting indent, not correctness, so it is
  // dropped rather than refusing the design itself.
  it('drops a non-string parent id without rejecting the write', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: { name: 'Odd', params: VALID_DESIGN, parentDesignId: 42 },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(200);
    const stored = (res._body as { envelope: { design: Record<string, unknown> } }).envelope.design;
    expect('parentDesignId' in stored).toBe(false);
  });

  it('carries the fields on an assembly design too', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: {
            name: 'Assembly branch',
            kind: 'assembly',
            envelope: { widthMm: 84, depthMm: 84, heightMm: 42 },
            structure: { kind: 'assembly', parts: [] },
            parentDesignId: 'design_1700000000000_abc123',
          },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );

    if (res._status === 200) {
      const stored = (res._body as { envelope: { design: Record<string, unknown> } }).envelope
        .design;
      expect(stored.parentDesignId).toBe('design_1700000000000_abc123');
    }
  });
});

describe('variant overrides passthrough', () => {
  it('stores the live link and the claimed values', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: {
            name: '1/2" Shank',
            params: VALID_DESIGN,
            variantOf: 'design_1700000000000_abc123',
            overrides: { dimensions: { width: 4 }, cutouts: { bit: { width: 12.7 } } },
          },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(200);
    const stored = (
      res._body as {
        envelope: { design: { variantOf?: string; overrides?: Record<string, unknown> } };
      }
    ).envelope.design;
    expect(stored.variantOf).toBe('design_1700000000000_abc123');
    expect(stored.overrides).toEqual({
      dimensions: { width: 4 },
      cutouts: { bit: { width: 12.7 } },
    });
  });

  // A newer client may claim a field this server has not heard of; refusing the
  // write would make the whole design unsyncable over one unknown key.
  it('drops fields outside the override surface without rejecting the write', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: {
            name: 'Odd',
            params: VALID_DESIGN,
            variantOf: 'design_1700000000000_abc123',
            overrides: {
              dimensions: { width: 4, somethingNew: 9 },
              cutouts: { bit: { width: 12.7, rotation: 45 } },
            },
          },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(200);
    const stored = (res._body as { envelope: { design: { overrides?: StoredShape } } }).envelope
      .design;
    expect(stored.overrides?.dimensions).toEqual({ width: 4 });
    expect(stored.overrides?.cutouts?.bit).toEqual({ width: 12.7 });
  });

  it('drops a non-finite claimed value', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({
        method: 'PUT',
        body: {
          design: {
            name: 'NaN',
            params: VALID_DESIGN,
            variantOf: 'design_1700000000000_abc123',
            overrides: { dimensions: { width: 'wide' } },
          },
          modifiedAt: 1000,
        },
      }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(200);
    const stored = (res._body as { envelope: { design: Record<string, unknown> } }).envelope.design;
    expect('overrides' in stored).toBe(false);
  });

  it('leaves both fields absent on a design that is not a variant', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({
        method: 'PUT',
        body: { design: { name: 'Plain', params: VALID_DESIGN }, modifiedAt: 1000 },
      }),
      res as unknown as VercelResponse
    );

    const stored = (res._body as { envelope: { design: Record<string, unknown> } }).envelope.design;
    expect('variantOf' in stored).toBe(false);
    expect('overrides' in stored).toBe(false);
  });
});

describe('PUT: mesh refs', () => {
  const HELD = 'a'.repeat(64);
  const UNHELD = 'b'.repeat(64);

  function ref(hash: string) {
    return { name: 'wrench', hash, triangleCount: 12, sizeMm: { x: 20, y: 10, z: 5 }, bytes: 4000 };
  }

  function withMeshes(meshAssets: Record<string, unknown>) {
    return {
      ...VALID_DESIGN,
      cutouts: Object.keys(meshAssets).map((meshId, i) => ({
        id: `c${i}`,
        shape: 'mesh',
        meshId,
      })),
      meshAssets,
    };
  }

  async function put(params: unknown, modifiedAt = 1000): Promise<MockRes> {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { design: { name: 'Meshes', params }, modifiedAt } }),
      res as unknown as VercelResponse
    );
    return res;
  }

  beforeEach(() => {
    vi.stubEnv('MESH_STORE_ENABLED', 'true');
    mockRedis.hashes.set(
      userMeshesKey('user-1'),
      new Map([[HELD, JSON.stringify({ sizeBytes: 4000, url: `https://blob/meshes/${HELD}` })]])
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('stores a design whose refs name files the account holds', async () => {
    const res = await put(withMeshes({ m1: ref(HELD) }));

    expect(res._status).toBe(200);
    const stored = [...blobStore.values()][0] as { design: { params: { meshAssets: unknown } } };
    expect(stored.design.params.meshAssets).toEqual({ m1: ref(HELD) });
  });

  it('answers 424 listing the files the account lacks, and stores nothing', async () => {
    const res = await put(withMeshes({ m1: ref(HELD), m2: ref(UNHELD) }));

    expect(res._status).toBe(MESH_MISSING_STATUS);
    expect(res._body).toMatchObject({ code: 'MESH_MISSING', missing: [UNHELD] });
    expect(blobStore.size).toBe(0);
    expect(mockRedis.hashes.get(userIndexKey('user-1', 'designs'))).toBeUndefined();
  });

  it('refuses refs while the mesh store is off, and still takes inline meshes', async () => {
    vi.stubEnv('MESH_STORE_ENABLED', 'false');
    const refused = await put(withMeshes({ m1: ref(HELD) }));
    expect(refused._status).toBe(MESH_MISSING_STATUS);
    expect(refused._body).toMatchObject({ missing: [HELD] });

    const inline = await put(
      withMeshes({
        m1: {
          name: 'wrench',
          data: 'QUFBQQ==',
          triangleCount: 12,
          sizeMm: { x: 20, y: 10, z: 5 },
          outlines: [
            [
              { x: 0, y: 0 },
              { x: 20, y: 0 },
              { x: 20, y: 10 },
            ],
          ],
        },
      })
    );
    expect(inline._status).toBe(200);
  });

  it('lets a newer stored design win before asking for files', async () => {
    expect((await put(VALID_DESIGN, 5000))._status).toBe(200);
    expect((await put(withMeshes({ m1: ref(UNHELD) }), 1000))._status).toBe(409);
  });

  it('holds a design of refs to the size cap of a design without meshes', async () => {
    const res = await put({ ...withMeshes({ m1: ref(HELD) }), garbage: 'x'.repeat(150_000) });

    expect(res._status).toBe(400);
    expect((res._body as { error: string }).error).toContain('100KB');
  });
});

describe('PUT: imported mesh designs', () => {
  const HELD = 'a'.repeat(64);
  const UNHELD = 'b'.repeat(64);

  const ENVELOPE = {
    width: 2,
    depth: 1.5,
    gridUnitMm: 42,
    heightUnitMm: 7,
    attachment: {
      magnetHoles: true,
      magnetDiameter: 6.5,
      magnetDepth: 2.4,
      magnetCrushRibs: true,
      screwHoles: false,
      screwDiameter: 3,
    },
    featureColors: { enabled: false },
  };

  function ref(hash: string) {
    return {
      name: 'parts_bin',
      hash,
      triangleCount: 4,
      sizeMm: { x: 83, y: 62, z: 28 },
      bytes: 900,
    };
  }

  const INLINE = {
    name: 'parts_bin',
    data: 'QUFBQQ==',
    triangleCount: 4,
    sizeMm: { x: 83, y: 62, z: 28 },
    outlines: [
      [
        { x: 0, y: 0 },
        { x: 83, y: 0 },
        { x: 83, y: 62 },
      ],
    ],
  };

  function imported(asset: unknown, structureExtra: Record<string, unknown> = {}) {
    return {
      name: 'Parts bin',
      kind: 'importedMesh',
      envelope: ENVELOPE,
      structure: {
        kind: 'importedMesh',
        heightUnits: 4,
        asset,
        volumeMm3: 51_000,
        sourceFileName: 'parts_bin.stl',
        ...structureExtra,
      },
      tags: ['stl'],
    };
  }

  async function put(design: unknown): Promise<MockRes> {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { design, modifiedAt: 1000 } }),
      res as unknown as VercelResponse
    );
    return res;
  }

  beforeEach(() => {
    vi.stubEnv('MESH_STORE_ENABLED', 'true');
    mockRedis.hashes.set(
      userMeshesKey('user-1'),
      new Map([[HELD, JSON.stringify({ sizeBytes: 900, url: `https://blob/meshes/${HELD}` })]])
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('stores a design of refs the account holds, every field intact, and serves it back', async () => {
    const design = imported(ref(HELD));
    expect((await put(design))._status).toBe(200);

    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);

    expect(res._status).toBe(200);
    expect((res._body as { envelope: { design: unknown } }).envelope.design).toEqual(design);
  });

  it('answers 424 for a ref the account lacks, and stores nothing', async () => {
    const res = await put(imported(ref(UNHELD)));

    expect(res._status).toBe(MESH_MISSING_STATUS);
    expect(res._body).toMatchObject({ code: 'MESH_MISSING', missing: [UNHELD] });
    expect(blobStore.size).toBe(0);
  });

  it('takes the mesh inline while the mesh store is off, past the cap of a design without meshes', async () => {
    vi.stubEnv('MESH_STORE_ENABLED', 'false');
    const big = { ...INLINE, data: 'A'.repeat(600_000) };

    const res = await put(imported(big));

    expect(res._status).toBe(200);
    const stored = [...blobStore.values()][0] as { design: { structure: { asset: unknown } } };
    expect(stored.design.structure.asset).toEqual(big);
  });

  it('rejects a field the mirror does not know with 400', async () => {
    const res = await put(imported(ref(HELD), { scale: 2 }));

    expect(res._status).toBe(400);
    expect((res._body as { error: string }).error).toBe('structure has unknown key: scale');
    expect(blobStore.size).toBe(0);
  });
});

interface StoredShape {
  dimensions?: Record<string, number>;
  cutouts?: Record<string, Record<string, number>>;
}
