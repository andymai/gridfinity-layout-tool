import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  getRedis: vi.fn(),
  requireSession: vi.fn(),
  listGrants: vi.fn(),
  revokeGrant: vi.fn(),
}));

vi.mock('../_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: mocks.getRedis,
  getClientIP: () => '198.51.100.7',
}));
vi.mock('../_lib/session.js', () => ({ requireSession: mocks.requireSession }));
vi.mock('../_lib/oauth/store.js', () => ({
  listGrants: mocks.listGrants,
  revokeGrant: mocks.revokeGrant,
}));

const REDIS = { name: 'redis' };
const GRANT_ID = 'ab'.repeat(16);
const GRANT = {
  id: GRANT_ID,
  userId: 'user-1',
  clientId: 'https://client.test/oauth/metadata.json',
  clientName: 'Desk Helper',
  scopes: ['library:read'],
  resource: 'https://gridfinitylayouttool.com/api/mcp/account',
  createdAt: 1_800_000_000_000,
};

function createResponse() {
  const res = {
    _status: 0,
    _body: undefined as unknown,
    _ended: false,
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
      res._ended = true;
      return res;
    },
    setHeader(name: string, value: string) {
      res._headers[name] = value;
      return res;
    },
  };
  return res as unknown as VercelResponse & typeof res;
}

async function call(method: string, query: Record<string, unknown> = {}) {
  const res = createResponse();
  const mod = await import('./grants.js');
  await mod.default({ method, headers: {}, query } as unknown as VercelRequest, res);
  return res;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  mocks.checkRateLimit.mockResolvedValue({ allowed: true });
  mocks.getRedis.mockReturnValue(REDIS);
  mocks.requireSession.mockResolvedValue({ userId: 'user-1' });
  mocks.listGrants.mockResolvedValue([GRANT]);
  mocks.revokeGrant.mockResolvedValue(true);
});

describe('GET /api/oauth/grants', () => {
  it('lists the grants of the signed-in account, without the account id or the resource', async () => {
    const res = await call('GET');

    expect(res._status).toBe(200);
    expect(res._body).toEqual({
      grants: [
        {
          id: GRANT_ID,
          clientName: 'Desk Helper',
          clientHost: 'client.test',
          scopes: ['library:read'],
          createdAt: 1_800_000_000_000,
        },
      ],
    });
    expect(mocks.listGrants).toHaveBeenCalledWith(REDIS, 'user-1');
    expect(res._headers['Cache-Control']).toBe('no-store');
  });

  it('works while the account access switch is off', async () => {
    vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'false');

    expect((await call('GET'))._status).toBe(200);
  });

  it('stops when there is no session', async () => {
    mocks.requireSession.mockResolvedValue(null);

    await call('GET');

    expect(mocks.listGrants).not.toHaveBeenCalled();
  });

  it('limits calls by address before the session check, which reads Redis', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });

    const res = await call('GET');

    expect(res._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('198.51.100.7', 'oauth.grants');
    expect(mocks.requireSession).not.toHaveBeenCalled();
  });

  it('limits calls per account', async () => {
    mocks.checkRateLimit
      .mockResolvedValueOnce({ allowed: true })
      .mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });

    const res = await call('GET');

    expect(res._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('user-1', 'oauth.grants');
    expect(mocks.listGrants).not.toHaveBeenCalled();
  });

  it('returns 503 without Redis', async () => {
    mocks.getRedis.mockReturnValue(null);

    expect((await call('GET'))._status).toBe(503);
  });
});

describe('DELETE /api/oauth/grants', () => {
  it('ends a grant of the signed-in account', async () => {
    const res = await call('DELETE', { id: GRANT_ID });

    expect(res._status).toBe(204);
    expect(res._ended).toBe(true);
    expect(mocks.revokeGrant).toHaveBeenCalledWith(REDIS, 'user-1', GRANT_ID);
  });

  it('returns 404 for a grant that the account does not own', async () => {
    mocks.revokeGrant.mockResolvedValue(false);

    expect((await call('DELETE', { id: GRANT_ID }))._status).toBe(404);
  });

  it.each([[undefined], ['short'], [`${GRANT_ID}0`], [[GRANT_ID, GRANT_ID]], ['AB'.repeat(16)]])(
    'refuses the id %j',
    async (id) => {
      const res = await call('DELETE', { id });

      expect(res._status).toBe(400);
      expect(mocks.revokeGrant).not.toHaveBeenCalled();
    }
  );

  it('returns 500 when the store fails', async () => {
    mocks.revokeGrant.mockRejectedValue(new Error('redis down'));

    expect((await call('DELETE', { id: GRANT_ID }))._status).toBe(500);
  });
});

describe('other methods', () => {
  it('refuses POST', async () => {
    const res = await call('POST');

    expect(res._status).toBe(405);
    expect(res._headers.Allow).toBe('GET, DELETE, OPTIONS');
  });

  it('answers OPTIONS', async () => {
    expect((await call('OPTIONS'))._status).toBe(204);
  });
});
