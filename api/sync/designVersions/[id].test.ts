/**
 * Tests for /api/sync/designVersions/[id]. The LWW + tombstone state machine is
 * shared with every other sync resource, so the focus here is the parts unique
 * to a version: the required designId/createdAt, the uncompressed content that
 * the designer validator has to accept, and the absence of a thumbnail.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Redis } from 'ioredis';
import { syncItemBlobPath, userIndexKey, userMeshesKey } from '../../_lib/redisKeys';
import { getQuotaCaps } from '../../_lib/quota';
import { tombstone } from '../../_lib/userIndex';
import { MESH_MISSING_STATUS } from '../_lib/resourceHandler';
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
    query: { id: opts.id ?? '11111111-2222-3333-4444-555555555555' },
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

const DESIGN_ID = 'design_1700000000000_abc123';

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    designVersion: {
      designId: DESIGN_ID,
      name: '0.2 mm, tight',
      createdAt: '2026-08-01T12:00:00.000Z',
      origin: 'manual',
      content: { name: 'Router Bit Holder', params: VALID_DESIGN },
      ...overrides,
    },
    modifiedAt: 1000,
  };
}

beforeEach(() => {
  mockRedis.reset();
  blobStore.clear();
  vi.clearAllMocks();
});

describe('PUT', () => {
  it('stores a version with its design id, name and validated content', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(makeReq({ method: 'PUT', body: validBody() }), res as unknown as VercelResponse);

    expect(res._status).toBe(200);
    const body = res._body as {
      envelope: {
        schemaVersion: number;
        designVersion: {
          designId: string;
          name: string;
          origin: string;
          content: { params: { width: number } };
        };
      };
    };
    expect(body.envelope.schemaVersion).toBe(1);
    expect(body.envelope.designVersion.designId).toBe(DESIGN_ID);
    expect(body.envelope.designVersion.name).toBe('0.2 mm, tight');
    expect(body.envelope.designVersion.content.params.width).toBe(2);
  });

  // A version keyed to nothing would sync forever and appear in no history list.
  it('rejects a version with no design id', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({ method: 'PUT', body: validBody({ designId: undefined }) }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(400);
  });

  it('rejects a createdAt that is not a timestamp', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({ method: 'PUT', body: validBody({ createdAt: 'whenever' }) }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(400);
  });

  it('rejects content that is not an object', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({ method: 'PUT', body: validBody({ content: 'compressed-blob' }) }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(400);
  });

  // The content travels uncompressed precisely so this validator can run.
  it('rejects params the designer validator refuses', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({
        method: 'PUT',
        body: validBody({ content: { name: 'x', params: { width: 'wide' } } }),
      }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(400);
  });

  it('falls back to manual for an origin it does not recognise', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({ method: 'PUT', body: validBody({ origin: 'from-the-future' }) }),
      res as unknown as VercelResponse
    );

    const body = res._body as { envelope: { designVersion: { origin: string } } };
    expect(body.envelope.designVersion.origin).toBe('manual');
  });

  it('keeps a pre-restore origin', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({ method: 'PUT', body: validBody({ origin: 'pre-restore' }) }),
      res as unknown as VercelResponse
    );

    const body = res._body as { envelope: { designVersion: { origin: string } } };
    expect(body.envelope.designVersion.origin).toBe('pre-restore');
  });

  // A base64 PNG would consume most of MAX_PAYLOAD_BYTES; it regenerates locally.
  it('drops a thumbnail a client tries to send', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({
        method: 'PUT',
        body: validBody({ thumbnail: 'data:image/png;base64,AAAA' }),
      }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(200);
    expect(JSON.stringify(res._body)).not.toContain('base64');
  });

  it('rejects an id that is not a version id', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(
      makeReq({ method: 'PUT', id: 'not a uuid', body: validBody() }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(400);
  });

  it('refuses a stale write against a newer stored version', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({ method: 'PUT', body: { ...validBody(), modifiedAt: 5000 } }),
      makeRes() as unknown as VercelResponse
    );

    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { ...validBody(), modifiedAt: 1000 } }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(409);
  });
});

describe('PUT: the limit on the number of versions', () => {
  async function putInFullAccount(ownerId: string): Promise<number> {
    const index = userIndexKey('user-1', 'designVersions');
    for (let at = 0; at < getQuotaCaps('designVersions').maxCount; at++) {
      await mockRedis.hset(index, `v${at}`, JSON.stringify({ modifiedAt: 1, sizeBytes: 1 }));
      blobStore.set(syncItemBlobPath('user-1', 'designVersions', `v${at}`), {
        designVersion: { designId: ownerId },
      });
    }
    const design = JSON.stringify({ modifiedAt: 1, sizeBytes: 1 });
    await mockRedis.hset(userIndexKey('user-1', 'designs'), DESIGN_ID, design);
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(makeReq({ method: 'PUT', body: validBody() }), res as unknown as VercelResponse);
    return res._status;
  }

  it('leaves out versions that were in the account without their design', async () => {
    expect(await putInFullAccount('design_1700000000000_gone')).toBe(200);
  });

  it('counts the versions of a design in the account', async () => {
    expect(await putInFullAccount(DESIGN_ID)).toBe(413);
  });
});

describe('PUT: mesh refs', () => {
  const HELD = 'a'.repeat(64);
  const UNHELD = 'b'.repeat(64);

  function contentNaming(hash: string) {
    return {
      name: 'Router Bit Holder',
      params: {
        ...VALID_DESIGN,
        cutouts: [{ id: 'c1', shape: 'mesh', meshId: 'm1' }],
        meshAssets: {
          m1: { name: 'bit', hash, triangleCount: 12, sizeMm: { x: 8, y: 8, z: 30 }, bytes: 900 },
        },
      },
    };
  }

  async function put(hash: string): Promise<MockRes> {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: validBody({ content: contentNaming(hash) }) }),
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

  it('stores a version whose refs name files the account holds', async () => {
    const res = await put(HELD);

    expect(res._status).toBe(200);
    const body = res._body as {
      envelope: { designVersion: { content: { params: { meshAssets: unknown } } } };
    };
    expect(body.envelope.designVersion.content.params.meshAssets).toEqual(
      contentNaming(HELD).params.meshAssets
    );
  });

  it('answers 424 listing a file the account lacks, and stores nothing', async () => {
    const res = await put(UNHELD);

    expect(res._status).toBe(MESH_MISSING_STATUS);
    expect(res._body).toMatchObject({ code: 'MESH_MISSING', missing: [UNHELD] });
    expect(blobStore.size).toBe(0);
  });
});

describe('PUT: imported mesh versions', () => {
  const HELD = 'a'.repeat(64);
  const UNHELD = 'b'.repeat(64);

  function importedContent(hash: string, structureExtra: Record<string, unknown> = {}) {
    return {
      name: 'Parts bin',
      kind: 'importedMesh',
      envelope: {
        width: 2,
        depth: 1.5,
        gridUnitMm: 42,
        heightUnitMm: 7,
        attachment: {
          magnetHoles: false,
          magnetDiameter: 6.5,
          magnetDepth: 2.4,
          screwHoles: false,
          screwDiameter: 3,
        },
        featureColors: { enabled: false },
      },
      structure: {
        kind: 'importedMesh',
        heightUnits: 4,
        asset: { name: 'bin', hash, triangleCount: 4, sizeMm: { x: 83, y: 62, z: 28 }, bytes: 900 },
        sourceFileName: 'parts_bin.stl',
        ...structureExtra,
      },
    };
  }

  async function put(content: unknown): Promise<MockRes> {
    const { default: handler } = await import('./[id]');
    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: validBody({ content }) }),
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

  it('stores a version of an imported mesh design whose ref the account holds', async () => {
    const res = await put(importedContent(HELD));

    expect(res._status).toBe(200);
    const body = res._body as { envelope: { designVersion: { content: unknown } } };
    expect(body.envelope.designVersion.content).toEqual(importedContent(HELD));
  });

  it('answers 424 for a ref the account lacks, and stores nothing', async () => {
    const res = await put(importedContent(UNHELD));

    expect(res._status).toBe(MESH_MISSING_STATUS);
    expect(res._body).toMatchObject({ code: 'MESH_MISSING', missing: [UNHELD] });
    expect(blobStore.size).toBe(0);
  });

  it('rejects a structure the mirror refuses with 400', async () => {
    const res = await put(importedContent(HELD, { heightUnits: 0 }));

    expect(res._status).toBe(400);
    expect((res._body as { error: string }).error).toContain('structure.heightUnits');
  });
});

describe('GET and DELETE', () => {
  it('reads back a stored version', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({ method: 'PUT', body: validBody() }),
      makeRes() as unknown as VercelResponse
    );

    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);

    expect(res._status).toBe(200);
    const body = res._body as { envelope: { designVersion: { name: string } } };
    expect(body.envelope.designVersion.name).toBe('0.2 mm, tight');
  });

  it('reports a version it does not hold', async () => {
    const { default: handler } = await import('./[id]');
    const res = makeRes();

    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);

    expect(res._status).toBe(404);
  });

  it('answers for a version of a deleted design as for a deleted version', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({ method: 'PUT', body: validBody() }),
      makeRes() as unknown as VercelResponse
    );
    await tombstone(mockRedis as unknown as Redis, 'user-1', 'designs', DESIGN_ID, 5000);

    const res = makeRes();
    await handler(makeReq({ method: 'GET' }), res as unknown as VercelResponse);

    expect(res._status).toBe(410);
    expect(res._body).toMatchObject({ indexEntry: { deletedAt: 5000 } });
  });

  it('tombstones a deleted version so a stale write cannot resurrect it', async () => {
    const { default: handler } = await import('./[id]');
    await handler(
      makeReq({ method: 'PUT', body: { ...validBody(), modifiedAt: 5000 } }),
      makeRes() as unknown as VercelResponse
    );
    await handler(makeReq({ method: 'DELETE' }), makeRes() as unknown as VercelResponse);

    const res = makeRes();
    await handler(
      makeReq({ method: 'PUT', body: { ...validBody(), modifiedAt: 1000 } }),
      res as unknown as VercelResponse
    );

    expect(res._status).toBe(410);
  });
});
