/**
 * Tests for /api/sync/cutoutFolders/[id]. The LWW and tombstone rules are the
 * shared resource handler's; this covers the folder payload and the kill switch.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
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
    query: { id: opts.id ?? DEFAULT_ID },
    body: opts.body,
    headers: { 'sec-fetch-site': 'same-origin', 'x-requested-with': 'gflt' },
  } as unknown as VercelRequest;
}

const DEFAULT_ID = 'cfold_7a1e2b3c-4d5e-4f60-8a1b-2c3d4e5f6a7b';

beforeEach(() => {
  vi.stubEnv('CUTOUT_LIBRARY_SYNC_ENABLED', 'true');
  mockRedis.reset();
  blobStore.clear();
  vi.clearAllMocks();
});

async function send(method: string, body?: unknown, id?: string): Promise<MockRes> {
  const { default: handler } = await import('./[id]');
  const res = makeRes();
  await handler(makeReq({ method, id, body }), res as unknown as VercelResponse);
  return res;
}

const folder = (overrides: Record<string, unknown> = {}) => ({
  name: ' Sockets ',
  parentId: null,
  createdAt: '2026-11-22T10:00:00.000Z',
  ...overrides,
});

describe('PUT', () => {
  it('stores the name, parent and creation time', async () => {
    const res = await send('PUT', { cutoutFolder: folder(), modifiedAt: 1000 });
    expect(res._status).toBe(200);
    const stored = blobStore.get(`users/user-1/cutoutFolders/${DEFAULT_ID}.json`) as {
      cutoutFolder: unknown;
    };
    expect(stored.cutoutFolder).toEqual({
      name: 'Sockets',
      parentId: null,
      createdAt: '2026-11-22T10:00:00.000Z',
    });
  });

  it('refuses an empty name, a layout folder parent, and itself as its parent', async () => {
    expect(
      (await send('PUT', { cutoutFolder: folder({ name: ' ' }), modifiedAt: 1 }))._status
    ).toBe(400);
    expect(
      (await send('PUT', { cutoutFolder: folder({ parentId: 'folder_1_a' }), modifiedAt: 1 }))
        ._status
    ).toBe(400);
    expect(
      (await send('PUT', { cutoutFolder: folder({ parentId: DEFAULT_ID }), modifiedAt: 1 }))._status
    ).toBe(400);
  });
});

describe('kill switch', () => {
  it('answers 503 while CUTOUT_LIBRARY_SYNC_ENABLED is unset', async () => {
    vi.stubEnv('CUTOUT_LIBRARY_SYNC_ENABLED', '');
    const res = await send('PUT', { cutoutFolder: folder(), modifiedAt: 1000 });
    expect(res._status).toBe(503);
  });
});
