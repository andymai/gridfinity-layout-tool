/**
 * The scope challenge of the account door, with the SDK's client and an OAuth
 * provider: the client reads the challenge, finds both metadata documents, and
 * starts a new authorization with the larger scope set.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { OAuthClientProvider } from '@modelcontextprotocol/client';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const TOKEN = 'A'.repeat(43);
const CLIENT_ID = 'https://helper.example/client.json';

const mocks = vi.hoisted(() => ({ origin: '', scopes: [] as string[], count: 0 }));

vi.mock('../_lib/docsAsk/origin.js', () => ({
  appOrigin: () => mocks.origin,
  originAllowed: () => true,
}));
vi.mock('../_lib/serverEvents.js', () => ({
  captureServerEvent: () => undefined,
  withRequestMetrics: (_route: string, handler: unknown) => handler,
}));
vi.mock('../_lib/rateLimit.js', () => ({
  checkRateLimit: () => Promise.resolve({ allowed: true, retryAfterSeconds: 0 }),
  getClientIP: () => '203.0.113.9',
  getRedis: () => {
    const chain = {
      incrby: () => chain,
      expire: () => chain,
      exec: () =>
        Promise.resolve([
          [null, ++mocks.count],
          [null, 1],
        ]),
    };
    return { multi: () => chain };
  },
}));
vi.mock('../_lib/oauth/store.js', async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  readAccessToken: (_redis: unknown, token: string) =>
    Promise.resolve(
      token === TOKEN
        ? {
            grantId: 'g1',
            userId: 'u1',
            clientId: CLIENT_ID,
            clientName: 'Desk Helper',
            scopes: mocks.scopes,
          }
        : null
    ),
}));

let url: URL;
let server: http.Server;

beforeAll(async () => {
  const [{ default: account }, { default: metadata }] = await Promise.all([
    import('./account.js'),
    import('../oauth/metadata.js'),
  ]);
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString();
      const path = new URL(req.url ?? '/', 'http://x').pathname;
      const doc = path.startsWith('/.well-known/oauth-protected-resource')
        ? 'resource'
        : path.startsWith('/.well-known/oauth-authorization-server')
          ? 'server'
          : undefined;
      const vreq = Object.assign(req, {
        body: raw ? (JSON.parse(raw) as unknown) : undefined,
        query: doc ? { doc } : {},
      });
      const vres = Object.assign(res, {
        status(code: number) {
          res.statusCode = code;
          return vres;
        },
        json(body: unknown) {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
          return vres;
        },
      });
      const handler = doc ? metadata : account;
      void handler(vreq as unknown as VercelRequest, vres as unknown as VercelResponse);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  mocks.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  url = new URL(`${mocks.origin}/api/mcp/account`);
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  mocks.count = 0;
  vi.stubEnv('MCP_SERVER_ENABLED', 'true');
  vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'true');
});

function provider(scope: string, redirects: URL[]): OAuthClientProvider {
  return {
    redirectUrl: 'http://127.0.0.1:9/callback',
    clientMetadataUrl: CLIENT_ID,
    clientMetadata: { redirect_uris: ['http://127.0.0.1:9/callback'], client_name: 'Desk Helper' },
    clientInformation: () => ({ client_id: CLIENT_ID }),
    tokens: () => ({ access_token: TOKEN, token_type: 'Bearer', scope }),
    saveTokens: () => undefined,
    redirectToAuthorization: (authorizationUrl) => {
      redirects.push(authorizationUrl);
    },
    saveCodeVerifier: () => undefined,
    codeVerifier: () => 'verifier',
  };
}

describe('the scope challenge of the account door, with an OAuth client', () => {
  it('starts a new authorization for the scopes of the grant and the scope of the tool', async () => {
    mocks.scopes = ['library:read', 'library:write'];
    const redirects: URL[] = [];
    const client = new Client(
      { name: 'test-client', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        authProvider: provider('library:read library:write', redirects),
      })
    );
    expect((await client.listTools()).tools.map((tool) => tool.name)).toContain('apply_changes');
    expect(redirects).toEqual([]);

    await expect(
      client.callTool({ name: 'delete_layout', arguments: { layoutId: 'aaaaaaaaaaaa' } })
    ).rejects.toThrow();

    const [asked, ...more] = redirects;
    if (asked === undefined) throw new Error('The client started no authorization.');
    expect(more).toEqual([]);
    expect(`${asked.origin}${asked.pathname}`).toBe(`${mocks.origin}/api/oauth/authorize`);
    expect(asked.searchParams.get('scope')).toBe('library:read library:write library:edit');
    expect(asked.searchParams.get('resource')).toBe(`${mocks.origin}/api/mcp/account`);
    expect(asked.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(asked.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('starts no authorization for a tool of the grant', async () => {
    mocks.scopes = ['library:read', 'library:write', 'library:edit'];
    const redirects: URL[] = [];
    const client = new Client(
      { name: 'test-client', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        authProvider: provider('library:read library:write library:edit', redirects),
      })
    );
    await client.callTool({ name: 'list_versions', arguments: {} }).catch(() => undefined);
    expect(redirects).toEqual([]);
  });
});
