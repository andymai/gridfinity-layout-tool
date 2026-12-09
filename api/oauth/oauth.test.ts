import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type * as Store from '../_lib/oauth/store.js';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  getRedis: vi.fn(),
  exchangeCode: vi.fn(),
  refreshTokens: vi.fn(),
}));

vi.mock('../_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: mocks.getRedis,
  getClientIP: () => '203.0.113.1',
}));

vi.mock('../_lib/oauth/store.js', async (original) => ({
  ...(await original<typeof Store>()),
  exchangeCode: mocks.exchangeCode,
  refreshTokens: mocks.refreshTokens,
}));

const ORIGIN = 'https://gridfinitylayouttool.com';
const REDIS = { fake: true };
const TOKENS = {
  accessToken: 'gflt_at_a',
  refreshToken: 'gflt_rt_r',
  expiresIn: 3600,
  scopes: ['library:read', 'library:write'],
};
const CODE_BODY = {
  grant_type: 'authorization_code',
  client_id: 'https://client.test/metadata.json',
  code: 'the-code',
  redirect_uri: 'https://client.test/callback',
  code_verifier: 'v'.repeat(43),
};

function createResponse() {
  const res = {
    _status: 0,
    _body: null as unknown,
    _headers: {} as Record<string, string>,
    status(code: number) {
      res._status = code;
      return res;
    },
    json(body: unknown) {
      res._body = body;
      return res;
    },
    setHeader(name: string, value: string) {
      res._headers[name] = value;
      return res;
    },
    end() {
      return res;
    },
  };
  return res as unknown as VercelResponse & typeof res;
}

async function call(
  file: 'token' | 'metadata',
  request: {
    method?: string;
    body?: unknown;
    query?: Record<string, string>;
    headers?: Record<string, string>;
  }
) {
  const res = createResponse();
  const mod: { default: (req: VercelRequest, res: VercelResponse) => unknown } =
    file === 'token' ? await import('./token.js') : await import('./metadata.js');
  const headers = { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' };
  await mod.default({ method: 'POST', headers, query: {}, ...request } as VercelRequest, res);
  return res;
}

beforeEach(() => {
  vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'true');
  mocks.checkRateLimit.mockResolvedValue({ allowed: true });
  mocks.getRedis.mockReturnValue(REDIS);
  mocks.exchangeCode.mockResolvedValue({ ok: true, tokens: TOKENS });
  mocks.refreshTokens.mockResolvedValue({ ok: true, tokens: TOKENS });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('the discovery documents', () => {
  it('are off unless the switch is the string true', async () => {
    for (const value of ['', 'false', '1', 'TRUE', 'staff', 'STAFF']) {
      vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', value);
      const res = await call('metadata', { method: 'GET', query: { doc: 'server' } });
      expect(res._status).toBe(503);
    }
  });

  it('are on in the staff stage only while the staff list names an account', async () => {
    vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'staff');
    for (const [list, status] of [
      [' , ', 503],
      ['user-1, user-2', 200],
    ] as const) {
      vi.stubEnv('MCP_ACCOUNT_ACCESS_STAFF', list);
      const res = await call('metadata', { method: 'GET', query: { doc: 'server' } });
      expect(res._status).toBe(status);
    }
  });

  it('name the account endpoint as the resource and this origin as its token server', async () => {
    const res = await call('metadata', { method: 'GET', query: { doc: 'resource' } });
    expect(res._status).toBe(200);
    expect(res._body).toMatchObject({
      resource: `${ORIGIN}/api/mcp/account`,
      authorization_servers: [ORIGIN],
      scopes_supported: ['library:read', 'library:write', 'library:edit'],
      bearer_methods_supported: ['header'],
    });
  });

  it('offer the code grant with PKCE S256 only, to public clients only', async () => {
    const res = await call('metadata', { method: 'GET', query: { doc: 'server' } });
    expect(res._body).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/api/oauth/authorize`,
      token_endpoint: `${ORIGIN}/api/oauth/token`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });

  it('refuse another method and an unknown document', async () => {
    expect((await call('metadata', { method: 'POST', query: { doc: 'server' } }))._status).toBe(
      405
    );
    expect((await call('metadata', { method: 'GET', query: { doc: 'other' } }))._status).toBe(404);
    expect((await call('metadata', { method: 'GET' }))._status).toBe(404);
  });
});

describe('the token endpoint', () => {
  it('is off unless the switch is on, and calls no store then', async () => {
    vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'false');
    const res = await call('token', { body: CODE_BODY });
    expect(res._status).toBe(503);
    expect(mocks.checkRateLimit).not.toHaveBeenCalled();
    expect(mocks.exchangeCode).not.toHaveBeenCalled();
  });

  it('exchanges a code and answers with tokens that no cache keeps', async () => {
    const res = await call('token', { body: CODE_BODY });
    expect(res._status).toBe(200);
    expect(res._body).toEqual({
      access_token: 'gflt_at_a',
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: 'gflt_rt_r',
      scope: 'library:read library:write',
    });
    expect(res._headers['Cache-Control']).toBe('no-store');
    expect(mocks.exchangeCode).toHaveBeenCalledWith(REDIS, {
      code: 'the-code',
      clientId: CODE_BODY.client_id,
      redirectUri: CODE_BODY.redirect_uri,
      codeVerifier: CODE_BODY.code_verifier,
      resource: undefined,
    });
  });

  it('takes the resource of the account endpoint, and refuses another one', async () => {
    const resource = `${ORIGIN}/api/mcp/account`;
    await call('token', { body: { ...CODE_BODY, resource } });
    expect(mocks.exchangeCode.mock.calls[0][1]).toMatchObject({ resource });
    const res = await call('token', { body: { ...CODE_BODY, resource: `${ORIGIN}/api/mcp` } });
    expect(res._status).toBe(400);
    expect(res._body).toEqual({ error: 'invalid_target' });
    expect(mocks.exchangeCode).toHaveBeenCalledTimes(1);
  });

  it.each(['client_id', 'code', 'redirect_uri', 'code_verifier'])(
    'refuses a code request with no %s',
    async (name) => {
      const res = await call('token', { body: { ...CODE_BODY, [name]: undefined } });
      expect(res._status).toBe(400);
      expect(res._body).toEqual({ error: 'invalid_request' });
      expect(mocks.exchangeCode).not.toHaveBeenCalled();
    }
  );

  const REFRESH_BODY = {
    grant_type: 'refresh_token',
    client_id: 'c',
    refresh_token: 'gflt_rt_old',
  };

  it.each([
    ['a code', { ...CODE_BODY, code: ['a', 'b'] }],
    ['a resource', { ...CODE_BODY, resource: ['https://a.test', 'https://b.test'] }],
    ['a scope', { ...REFRESH_BODY, scope: ['library:read', 'library:write'] }],
    ['a grant type', { ...CODE_BODY, grant_type: ['authorization_code', 'refresh_token'] }],
  ])('refuses %s that comes two times, and calls no store', async (_name, body) => {
    const res = await call('token', { body });
    expect(res._status).toBe(400);
    expect(res._body).toEqual({ error: 'invalid_request' });
    expect(mocks.exchangeCode).not.toHaveBeenCalled();
    expect(mocks.refreshTokens).not.toHaveBeenCalled();
  });

  it('refuses a null byte in a parameter', async () => {
    const res = await call('token', { body: { ...CODE_BODY, code: 'the\0code' } });
    expect(res._status).toBe(400);
    expect(res._body).toEqual({ error: 'invalid_request' });
    expect(mocks.exchangeCode).not.toHaveBeenCalled();
  });

  it('refuses a refresh for another resource, and does not use the token up', async () => {
    const res = await call('token', { body: { ...REFRESH_BODY, resource: `${ORIGIN}/api/mcp` } });
    expect(res._body).toEqual({ error: 'invalid_target' });
    expect(mocks.refreshTokens).not.toHaveBeenCalled();
    const empty = await call('token', { body: { ...CODE_BODY, resource: '' } });
    expect(empty._body).toEqual({ error: 'invalid_target' });
  });

  it.each(['', ' ', '  '])('refuses the scope "%s", which names no scope', async (scope) => {
    const res = await call('token', { body: { ...REFRESH_BODY, scope } });
    expect(res._body).toEqual({ error: 'invalid_scope' });
    expect(mocks.refreshTokens).not.toHaveBeenCalled();
  });

  it.each([undefined, 'application/json', 'text/plain'])(
    'refuses the content type %s',
    async (type) => {
      const headers: Record<string, string> = type === undefined ? {} : { 'content-type': type };
      const res = await call('token', { body: CODE_BODY, headers });
      expect(res._status).toBe(415);
      expect(mocks.exchangeCode).not.toHaveBeenCalled();
    }
  );

  it('refreshes tokens, with fewer scopes on request', async () => {
    const body = { grant_type: 'refresh_token', client_id: 'c', refresh_token: 'gflt_rt_old' };
    expect((await call('token', { body }))._status).toBe(200);
    expect(mocks.refreshTokens).toHaveBeenLastCalledWith(REDIS, {
      refreshToken: 'gflt_rt_old',
      clientId: 'c',
      scopes: undefined,
    });
    await call('token', { body: { ...body, scope: 'library:read' } });
    expect(mocks.refreshTokens.mock.calls[1][1]).toMatchObject({ scopes: ['library:read'] });
  });

  it('refuses an unknown scope and a refresh with no token', async () => {
    const body = { grant_type: 'refresh_token', client_id: 'c', refresh_token: 'gflt_rt_old' };
    expect((await call('token', { body: { ...body, scope: 'library:admin' } }))._body).toEqual({
      error: 'invalid_scope',
    });
    expect((await call('token', { body: { ...body, refresh_token: '' } }))._body).toEqual({
      error: 'invalid_request',
    });
    expect(mocks.refreshTokens).not.toHaveBeenCalled();
  });

  it('gives the refusal of the store as a 400 with its code', async () => {
    mocks.exchangeCode.mockResolvedValue({ ok: false, error: 'invalid_grant' });
    const res = await call('token', { body: CODE_BODY });
    expect(res._status).toBe(400);
    expect(res._body).toEqual({ error: 'invalid_grant' });
    expect(res._headers['Cache-Control']).toBe('no-store');
  });

  it('refuses another grant type, no grant type, no body and another method', async () => {
    expect((await call('token', { body: { grant_type: 'password' } }))._body).toEqual({
      error: 'unsupported_grant_type',
    });
    expect((await call('token', { body: {} }))._body).toEqual({ error: 'invalid_request' });
    expect((await call('token', {}))._body).toEqual({ error: 'invalid_request' });
    expect((await call('token', { method: 'GET' }))._status).toBe(405);
  });

  it('answers 429 over the rate limit, 503 with no Redis, and 500 with no detail on a throw', async () => {
    mocks.checkRateLimit.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 30 });
    const limited = await call('token', { body: CODE_BODY });
    expect(limited._status).toBe(429);
    expect(limited._headers['Retry-After']).toBe('30');
    expect(limited._headers['Cache-Control']).toBe('no-store');

    mocks.getRedis.mockReturnValueOnce(null);
    expect((await call('token', { body: CODE_BODY }))._status).toBe(503);

    mocks.exchangeCode.mockRejectedValueOnce(new Error('redis://secret-host is down'));
    const failed = await call('token', { body: CODE_BODY });
    expect(failed._status).toBe(500);
    expect(failed._body).toEqual({ error: 'server_error' });
    expect(failed._headers['Cache-Control']).toBe('no-store');
  });
});
