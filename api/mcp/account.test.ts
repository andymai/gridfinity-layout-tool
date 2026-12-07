/**
 * The account door of the MCP server over HTTP. The token store, the rate
 * limits and Redis are stand-ins.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_READ_TOOL_NAMES } from '../lib/mcp/accountTools.js';
import { ACCOUNT_WRITE_TOOL_NAMES } from '../lib/mcp/accountWriteTools.js';
import { ACCOUNT_EDIT_TOOL_NAMES } from '../lib/mcp/editTools.js';
import { ACCOUNT_PROPOSAL_TOOL_NAMES } from '../lib/mcp/proposalTools.js';

const TOKEN = 'A'.repeat(43);
const ORIGIN = 'https://gridfinitylayouttool.com';

const mocks = vi.hoisted(() => ({
  limited: new Set<string>(),
  redis: true,
  count: 0,
  read: [] as { token: string; resource: string }[],
  scopes: ['library:read'] as string[],
}));

vi.mock('../lib/serverEvents.js', () => ({
  captureServerEvent: () => undefined,
  withRequestMetrics: (_route: string, handler: unknown) => handler,
}));

vi.mock('../lib/rateLimit.js', () => ({
  checkRateLimit: (_who: string, action: string) =>
    Promise.resolve({ allowed: !mocks.limited.has(action), retryAfterSeconds: 30 }),
  getClientIP: () => '203.0.113.9',
  getRedis: () =>
    mocks.redis
      ? {
          multi: () => {
            const chain = {
              incrby: () => chain,
              expire: () => chain,
              exec: () =>
                Promise.resolve([
                  [null, ++mocks.count],
                  [null, 1],
                ]),
            };
            return chain;
          },
        }
      : null,
}));

vi.mock('../lib/oauth/store.js', async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  readAccessToken: (_redis: unknown, token: string, resource: string) => {
    mocks.read.push({ token, resource });
    return Promise.resolve(
      token === TOKEN
        ? {
            grantId: 'g1',
            userId: 'u1',
            clientId: 'https://helper.example/c',
            clientName: 'Desk Helper',
            scopes: mocks.scopes,
          }
        : null
    );
  },
}));

let url: URL;
let server: http.Server;

beforeAll(async () => {
  const { default: handler } = await import('./account.js');
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString();
      const vreq = Object.assign(req, { body: raw ? (JSON.parse(raw) as unknown) : undefined });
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
      void handler(vreq as unknown as VercelRequest, vres as unknown as VercelResponse);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/mcp/account`);
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  mocks.limited.clear();
  mocks.redis = true;
  mocks.count = 0;
  mocks.read = [];
  mocks.scopes = ['library:read'];
  vi.stubEnv('MCP_SERVER_ENABLED', 'true');
  vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'true');
  vi.stubEnv('VERCEL_ENV', '');
});
afterEach(() => vi.unstubAllEnvs());

function post(authorization?: string): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(authorization === undefined ? {} : { Authorization: authorization }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });
}

const METADATA = `${ORIGIN}/.well-known/oauth-protected-resource/api/mcp/account`;

describe('the account door of the MCP server', () => {
  it('serves the tools to a call with a valid token', async () => {
    const client = new Client(
      { name: 'test-client', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
      })
    );
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names).toContain('plan_layout');
    expect(names).toEqual(
      expect.arrayContaining([
        'list_my_layouts',
        'read_my_layout',
        'read_my_baseplate',
        'list_my_designs',
        'read_my_design',
      ])
    );
    expect(mocks.read.every((read) => read.resource === `${ORIGIN}/api/mcp/account`)).toBe(true);
    expect(mocks.count).toBeGreaterThan(0);
  });

  it('gives a grant without library:read no account tool', async () => {
    mocks.scopes = ['library:write'];
    const client = new Client(
      { name: 'test-client', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
      })
    );
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names.filter((name) => name.includes('_my_'))).toEqual([]);
    expect(names).toEqual(
      expect.arrayContaining([
        'save_layout',
        'save_design',
        'propose_changes',
        'propose_design_changes',
        'list_proposals',
      ])
    );
    expect(names).not.toContain('apply_changes');
  });

  it('gives the tool that changes a saved layout only to a grant with library:edit', async () => {
    mocks.scopes = ['library:read', 'library:write', 'library:edit'];
    const client = new Client(
      { name: 'test-client', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
      })
    );
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toContain('apply_changes');
  });

  it.each([
    [[]],
    [['library:read']],
    [['library:write']],
    [['library:edit']],
    [['library:read', 'library:write']],
    [['library:read', 'library:edit']],
    [['library:write', 'library:edit']],
    [['library:read', 'library:write', 'library:edit']],
  ])(
    'names in its instructions the account tools of the grant %j, and no other',
    async (scopes) => {
      mocks.scopes = scopes;
      const client = new Client(
        { name: 'test-client', version: '1.0.0' },
        { versionNegotiation: { mode: 'auto' } }
      );
      await client.connect(
        new StreamableHTTPClientTransport(url, {
          requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
        })
      );
      const instructions = client.getInstructions() ?? '';
      const listed = new Set((await client.listTools()).tools.map((tool) => tool.name));
      const account = [
        ...ACCOUNT_READ_TOOL_NAMES,
        ...ACCOUNT_WRITE_TOOL_NAMES,
        ...ACCOUNT_PROPOSAL_TOOL_NAMES,
        ...ACCOUNT_EDIT_TOOL_NAMES,
      ];
      expect(account.filter((name) => instructions.includes(name))).toEqual(
        account.filter((name) => listed.has(name))
      );
      expect(instructions).toContain('The planning tools keep nothing');
      expect(instructions).toContain("signed in to one maker's account");
    }
  );

  it('tells a client to keep no list in a shared cache', async () => {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${TOKEN}`,
        'Mcp-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'server/discover',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    });
    const body = (await response.json()) as { result: { ttlMs: number; cacheScope: string } };
    expect(body.result).toMatchObject({ ttlMs: 0, cacheScope: 'private' });
  });

  it('reads the scheme of the header in any case', async () => {
    expect((await post(`bearer ${TOKEN}`)).status).toBe(200);
    expect((await post(`BEARER ${TOKEN}`)).status).toBe(200);
  });

  it('answers a call with no token with a challenge that names the metadata', async () => {
    const res = await post();
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${METADATA}"`);
    expect(await res.json()).toMatchObject({ jsonrpc: '2.0', error: { code: -32000 } });
    expect(mocks.read).toEqual([]);
    expect(mocks.count).toBe(0);
  });

  it.each([
    ['a token that the store does not know', `Bearer ${'B'.repeat(43)}`, 1],
    ['another scheme', `Basic ${TOKEN}`, 0],
    ['a token with other characters', 'Bearer not a token', 0],
    ['a token that is too long', `Bearer ${'A'.repeat(129)}`, 0],
  ])('refuses %s as an invalid token', async (_name, authorization, reads) => {
    const res = await post(authorization);
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${METADATA}", error="invalid_token"`
    );
    expect(mocks.read).toHaveLength(reads);
    expect(mocks.count).toBe(0);
  });

  it('is off unless both switches are on, and then reads no token', async () => {
    vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', '');
    expect((await post(`Bearer ${TOKEN}`)).status).toBe(503);
    vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'true');
    vi.stubEnv('MCP_SERVER_ENABLED', '');
    expect((await post(`Bearer ${TOKEN}`)).status).toBe(503);
    expect(mocks.read).toEqual([]);
  });

  it('in the staff stage, serves a token of a listed account only', async () => {
    vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'staff');
    vi.stubEnv('MCP_ACCOUNT_ACCESS_STAFF', 'u2');
    const shut = await post(`Bearer ${TOKEN}`);
    expect(shut.status).toBe(503);
    expect(mocks.count).toBe(0);
    vi.stubEnv('MCP_ACCOUNT_ACCESS_STAFF', 'u2,u1');
    expect((await post(`Bearer ${TOKEN}`)).status).toBe(200);
    vi.stubEnv('MCP_ACCOUNT_ACCESS_STAFF', '');
    expect((await post(`Bearer ${TOKEN}`)).status).toBe(503);
  });

  it('limits calls by address before the token check, and by account after it', async () => {
    mocks.limited.add('mcp.call');
    expect((await post(`Bearer ${TOKEN}`)).status).toBe(429);
    expect(mocks.read).toEqual([]);
    mocks.limited.clear();
    mocks.limited.add('mcp.account');
    const res = await post(`Bearer ${TOKEN}`);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('30');
    expect(mocks.read).toHaveLength(1);
    expect(mocks.count).toBe(0);
  });

  it('answers 503 with a token when Redis is not there', async () => {
    mocks.redis = false;
    expect((await post(`Bearer ${TOKEN}`)).status).toBe(503);
  });
});
