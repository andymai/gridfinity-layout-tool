/**
 * The account door of the MCP server over HTTP. The token store, the rate
 * limits and Redis are stand-ins.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { accountStore } from '../_lib/mcp/accountStore.js';
import { ACCOUNT_READ_TOOL_NAMES } from '../_lib/mcp/accountTools.js';
import { ACCOUNT_WRITE_TOOL_NAMES } from '../_lib/mcp/accountWriteTools.js';
import { ACCOUNT_EDIT_TOOL_NAMES } from '../_lib/mcp/editTools.js';
import { ACCOUNT_PROPOSAL_TOOL_NAMES } from '../_lib/mcp/proposalTools.js';
import { needsAccess } from '../_lib/mcp/scopeGate.js';
import { holdPostHogBatches } from '../_lib/mcp/testing/postHogBatches.js';
import { oauthGrantKey } from '../_lib/redisKeys.js';

const TOKEN = 'A'.repeat(43);
const ORIGIN = 'https://gridfinitylayouttool.com';

const mocks = vi.hoisted(() => ({
  limited: new Set<string>(),
  redis: true,
  count: 0,
  read: [] as { token: string; resource: string }[],
  scopes: ['library:read'] as string[],
  accessKeys: [] as (string | null)[],
}));

vi.mock('../_lib/serverEvents.js', () => ({
  captureServerEvent: () => undefined,
  withRequestMetrics: (_route: string, handler: unknown) => handler,
}));

vi.mock('../_lib/rateLimit.js', () => ({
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

vi.mock('../_lib/mcp/accountStore.js', async (actual) => {
  const real = await actual<{ accountStore: typeof accountStore }>();
  return {
    ...real,
    accountStore: (...args: Parameters<typeof accountStore>) => {
      mocks.accessKeys.push(args[1]);
      return real.accountStore(...args);
    },
  };
});

vi.mock('../_lib/oauth/store.js', async (actual) => ({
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
  mocks.accessKeys = [];
  vi.stubEnv('MCP_SERVER_ENABLED', 'true');
  vi.stubEnv('MCP_ACCOUNT_ACCESS_ENABLED', 'true');
  vi.stubEnv('VERCEL_ENV', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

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

function call(method: string, params: Record<string, unknown>): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${TOKEN}`,
      'MCP-Protocol-Version': '2025-06-18',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
}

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

  it('ties the writes of a call to its grant', async () => {
    expect((await call('tools/call', { name: 'list_my_layouts', arguments: {} })).status).toBe(200);
    expect(mocks.accessKeys).toEqual([oauthGrantKey('g1')]);
  });

  it('marks its PostHog events as account access', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
    const sent = holdPostHogBatches();
    const client = new Client(
      { name: 'test-client', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
      })
    );
    await client.listTools();
    await client.close();
    await vi.waitFor(() => expect(sent.map((e) => e.event)).toContain('$mcp_tools_list'));
    expect(sent.map((e) => e.properties.mcp_access)).toEqual(sent.map(() => 'account'));
  });

  it('takes feedback from an assistant with any grant', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
    const sent = holdPostHogBatches();
    const response = await call('tools/call', {
      name: 'send_feedback',
      arguments: { feedback_type: 'issue', summary: 'list_my_layouts gives no dates.' },
    });
    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(sent.map((e) => e.event)).toContain('$mcp_feedback'));
    expect(sent.find((e) => e.event === '$mcp_feedback')?.properties).toMatchObject({
      $mcp_feedback_type: 'issue',
      mcp_access: 'account',
    });
  });

  describe('the reason of a failed call', () => {
    const renameAndRecord = async (args: Record<string, unknown>) => {
      vi.stubEnv('VERCEL_ENV', 'production');
      vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
      mocks.scopes = ['library:read', 'library:write', 'library:edit'];
      const sent = holdPostHogBatches();
      const client = new Client(
        { name: 'test-client', version: '1.0.0' },
        { versionNegotiation: { mode: 'auto' } }
      );
      await client.connect(
        new StreamableHTTPClientTransport(url, {
          requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
        })
      );
      const result = (await client.callTool({ name: 'rename_item', arguments: args })) as {
        isError?: boolean;
        content: { type: string; text?: string }[];
      };
      await client.close();
      await vi.waitFor(() => expect(sent.map((e) => e.event)).toContain('$mcp_tool_call'));
      const text = result.content.map((part) => part.text ?? '').join('');
      return { sent, result, text };
    };

    it('records input as the reason of a rename with a blank name', async () => {
      const { sent, result, text } = await renameAndRecord({
        kind: 'layout',
        id: 'not an id',
        name: '   ',
      });
      expect(result.isError).toBe(true);
      expect(sent.find((e) => e.event === '$mcp_tool_call')?.properties).toMatchObject({
        $mcp_tool_name: 'rename_item',
        $mcp_is_error: true,
        $mcp_error_type: 'input',
      });
      expect(text).not.toBe('');
      expect(JSON.stringify(sent)).not.toContain(text);
    });

    it('records gone as the reason of a rename of an unknown id', async () => {
      const { sent, result, text } = await renameAndRecord({
        kind: 'layout',
        id: 'not an id',
        name: 'Desk drawer',
      });
      expect(result.isError).toBe(true);
      expect(sent.find((e) => e.event === '$mcp_tool_call')?.properties).toMatchObject({
        $mcp_tool_name: 'rename_item',
        $mcp_is_error: true,
        $mcp_error_type: 'gone',
      });
      expect(text).toContain('no layout with this id');
      expect(JSON.stringify(sent)).not.toContain(text);
      expect(JSON.stringify(sent)).not.toContain('Desk drawer');
    });
  });

  it('lists each account tool for a grant of any scope', async () => {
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
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining([
        ...ACCOUNT_READ_TOOL_NAMES,
        ...ACCOUNT_WRITE_TOOL_NAMES,
        ...ACCOUNT_PROPOSAL_TOOL_NAMES,
        ...ACCOUNT_EDIT_TOOL_NAMES,
      ])
    );
  });

  it.each([
    [['library:write'], 'list_my_layouts', 'library:read', 'library:read library:write'],
    [['library:read'], 'save_layout', 'library:write', 'library:read library:write'],
    [['library:read'], 'list_proposals', 'library:write', 'library:read library:write'],
    [
      ['library:read', 'library:write'],
      'apply_changes',
      'library:edit',
      'library:read library:write library:edit',
    ],
    [['library:write'], 'list_versions', 'library:edit', 'library:write library:edit'],
    [[], 'read_my_design', 'library:read', 'library:read'],
  ] as const)(
    'answers a grant of %j that calls %s with a challenge for %s',
    async (scopes, name, needed, asked) => {
      mocks.scopes = [...scopes];
      const response = await call('tools/call', { name, arguments: {} });
      expect(response.status).toBe(403);
      expect(response.headers.get('WWW-Authenticate')).toBe(
        `Bearer error="insufficient_scope", scope="${asked}", resource_metadata="${METADATA}", error_description="This tool needs the scope ${needed}"`
      );
      const body = (await response.json()) as { error: { message: string } };
      expect(body.error.message).toBe(needsAccess(needed));
      expect(mocks.count).toBe(0);
    }
  );

  it.each([
    ['a tool of the grant', ['library:read'], 'tools/call', { name: 'list_my_layouts' }],
    ['a planning tool', [], 'tools/call', { name: 'plan_layout' }],
    ['a tool that the server does not have', [], 'tools/call', { name: 'no_such_tool' }],
    ['a call with no tool name', [], 'tools/call', {}],
    ['the tool list', [], 'tools/list', {}],
  ] as const)('sends no scope challenge for %s', async (_name, scopes, method, params) => {
    mocks.scopes = [...scopes];
    const response = await call(method, { ...params, arguments: {} });
    expect(response.status).not.toBe(403);
    expect(response.headers.get('WWW-Authenticate')).toBeNull();
  });

  it('gives the scopes of the challenge to a client of the SDK', async () => {
    mocks.scopes = ['library:read', 'library:write'];
    const client = new Client(
      { name: 'test-client', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
      })
    );
    const refused = await client
      .callTool({ name: 'delete_layout', arguments: { layoutId: 'aaaaaaaaaaaa' } })
      .then(
        () => null,
        (error: unknown) => error as { requiredScope?: string; errorDescription?: string }
      );
    expect(refused?.requiredScope).toBe('library:read library:write library:edit');
    expect(refused?.errorDescription).toBe('This tool needs the scope library:edit');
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
