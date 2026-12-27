import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  requireSession: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
  storeFor: vi.fn(),
}));

vi.mock('../_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getClientIP: () => '198.51.100.7',
}));
vi.mock('../_lib/session.js', () => ({ requireSession: mocks.requireSession }));
vi.mock('../_lib/mcp/versionStore.js', () => ({
  VERSION_LIMITS: { KEPT_DAYS: 30 },
  redisVersions: { list: mocks.list },
}));
vi.mock('../_lib/mcp/accountStore.js', () => ({ accountStore: mocks.storeFor }));

import { getSessionCookieName } from '../_lib/cookies.js';
import { sessionKey } from '../_lib/redisKeys.js';

const ID = '11111111-2222-3333-4444-555555555555';
const KEPT = {
  id: ID,
  kind: 'layout',
  itemId: 'aaaaaaaaaaaa',
  name: 'Bench drawer',
  cause: 'change',
  by: 'Desk Helper',
  createdAt: 1_800_000_000_000,
  bytes: 300,
  note: 'Add a bin for nuts',
};

function createResponse() {
  const res = {
    _status: 0,
    _body: undefined as unknown,
    _headers: {} as Record<string, string>,
    status(code: number) {
      res._status = code;
      return res;
    },
    json(body: unknown) {
      res._body = body;
      return res;
    },
    end() {
      return res;
    },
    setHeader(name: string, value: string) {
      res._headers[name] = value;
      return res;
    },
  };
  return res as unknown as VercelResponse & typeof res;
}

async function call(
  method: string,
  body?: unknown,
  headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    cookie: `${getSessionCookieName()}=tok`,
  }
) {
  const res = createResponse();
  const mod = await import('./versions.js');
  await mod.default({ method, headers, query: {}, body } as unknown as VercelRequest, res);
  return res;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  mocks.checkRateLimit.mockResolvedValue({ allowed: true });
  mocks.requireSession.mockResolvedValue({ userId: 'user-1' });
  mocks.storeFor.mockReturnValue({ restoreVersion: mocks.restore });
  mocks.list.mockResolvedValue([KEPT]);
  mocks.restore.mockResolvedValue({
    ok: true,
    value: {
      id: 'aaaaaaaaaaaa',
      modifiedAt: 7,
      versionId: 'after',
      report: { kind: 'layout', name: 'Bench drawer', from: KEPT },
    },
  });
});

describe('GET /api/oauth/versions', () => {
  it('lists the kept versions of the signed-in account, without the fields of the store', async () => {
    const res = await call('GET');
    expect(res._status).toBe(200);
    const { bytes: _bytes, ...shown } = KEPT;
    expect(res._body).toEqual({ versions: [shown], keptDays: 30 });
    expect(mocks.list).toHaveBeenCalledWith('user-1');
    expect(res._headers['Cache-Control']).toBe('no-store');
  });

  it('works while the account access switch is off', async () => {
    vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'false');
    expect((await call('GET'))._status).toBe(200);
    expect((await call('POST', { id: ID }))._status).toBe(200);
  });

  it('stops when there is no session', async () => {
    mocks.requireSession.mockResolvedValue(null);
    // The session check sends the refusal itself, so the handler sends nothing more.
    expect((await call('GET'))._status).toBe(0);
    expect((await call('POST', { id: ID }))._status).toBe(0);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.restore).not.toHaveBeenCalled();
  });

  it('limits calls by address before the session check, then per account', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
    expect((await call('GET'))._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('198.51.100.7', 'oauth.versions');
    expect(mocks.requireSession).not.toHaveBeenCalled();
    mocks.checkRateLimit
      .mockResolvedValueOnce({ allowed: true })
      .mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
    expect((await call('POST', { id: ID }))._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('user-1', 'oauth.versions');
    expect(mocks.restore).not.toHaveBeenCalled();
  });

  it('returns 503 when the store cannot answer', async () => {
    mocks.list.mockResolvedValue(null);
    expect((await call('GET'))._status).toBe(503);
  });
});

describe('POST /api/oauth/versions', () => {
  it('restores the version as the maker, and says which item it wrote', async () => {
    const res = await call('POST', { id: ID });
    expect(res._status).toBe(200);
    expect(res._body).toEqual({ kind: 'layout', itemId: 'aaaaaaaaaaaa', name: 'Bench drawer' });
    expect(mocks.restore).toHaveBeenCalledWith('user-1', ID, 'the maker, in the app');
    expect(mocks.storeFor).toHaveBeenCalledWith(expect.anything(), sessionKey('tok'));
  });

  it.each([
    ['no body', undefined],
    ['an id that is no version id', { id: '../x' }],
    ['an id that is no text', { id: 7 }],
  ])('refuses %s, and writes nothing', async (_name, body) => {
    expect((await call('POST', body))._status).toBe(400);
    expect(mocks.restore).not.toHaveBeenCalled();
  });

  it.each([
    ['gone', undefined, 404, 'NOT_FOUND'],
    ['unavailable', undefined, 503, 'SERVICE_UNAVAILABLE'],
    ['rate', undefined, 429, 'RATE_LIMITED'],
    ['changed', undefined, 409, 'VALIDATION_ERROR'],
    ['refused', 'same', 409, 'VALIDATION_ERROR'],
    ['refused', 'settings', 409, 'VALIDATION_ERROR'],
    ['quota', undefined, 409, 'VALIDATION_ERROR'],
    ['invalid', undefined, 409, 'VALIDATION_ERROR'],
  ])(
    'gives the reason %s (%s) of a refused restore, and not the words for an assistant',
    async (reason, detail, status, code) => {
      mocks.restore.mockResolvedValue({
        ok: false,
        error: { reason, message: 'Call list_versions.', ...(detail ? { detail } : {}) },
      });
      const res = await call('POST', { id: ID });
      expect(res._status).toBe(status);
      expect(res._body).toEqual({ error: code, code, reason, ...(detail ? { detail } : {}) });
    }
  );

  it.each([
    ['no content type', {}],
    ['a content type that is not JSON', { 'content-type': 'text/plain' }],
  ])('refuses a POST with %s, and writes nothing', async (_name, headers) => {
    expect((await call('POST', { id: ID }, headers))._status).toBe(415);
    expect(mocks.restore).not.toHaveBeenCalled();
  });

  it('refuses other methods, and answers 500 for a throw', async () => {
    const res = await call('DELETE');
    expect(res._status).toBe(405);
    expect(res._headers.Allow).toBe('GET, POST, OPTIONS');
    mocks.restore.mockRejectedValue(new Error('The blob store failed'));
    expect((await call('POST', { id: ID }))._status).toBe(500);
  });
});
