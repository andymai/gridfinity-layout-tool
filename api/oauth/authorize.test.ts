import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { PendingRequest } from '../_lib/oauth/request.js';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  getRedis: vi.fn(),
  resolveClient: vi.fn(),
  requireSession: vi.fn(),
  createAuthorizationCode: vi.fn(),
}));

vi.mock('../_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: mocks.getRedis,
  getClientIP: () => '198.51.100.7',
}));
vi.mock('../_lib/oauth/client.js', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  resolveClient: mocks.resolveClient,
}));
vi.mock('../_lib/session.js', () => ({ requireSession: mocks.requireSession }));
vi.mock('../_lib/oauth/store.js', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  createAuthorizationCode: mocks.createAuthorizationCode,
}));

const ORIGIN = 'https://gridfinitylayouttool.com';
const CLIENT_ID = 'https://client.test/oauth/metadata.json';
const REDIRECT = 'https://client.test/callback';
const CHALLENGE = 'c'.repeat(43);
const QUERY = {
  response_type: 'code',
  client_id: CLIENT_ID,
  redirect_uri: REDIRECT,
  code_challenge: CHALLENGE,
  code_challenge_method: 'S256',
  scope: 'library:read library:write',
  state: 'xyz',
  resource: `${ORIGIN}/api/mcp/account`,
};

function fakeRedis() {
  const values = new Map<string, string>();
  const ttls = new Map<string, number>();
  const redis = {
    get: (key: string) => Promise.resolve(values.get(key) ?? null),
    set: (key: string, value: string, _ex: string, ttl: number) => {
      values.set(key, value);
      ttls.set(key, ttl);
      return Promise.resolve('OK');
    },
    multi: () => {
      const results: [null, unknown][] = [];
      const chain = {
        get: (key: string) => {
          results.push([null, values.get(key) ?? null]);
          return chain;
        },
        del: (key: string) => {
          results.push([null, values.delete(key) ? 1 : 0]);
          return chain;
        },
        exec: () => Promise.resolve(results),
      };
      return chain;
    },
  };
  return { redis, values, ttls };
}

function createResponse() {
  const res = {
    _status: 0,
    _body: null as unknown,
    _location: '',
    _headers: {} as Record<string, string>,
    status(code: number) {
      res._status = code;
      return res;
    },
    end() {
      return res;
    },
    json(body: unknown) {
      res._body = body;
      return res;
    },
    redirect(code: number, url: string) {
      res._status = code;
      res._location = url;
      return res;
    },
    getHeader(name: string) {
      return res._headers[name];
    },
    setHeader(name: string, value: string) {
      res._headers[name] = value;
      return res;
    },
  };
  return res as unknown as VercelResponse & typeof res;
}

let store: ReturnType<typeof fakeRedis>;
let browserCookies: string[] = [];

async function authorize(
  query: Record<string, unknown> = QUERY,
  method = 'GET',
  headers: Record<string, string> = {}
) {
  const res = createResponse();
  const mod = await import('./authorize.js');
  await mod.default({ method, headers, query } as unknown as VercelRequest, res);
  const cookie = res._headers['Set-Cookie'] as string | undefined;
  if (cookie !== undefined) browserCookies.push(cookie.split(';')[0]);
  return res;
}

async function consent(request: {
  method?: string;
  query?: unknown;
  body?: unknown;
  headers?: Record<string, string | undefined>;
}) {
  const res = createResponse();
  const mod = await import('./consent.js');
  const headers = {
    'content-type': 'application/json',
    cookie: browserCookies.join('; '),
    ...request.headers,
  };
  await mod.default({ method: 'GET', query: {}, ...request, headers } as VercelRequest, res);
  return res;
}

const params = (location: string) => Object.fromEntries(new URL(location).searchParams);

async function pendingId(query: Record<string, unknown> = QUERY): Promise<string> {
  return params((await authorize(query))._location).request;
}

beforeEach(() => {
  vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'true');
  store = fakeRedis();
  browserCookies = [];
  mocks.checkRateLimit.mockResolvedValue({ allowed: true });
  mocks.getRedis.mockReturnValue(store.redis);
  mocks.resolveClient.mockResolvedValue({
    ok: true,
    client: {
      clientId: CLIENT_ID,
      name: 'Test assistant',
      host: 'client.test',
      redirectUris: [REDIRECT],
    },
  });
  mocks.requireSession.mockResolvedValue({ userId: 'user-1' });
  mocks.createAuthorizationCode.mockResolvedValue('the-code');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('GET /api/oauth/authorize', () => {
  it('sends the maker to the consent page with a pending request that lives 10 minutes', async () => {
    const res = await authorize();
    expect(res._status).toBe(302);
    const url = new URL(res._location);
    expect(`${url.origin}${url.pathname}`).toBe(`${ORIGIN}/connect`);
    const id = url.searchParams.get('request') ?? '';
    expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [key] = [...store.values.keys()];
    expect(key).toMatch(/^oauth:request:[0-9a-f]{64}$/);
    expect(key).not.toContain(id);
    expect(store.ttls.get(key)).toBe(600);
    expect(JSON.parse(store.values.get(key) ?? '')).toEqual({
      clientId: CLIENT_ID,
      clientName: 'Test assistant',
      clientHost: 'client.test',
      redirectUri: REDIRECT,
      scopes: ['library:read', 'library:write'],
      resource: `${ORIGIN}/api/mcp/account`,
      codeChallenge: CHALLENGE,
      state: 'xyz',
      browser: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
    } satisfies PendingRequest);
    expect(res._headers['Set-Cookie']).toMatch(
      /^gflt_consent_browser_[0-9a-f]{16}=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600$/
    );
    expect(store.values.get(key)).not.toContain(browserCookies[0].split('=')[1]);
    expect(key).toContain(browserCookies[0].split('=')[0].slice(-16));
  });

  it('gives each request its own cookie, so that two requests of one browser both work', async () => {
    const first = await pendingId();
    const second = await pendingId();
    expect(new Set(browserCookies.map((cookie) => cookie.split('=')[0])).size).toBe(2);
    expect((await consent({ query: { request: first } }))._status).toBe(200);
    expect((await consent({ query: { request: second } }))._status).toBe(200);
    const swapped = browserCookies.map((cookie, index) => {
      const other = browserCookies[1 - index];
      return `${cookie.split('=')[0]}=${other.split('=')[1]}`;
    });
    const headers = { cookie: swapped.join('; ') };
    expect((await consent({ query: { request: first }, headers }))._status).toBe(404);
  });

  it('is off unless the switch is on, and looks up no client then', async () => {
    vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'false');
    const res = await authorize();
    expect(params(res._location)).toEqual({ error: 'unavailable' });
    expect(mocks.resolveClient).not.toHaveBeenCalled();
  });

  it('checks the rate limit before the client lookup, which makes a request to another host', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    const res = await authorize();
    expect(params(res._location)).toEqual({ error: 'rate_limited' });
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('198.51.100.7', 'oauth.authorize');
    expect(mocks.resolveClient).not.toHaveBeenCalled();
  });

  it.each([
    ['no client id', { ...QUERY, client_id: undefined }, 'invalid_client'],
    ['a client id two times', { ...QUERY, client_id: [CLIENT_ID, CLIENT_ID] }, 'invalid_client'],
    ['no redirect URI', { ...QUERY, redirect_uri: undefined }, 'invalid_redirect'],
    [
      'another redirect URI',
      { ...QUERY, redirect_uri: 'https://evil.test/cb' },
      'invalid_redirect',
    ],
    [
      'a redirect URI two times',
      { ...QUERY, redirect_uri: [REDIRECT, 'https://evil.test/cb'] },
      'invalid_redirect',
    ],
  ])('shows %s on our page, and never redirects to the client', async (_name, query, error) => {
    const res = await authorize(query);
    expect(new URL(res._location).origin).toBe(ORIGIN);
    expect(params(res._location)).toEqual({ error });
    expect(store.values.size).toBe(0);
  });

  it('shows a client that does not resolve on our page', async () => {
    mocks.resolveClient.mockResolvedValue({ ok: false, error: 'unreachable' });
    const res = await authorize({ ...QUERY, redirect_uri: 'https://evil.test/cb' });
    expect(new URL(res._location).origin).toBe(ORIGIN);
    expect(params(res._location)).toEqual({ error: 'invalid_client' });
  });

  it.each([
    ['no response type', { response_type: undefined }, 'invalid_request'],
    ['the token response type', { response_type: 'token' }, 'unsupported_response_type'],
    ['no code challenge', { code_challenge: undefined }, 'invalid_request'],
    ['a short code challenge', { code_challenge: 'abc' }, 'invalid_request'],
    ['the plain challenge method', { code_challenge_method: 'plain' }, 'invalid_request'],
    ['no challenge method', { code_challenge_method: undefined }, 'invalid_request'],
    ['an unknown scope', { scope: 'library:read admin' }, 'invalid_scope'],
    ['an empty scope', { scope: ' ' }, 'invalid_scope'],
    ['a scope two times', { scope: ['library:read', 'library:write'] }, 'invalid_request'],
    ['another resource', { resource: `${ORIGIN}/api/mcp` }, 'invalid_target'],
    ['a resource two times', { resource: ['a', 'b'] }, 'invalid_request'],
  ])('shows %s on our page, with no redirect to the client', async (_name, change, error) => {
    const res = await authorize({ ...QUERY, ...change });
    expect(new URL(res._location).origin).toBe(ORIGIN);
    expect(params(res._location)).toEqual({ error });
    expect(store.values.size).toBe(0);
  });

  it('refuses a state that is too long or comes two times, and does not echo it', async () => {
    for (const state of ['s'.repeat(513), ['a', 'b']]) {
      const res = await authorize({ ...QUERY, state });
      expect(params(res._location)).toEqual({ error: 'invalid_request' });
    }
  });

  it('gives only the read scope to a request with no scope, and the account resource to one with no resource', async () => {
    await authorize({ ...QUERY, scope: undefined, resource: undefined, state: undefined });
    const stored = JSON.parse([...store.values.values()][0]) as PendingRequest;
    expect(stored.scopes).toEqual(['library:read']);
    expect(stored.resource).toBe(`${ORIGIN}/api/mcp/account`);
    expect(stored.state).toBeUndefined();
  });

  it('refuses another method, and shows a throw as unavailable with no detail', async () => {
    expect((await authorize(QUERY, 'POST'))._status).toBe(405);
    mocks.resolveClient.mockRejectedValue(new Error('redis://secret-host'));
    expect(params((await authorize())._location)).toEqual({ error: 'unavailable' });
  });
});

describe('/api/oauth/consent', () => {
  it('describes a pending request to the signed-in maker', async () => {
    const res = await consent({ query: { request: await pendingId() } });
    expect(res._status).toBe(200);
    expect(res._body).toEqual({
      clientName: 'Test assistant',
      clientHost: 'client.test',
      redirectTarget: 'client.test',
      scopes: ['library:read', 'library:write'],
      optional: [],
    });
    expect(res._headers['Cache-Control']).toBe('no-store');
  });

  describe('for a request that asks to edit', () => {
    const EDIT = { ...QUERY, scope: 'library:read library:write library:edit' };
    const granted = () =>
      (mocks.createAuthorizationCode.mock.calls[0]?.[1] as { scopes: string[] } | undefined)
        ?.scopes;

    it('names the edit scope as the one that the maker turns on', async () => {
      const res = await consent({ query: { request: await pendingId(EDIT) } });
      expect(res._body).toMatchObject({
        scopes: ['library:read', 'library:write', 'library:edit'],
        optional: ['library:edit'],
      });
    });

    it('leaves the edit scope out of the grant when the answer does not name it', async () => {
      const id = await pendingId(EDIT);
      const res = await consent({ method: 'POST', body: { request: id, approve: true } });
      expect(res._status).toBe(200);
      expect(granted()).toEqual(['library:read', 'library:write']);
    });

    it('puts the edit scope in the grant when the answer names it', async () => {
      const id = await pendingId(EDIT);
      await consent({
        method: 'POST',
        body: { request: id, approve: true, optIn: ['library:edit'] },
      });
      expect(granted()).toEqual(['library:read', 'library:write', 'library:edit']);
    });

    it.each([
      ['a scope that comes with Allow', ['library:write']],
      ['a scope that the server does not have', ['library:admin']],
      ['text in place of a list', 'library:edit'],
      ['a list that holds no text', [['library:edit']]],
    ])('refuses %s as a choice, and keeps the request', async (_name, optIn) => {
      const id = await pendingId(EDIT);
      const res = await consent({ method: 'POST', body: { request: id, approve: true, optIn } });
      expect(res._status).toBe(400);
      expect(mocks.createAuthorizationCode).not.toHaveBeenCalled();
      expect(store.values.size).toBe(1);
    });

    it('refuses a choice that the request did not ask for', async () => {
      const id = await pendingId();
      const res = await consent({
        method: 'POST',
        body: { request: id, approve: true, optIn: ['library:edit'] },
      });
      expect(res._status).toBe(400);
      expect(mocks.createAuthorizationCode).not.toHaveBeenCalled();
    });

    it('makes no grant with no scope in it', async () => {
      const id = await pendingId({ ...QUERY, scope: 'library:edit' });
      const res = await consent({ method: 'POST', body: { request: id, approve: true } });
      expect(res._status).toBe(400);
      expect(mocks.createAuthorizationCode).not.toHaveBeenCalled();
      const chosen = await consent({
        method: 'POST',
        body: { request: id, approve: true, optIn: ['library:edit'] },
      });
      expect(chosen._status).toBe(200);
      expect(granted()).toEqual(['library:edit']);
    });
  });

  it('shows the scheme of an app redirect, which has no host', async () => {
    const redirect = 'com.example.app:/oauth';
    mocks.resolveClient.mockResolvedValue({
      ok: true,
      client: { clientId: CLIENT_ID, name: 'App', host: 'client.test', redirectUris: [redirect] },
    });
    const res = await consent({
      query: { request: await pendingId({ ...QUERY, redirect_uri: redirect }) },
    });
    expect(res._body).toMatchObject({ redirectTarget: 'com.example.app:' });
  });

  it('needs a session for each method, and reads nothing with none', async () => {
    const id = await pendingId();
    mocks.requireSession.mockImplementation((_req: unknown, res: VercelResponse) => {
      res.status(401).json({ error: 'Not signed in' });
      return Promise.resolve(null);
    });
    expect((await consent({ query: { request: id } }))._status).toBe(401);
    const post = await consent({ method: 'POST', body: { request: id, approve: true } });
    expect(post._status).toBe(401);
    expect(mocks.createAuthorizationCode).not.toHaveBeenCalled();
    expect(store.values.size).toBe(1);
  });

  it('makes a code for the signed-in account on approval, and sends it to the client', async () => {
    const id = await pendingId();
    const res = await consent({ method: 'POST', body: { request: id, approve: true } });
    expect(res._status).toBe(200);
    const { redirectTo } = res._body as { redirectTo: string };
    expect(redirectTo.startsWith(`${REDIRECT}?`)).toBe(true);
    expect(params(redirectTo)).toEqual({ code: 'the-code', state: 'xyz', iss: ORIGIN });
    expect(res._headers['Set-Cookie']).toBe(
      `${browserCookies[0].split('=')[0]}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
    );
    expect(mocks.createAuthorizationCode).toHaveBeenCalledWith(store.redis, {
      userId: 'user-1',
      clientId: CLIENT_ID,
      clientName: 'Test assistant',
      redirectUri: REDIRECT,
      scopes: ['library:read', 'library:write'],
      resource: `${ORIGIN}/api/mcp/account`,
      codeChallenge: CHALLENGE,
    });
  });

  it('in the staff stage, answers a listed account and makes no code for another one', async () => {
    vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'staff');
    vi.stubEnv('MCP_ACCOUNT_ACCESS_STAFF', 'user-2, user-1');
    const id = await pendingId();
    expect((await consent({ query: { request: id } }))._status).toBe(200);
    mocks.requireSession.mockResolvedValue({ userId: 'user-3' });
    expect((await consent({ query: { request: id } }))._status).toBe(503);
    const refused = await consent({ method: 'POST', body: { request: id, approve: true } });
    expect(refused._status).toBe(503);
    expect(mocks.createAuthorizationCode).not.toHaveBeenCalled();
    // A part of a listed id is no match.
    mocks.requireSession.mockResolvedValue({ userId: 'user' });
    expect((await consent({ query: { request: id } }))._status).toBe(503);
    mocks.requireSession.mockResolvedValue({ userId: 'user-1' });
    const approved = await consent({ method: 'POST', body: { request: id, approve: true } });
    expect(approved._status).toBe(200);
    expect(mocks.createAuthorizationCode).toHaveBeenCalledTimes(1);
  });

  it('answers only the browser that made the request', async () => {
    const id = await pendingId();
    const name = browserCookies[0].split('=')[0];
    for (const cookie of ['', `${name}=${'x'.repeat(43)}`, `${name}=%E0`]) {
      const headers = { cookie };
      expect((await consent({ query: { request: id }, headers }))._status).toBe(404);
      for (const approve of [true, false]) {
        const post = await consent({ method: 'POST', body: { request: id, approve }, headers });
        expect(post._status).toBe(404);
      }
    }
    expect(mocks.createAuthorizationCode).not.toHaveBeenCalled();
    expect(store.values.size).toBe(1);
    expect((await consent({ query: { request: id } }))._status).toBe(200);
  });

  it('answers a request one time only', async () => {
    const id = await pendingId();
    await consent({ method: 'POST', body: { request: id, approve: true } });
    const again = await consent({ method: 'POST', body: { request: id, approve: true } });
    expect(again._status).toBe(404);
    expect(mocks.createAuthorizationCode).toHaveBeenCalledTimes(1);
    expect((await consent({ query: { request: id } }))._status).toBe(404);
  });

  it('keeps the request for a retry when the code write fails', async () => {
    const id = await pendingId();
    mocks.createAuthorizationCode.mockRejectedValueOnce(new Error('READONLY'));
    const failed = await consent({ method: 'POST', body: { request: id, approve: true } });
    expect(failed._status).toBe(500);
    const retry = await consent({ method: 'POST', body: { request: id, approve: true } });
    expect(params((retry._body as { redirectTo: string }).redirectTo).code).toBe('the-code');
  });

  it('sends out one code when two approvals overlap', async () => {
    const id = await pendingId();
    mocks.createAuthorizationCode.mockResolvedValueOnce('code-a').mockResolvedValueOnce('code-b');
    const answers = await Promise.all([
      consent({ method: 'POST', body: { request: id, approve: true } }),
      consent({ method: 'POST', body: { request: id, approve: true } }),
    ]);
    expect(answers.map((res) => res._status).sort()).toEqual([200, 404]);
  });

  it.each([undefined, 'text/plain', 'application/x-www-form-urlencoded'])(
    'refuses a POST with the content type %s',
    async (type) => {
      const id = await pendingId();
      const headers = { 'content-type': type };
      const res = await consent({ method: 'POST', body: { request: id, approve: true }, headers });
      expect(res._status).toBe(415);
      expect(store.values.size).toBe(1);
    }
  );

  it('makes no code on a refusal, and tells the client', async () => {
    const id = await pendingId();
    const res = await consent({ method: 'POST', body: { request: id, approve: false } });
    const { redirectTo } = res._body as { redirectTo: string };
    expect(params(redirectTo)).toEqual({ error: 'access_denied', state: 'xyz', iss: ORIGIN });
    expect(mocks.createAuthorizationCode).not.toHaveBeenCalled();
    expect(store.values.size).toBe(0);
  });

  it.each([
    ['no body', undefined],
    ['no answer', { request: 'r'.repeat(43) }],
    ['an answer that is text', { request: 'r'.repeat(43), approve: 'true' }],
    ['an id of the wrong shape', { request: 'short', approve: true }],
    ['an id that is a list', { request: ['r'.repeat(43)], approve: true }],
  ])('refuses %s', async (_name, body) => {
    const res = await consent({ method: 'POST', body });
    expect(res._status).toBe(400);
    expect(mocks.createAuthorizationCode).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown or expired request', async () => {
    expect((await consent({ query: { request: 'r'.repeat(43) } }))._status).toBe(404);
    expect((await consent({ query: {} }))._status).toBe(404);
    const post = await consent({
      method: 'POST',
      body: { request: 'r'.repeat(43), approve: true },
    });
    expect(post._status).toBe(404);
  });

  it('is limited per account, answers OPTIONS, and is closed to another method', async () => {
    expect((await consent({ method: 'DELETE' }))._status).toBe(405);
    expect((await consent({ method: 'OPTIONS' }))._status).toBe(204);
    expect((await authorize(QUERY, 'OPTIONS'))._status).toBe(204);
    mocks.checkRateLimit
      .mockResolvedValueOnce({ allowed: true })
      .mockResolvedValue({ allowed: false, retryAfterSeconds: 9 });
    expect((await consent({ query: { request: 'r'.repeat(43) } }))._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenLastCalledWith('user-1', 'oauth.consent');
  });

  it('limits by address before the session check, which reads Redis, and is off with the switch', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 9 });
    expect((await consent({ query: { request: 'r'.repeat(43) } }))._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('198.51.100.7', 'oauth.consent');
    expect(mocks.requireSession).not.toHaveBeenCalled();
    mocks.checkRateLimit.mockResolvedValue({ allowed: true });
    vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', '');
    expect((await consent({ query: { request: 'r'.repeat(43) } }))._status).toBe(503);
  });
});
