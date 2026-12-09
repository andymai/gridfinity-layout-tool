import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  requireSession: vi.fn(),
  list: vi.fn(),
  decide: vi.fn(),
}));

vi.mock('../_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getClientIP: () => '198.51.100.7',
}));
vi.mock('../_lib/session.js', () => ({ requireSession: mocks.requireSession }));
vi.mock('../_lib/mcp/proposalStore.js', () => ({
  redisProposals: { list: mocks.list, decide: mocks.decide },
}));

const ID = '11111111-2222-3333-4444-555555555555';
const PROPOSAL = {
  id: ID,
  kind: 'design',
  name: 'Screw bin',
  designId: 'design_1_abc123',
  summary: 'Make it wider',
  set: [{ path: 'width', value: 3 }],
  pockets: [],
  createdAt: 1_800_000_000_000,
  status: 'pending',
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
  headers: Record<string, string> = { 'content-type': 'application/json; charset=utf-8' }
) {
  const res = createResponse();
  const mod = await import('./proposals.js');
  await mod.default({ method, headers, query: {}, body } as unknown as VercelRequest, res);
  return res;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  mocks.checkRateLimit.mockResolvedValue({ allowed: true });
  mocks.requireSession.mockResolvedValue({ userId: 'user-1' });
  mocks.list.mockResolvedValue([PROPOSAL]);
  mocks.decide.mockResolvedValue({ ok: true, value: null });
});

describe('GET /api/oauth/proposals', () => {
  it('lists the proposals of the signed-in account, whole, and never from a cache', async () => {
    const res = await call('GET');
    expect(res._status).toBe(200);
    expect(res._body).toEqual({ proposals: [PROPOSAL] });
    expect(mocks.list).toHaveBeenCalledWith('user-1');
    expect(res._headers['Cache-Control']).toBe('no-store');
  });

  it('works while the account access switch is off', async () => {
    vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'false');
    expect((await call('GET'))._status).toBe(200);
  });

  it('stops when there is no session', async () => {
    mocks.requireSession.mockResolvedValue(null);
    // The session check sends the refusal itself, so the handler sends nothing more.
    expect((await call('GET'))._status).toBe(0);
    expect((await call('POST', { id: ID, status: 'applied' }))._status).toBe(0);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.decide).not.toHaveBeenCalled();
  });

  it('limits calls by address before the session check, then per account', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
    expect((await call('GET'))._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('198.51.100.7', 'oauth.proposals');
    expect(mocks.requireSession).not.toHaveBeenCalled();
    mocks.checkRateLimit
      .mockResolvedValueOnce({ allowed: true })
      .mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
    expect((await call('GET'))._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('user-1', 'oauth.proposals');
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it('returns 503 when the store cannot answer', async () => {
    mocks.list.mockResolvedValue(null);
    expect((await call('GET'))._status).toBe(503);
  });
});

describe('POST /api/oauth/proposals', () => {
  it.each(['applied', 'declined'])('records %s for a proposal of the account', async (status) => {
    const res = await call('POST', { id: ID, status });
    expect(res._status).toBe(204);
    expect(mocks.decide).toHaveBeenCalledWith('user-1', ID, status);
  });

  it.each([
    ['no body', undefined],
    ['an id that is no proposal id', { id: '../x', status: 'applied' }],
    ['a status that the maker cannot give', { id: ID, status: 'pending' }],
    ['no status', { id: ID }],
  ])('refuses %s, and writes nothing', async (_name, body) => {
    expect((await call('POST', body))._status).toBe(400);
    expect(mocks.decide).not.toHaveBeenCalled();
  });

  it('answers 404 for a proposal that is not pending, and 503 without the store', async () => {
    mocks.decide.mockResolvedValue({ ok: false, error: 'notPending' });
    expect((await call('POST', { id: ID, status: 'applied' }))._status).toBe(404);
    mocks.decide.mockResolvedValue({ ok: false, error: 'unavailable' });
    expect((await call('POST', { id: ID, status: 'applied' }))._status).toBe(503);
  });

  it.each([
    ['no content type', {}],
    ['a content type that is not JSON', { 'content-type': 'text/plain' }],
  ])('refuses a POST with %s, and writes nothing', async (_name, headers) => {
    expect((await call('POST', { id: ID, status: 'applied' }, headers))._status).toBe(415);
    expect(mocks.decide).not.toHaveBeenCalled();
  });

  it('refuses other methods', async () => {
    const res = await call('DELETE');
    expect(res._status).toBe(405);
    expect(res._headers.Allow).toBe('GET, POST, OPTIONS');
  });
});
