import { describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import {
  DocumentTooLargeError,
  clientFromDocument,
  fetchClient,
  isPublicAddress,
  isRedirectUri,
  parseClientId,
  redirectUriAllowed,
  resolveClient,
} from './client';
import type { ClientDeps, OAuthClient } from './client';

const CLIENT_ID = 'https://client.test/oauth/metadata.json';
const PUBLIC = '93.184.216.34';
const DOCUMENT = {
  client_id: CLIENT_ID,
  client_name: 'Test assistant',
  redirect_uris: ['https://client.test/callback'],
  token_endpoint_auth_method: 'none',
};

function deps(over: Partial<ClientDeps> & { document?: unknown } = {}): ClientDeps {
  return {
    resolve: over.resolve ?? vi.fn(() => Promise.resolve([PUBLIC])),
    get:
      over.get ??
      vi.fn(() =>
        Promise.resolve({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          body: JSON.stringify(over.document ?? DOCUMENT),
        })
      ),
  };
}

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fd00::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '64:ff9b::a00:1',
    '64:ff9b:1::a00:1',
    '::ffff:7f00:1',
    '::7f00:1',
    '::127.0.0.1',
    '2002:7f00:1::1',
    '2001:0:7f00:1::1',
    '2001:db8::1',
    '100::1',
    '3fff::1',
    '4000::1',
    'fec0::1',
    'not-an-address',
    '',
  ])('refuses %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    PUBLIC,
    '8.8.8.8',
    '172.32.0.1',
    '2606:4700::1111',
    '2a00:1450:4001::200e',
    '::ffff:8.8.8.8',
  ])('accepts %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
});

describe('parseClientId', () => {
  it('accepts an HTTPS URL with a path', () => {
    expect(parseClientId(CLIENT_ID)?.hostname).toBe('client.test');
  });

  it.each([
    ['plain HTTP', 'http://client.test/metadata.json'],
    ['no path', 'https://client.test/'],
    ['no path and no slash', 'https://client.test'],
    ['a fragment', 'https://client.test/c#x'],
    ['an empty fragment', 'https://client.test/c#'],
    ['a query', 'https://client.test/c?x=1'],
    ['a port', 'https://client.test:8443/c'],
    ['the default port', 'https://client.test:443/c'],
    ['credentials', 'https://user:pass@client.test/c'],
    ['a double-dot segment', 'https://client.test/a/../c'],
    ['a single-dot segment', 'https://client.test/./c'],
    ['an encoded form that the parser changes', 'https://CLIENT.test/c'],
    ['an IPv4 host', 'https://93.184.216.34/c'],
    ['an IPv6 host', 'https://[2606:4700::1111]/c'],
    ['a host with no dot', 'https://localhost/c'],
    ['another scheme', 'javascript:alert(1)'],
    ['text that is no URL', 'client'],
    ['too many characters', `https://client.test/${'a'.repeat(600)}`],
  ])('refuses %s', (_name, value) => {
    expect(parseClientId(value)).toBeNull();
  });
});

describe('redirect URIs', () => {
  it.each([
    'https://client.test/callback',
    'http://localhost:3000/callback',
    'http://127.0.0.1/callback',
    'http://[::1]:8080/callback',
    'com.example.app://oauth/callback',
    'com.example.app:/oauth',
  ])('accepts %s', (uri) => {
    expect(isRedirectUri(uri)).toBe(true);
  });

  it.each([
    'http://client.test/callback',
    'http://localhost.evil.test/callback',
    'javascript:alert(1)',
    'data:text/html,x',
    'file:///etc/passwd',
    'mailto:someone@example.test',
    'myapp://callback',
    'cursor://anysphere.cursor-retrieval/oauth/callback',
    'blob:https://client.test/1',
    'https://client.test/callback#fragment',
    'https://user@client.test/callback',
    '/callback',
    '',
  ])('refuses %s', (uri) => {
    expect(isRedirectUri(uri)).toBe(false);
  });

  const client = (redirectUris: string[]): OAuthClient => ({
    clientId: CLIENT_ID,
    name: 'n',
    host: 'client.test',
    redirectUris,
  });

  it('matches a registered URI exactly', () => {
    const c = client(['https://client.test/callback']);
    expect(redirectUriAllowed(c, 'https://client.test/callback')).toBe(true);
    expect(redirectUriAllowed(c, 'https://client.test/callback/')).toBe(false);
    expect(redirectUriAllowed(c, 'https://client.test/callback?x=1')).toBe(false);
    expect(redirectUriAllowed(c, 'https://client.test:8443/callback')).toBe(false);
    expect(redirectUriAllowed(c, 'https://evil.test/callback')).toBe(false);
  });

  it('lets only a loopback URI differ in its port', () => {
    const c = client(['http://127.0.0.1/callback']);
    expect(redirectUriAllowed(c, 'http://127.0.0.1:51234/callback')).toBe(true);
    expect(redirectUriAllowed(c, 'http://127.0.0.1:51234/other')).toBe(false);
    expect(redirectUriAllowed(c, 'http://localhost:51234/callback')).toBe(false);
    expect(redirectUriAllowed(c, 'http://127.0.0.1:51234/callback/../callback')).toBe(false);
    expect(redirectUriAllowed(c, 'not a url')).toBe(false);
  });
});

describe('clientFromDocument', () => {
  const read = (document: unknown) => clientFromDocument(CLIENT_ID, 'client.test', document);

  it('reads a public client', () => {
    expect(read(DOCUMENT)).toEqual({
      ok: true,
      client: {
        clientId: CLIENT_ID,
        name: 'Test assistant',
        host: 'client.test',
        redirectUris: ['https://client.test/callback'],
      },
    });
  });

  it('refuses a document for another client id', () => {
    expect(read({ ...DOCUMENT, client_id: 'https://other.test/c' })).toEqual({
      ok: false,
      error: 'invalid_document',
    });
    expect(read({ ...DOCUMENT, client_id: undefined }).ok).toBe(false);
  });

  it.each([
    ['a shared secret method', { token_endpoint_auth_method: 'client_secret_post' }],
    ['a key method', { token_endpoint_auth_method: 'private_key_jwt' }],
    ['a client secret', { client_secret: 's' }],
    [
      'a list of methods without none',
      {
        token_endpoint_auth_method: undefined,
        token_endpoint_auth_methods_supported: ['private_key_jwt'],
      },
    ],
  ])('refuses %s, because only public clients get tokens', (_name, change) => {
    expect(read({ ...DOCUMENT, ...change })).toEqual({ ok: false, error: 'unsupported_client' });
  });

  // MCP SEP-3149: the list is authoritative, and the singular method is only the client's
  // preference. The server must not refuse a client because of an unsupported preference.
  it('takes a client whose list has none, whatever method it prefers', () => {
    const chatgpt = {
      client_id: CLIENT_ID,
      client_name: 'ChatGPT',
      redirect_uris: ['https://client.test/connector_platform_oauth_redirect'],
      token_endpoint_auth_method: 'private_key_jwt',
      token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
      grant_types: [
        'authorization_code',
        'refresh_token',
        'urn:ietf:params:oauth:grant-type:jwt-bearer',
      ],
      jwks_uri: 'https://client.test/oauth/jwks.json',
    };
    expect(read(chatgpt)).toEqual({
      ok: true,
      client: {
        clientId: CLIENT_ID,
        name: 'ChatGPT',
        host: 'client.test',
        redirectUris: ['https://client.test/connector_platform_oauth_redirect'],
      },
    });
    expect(
      read({
        ...DOCUMENT,
        token_endpoint_auth_method: undefined,
        token_endpoint_auth_methods_supported: ['none'],
      }).ok
    ).toBe(true);
  });

  it.each([
    [
      'a preference outside the list',
      {
        token_endpoint_auth_methods_supported: ['private_key_jwt'],
        token_endpoint_auth_method: 'none',
      },
    ],
    ['a list that is not a list of text', { token_endpoint_auth_methods_supported: 'none' }],
    ['an empty list', { token_endpoint_auth_methods_supported: [] }],
  ])('refuses %s of methods', (_name, change) => {
    expect(read({ ...DOCUMENT, ...change })).toEqual({ ok: false, error: 'invalid_document' });
  });

  it.each([
    ['no redirect URIs', { redirect_uris: undefined }],
    ['an empty list', { redirect_uris: [] }],
    ['a URI that is not text', { redirect_uris: [1] }],
    ['a URI with a refused scheme', { redirect_uris: ['javascript:alert(1)'] }],
    [
      'too many URIs',
      { redirect_uris: Array.from({ length: 11 }, (_, n) => `https://c.test/${n}`) },
    ],
  ])('refuses %s', (_name, change) => {
    expect(read({ ...DOCUMENT, ...change })).toEqual({ ok: false, error: 'invalid_document' });
  });

  it.each([[null], [[]], ['text'], [1]])('refuses the document %j', (document) => {
    expect(read(document).ok).toBe(false);
  });

  it('uses the host when the name is absent, empty or not text', () => {
    for (const client_name of [undefined, '', '   ', 5]) {
      const result = read({ ...DOCUMENT, client_name });
      expect(result.ok && result.client.name).toBe('client.test');
    }
  });

  it('removes control and bidi characters from the name, and cuts a long one', () => {
    const hidden = [0x202e, 0x07, 0x200b].map((code) => String.fromCodePoint(code));
    const client_name = `Good${hidden[0]}${hidden[1]} name${hidden[2]}`;
    const result = read({ ...DOCUMENT, client_name });
    expect(result.ok && result.client.name).toBe('Good name');
    const long = read({ ...DOCUMENT, client_name: 'x'.repeat(500) });
    expect(long.ok && long.client.name).toHaveLength(80);
    const pairs = read({ ...DOCUMENT, client_name: '😀'.repeat(100) });
    expect(pairs.ok && pairs.client.name).toBe('😀'.repeat(80));
  });
});

describe('fetchClient', () => {
  it('fetches the document from the address that passed the check', async () => {
    const d = deps();
    expect((await fetchClient(CLIENT_ID, d)).ok).toBe(true);
    expect(d.resolve).toHaveBeenCalledWith('client.test');
    expect(d.get).toHaveBeenCalledWith(new URL(CLIENT_ID), PUBLIC, expect.any(Number));
  });

  it('makes no request for a client id that is not valid', async () => {
    const d = deps();
    expect(await fetchClient('http://client.test/c', d)).toEqual({
      ok: false,
      error: 'invalid_client_id',
    });
    expect(d.resolve).not.toHaveBeenCalled();
  });

  it.each([
    ['a private address', ['10.0.0.5']],
    ['the metadata address of a cloud', ['169.254.169.254']],
    ['a private address after a public one', [PUBLIC, '127.0.0.1']],
    ['no address', []],
  ])('makes no request to a name with %s', async (_name, addresses) => {
    const d = deps({ resolve: () => Promise.resolve(addresses) });
    expect(await fetchClient(CLIENT_ID, d)).toEqual({ ok: false, error: 'unreachable' });
    expect(d.get).not.toHaveBeenCalled();
  });

  it('refuses a failed lookup, a failed request, a redirect and an error status', async () => {
    const failures: Partial<ClientDeps>[] = [
      { resolve: () => Promise.reject(new Error('ENOTFOUND')) },
      { get: () => Promise.reject(new Error('timeout')) },
      { get: () => Promise.resolve({ status: 302, contentType: 'application/json', body: '{}' }) },
      { get: () => Promise.resolve({ status: 404, contentType: 'application/json', body: '{}' }) },
    ];
    for (const failure of failures) {
      expect(await fetchClient(CLIENT_ID, deps(failure))).toEqual({
        ok: false,
        error: 'unreachable',
      });
    }
  });

  it('refuses a body that is not JSON, not typed as JSON, or too large', async () => {
    const body = JSON.stringify(DOCUMENT);
    const responses = [
      { status: 200, contentType: 'text/html', body },
      { status: 200, contentType: '', body },
      { status: 200, contentType: 'application/json', body: '<html>' },
    ];
    for (const response of responses) {
      const d = deps({ get: () => Promise.resolve(response) });
      expect(await fetchClient(CLIENT_ID, d)).toEqual({ ok: false, error: 'invalid_document' });
    }
  });

  it('refuses a body over the limit as a document, not as a host that is down', async () => {
    const d = deps({ get: () => Promise.reject(new DocumentTooLargeError()) });
    expect(await fetchClient(CLIENT_ID, d)).toEqual({ ok: false, error: 'invalid_document' });
  });

  it('stops a lookup that does not end, inside the one time budget', async () => {
    const d = { ...deps({ resolve: () => new Promise<string[]>(() => {}) }), timeoutMs: 20 };
    expect(await fetchClient(CLIENT_ID, d)).toEqual({ ok: false, error: 'unreachable' });
    expect(d.get).not.toHaveBeenCalled();
  });

  it('gives the request only the time that the lookup left', async () => {
    const resolve = () => new Promise<string[]>((done) => setTimeout(() => done([PUBLIC]), 30));
    const d = { ...deps({ resolve }), timeoutMs: 1000 };
    await fetchClient(CLIENT_ID, d);
    const left = vi.mocked(d.get).mock.calls[0][2];
    expect(left).toBeLessThanOrEqual(975);
    expect(left).toBeGreaterThan(0);
  });

  it('accepts a more specific JSON content type', async () => {
    const get = () =>
      Promise.resolve({
        status: 200,
        contentType: 'application/cimd+json',
        body: JSON.stringify(DOCUMENT),
      });
    expect((await fetchClient(CLIENT_ID, deps({ get }))).ok).toBe(true);
  });
});

describe('resolveClient', () => {
  function fakeRedis() {
    const values = new Map<string, string>();
    const set = vi.fn((key: string, value: string, _ex: string, _ttl: number) => {
      values.set(key, value);
      return Promise.resolve('OK');
    });
    const redis = { get: (key: string) => Promise.resolve(values.get(key) ?? null), set };
    return { redis: redis as unknown as Redis, set, values };
  }

  it('keeps a good document for an hour, and does not fetch it again', async () => {
    const { redis, set, values } = fakeRedis();
    const d = deps();
    const first = await resolveClient(redis, CLIENT_ID, d);
    const second = await resolveClient(redis, CLIENT_ID, d);
    expect(second).toEqual(first);
    expect(d.get).toHaveBeenCalledTimes(1);
    expect(set.mock.calls[0].slice(2)).toEqual(['EX', 3600]);
    expect([...values.keys()][0]).toMatch(/^oauth:client:[0-9a-f]{64}$/);
  });

  it('does not keep an error', async () => {
    const { redis, set } = fakeRedis();
    const bad = deps({ document: { ...DOCUMENT, client_id: 'https://other.test/c' } });
    expect((await resolveClient(redis, CLIENT_ID, bad)).ok).toBe(false);
    expect(set).not.toHaveBeenCalled();
    expect((await resolveClient(redis, CLIENT_ID, deps())).ok).toBe(true);
  });

  it('gives a good client when the cache write fails', async () => {
    const { redis, set } = fakeRedis();
    set.mockRejectedValueOnce(new Error('READONLY'));
    expect((await resolveClient(redis, CLIENT_ID, deps())).ok).toBe(true);
  });

  it('fetches again when the kept value is damaged', async () => {
    const { redis, values } = fakeRedis();
    await resolveClient(redis, CLIENT_ID, deps());
    const [key] = [...values.keys()];
    values.set(key, '{not json');
    const d = deps();
    expect((await resolveClient(redis, CLIENT_ID, d)).ok).toBe(true);
    expect(d.get).toHaveBeenCalledTimes(1);
  });

  it('reads no cache for a client id that is not valid', async () => {
    const { redis } = fakeRedis();
    const d = deps();
    expect(await resolveClient(redis, 'https://client.test/', d)).toEqual({
      ok: false,
      error: 'invalid_client_id',
    });
    expect(d.resolve).not.toHaveBeenCalled();
  });
});
