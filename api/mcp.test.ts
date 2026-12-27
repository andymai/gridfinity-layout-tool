/**
 * The MCP server through the official SDK client over HTTP, so the protocol
 * path is the one a hosted client takes. Rate limits and Redis are stand-ins.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { Client as LegacyClient } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport as LegacyTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AgentModule from './_lib/agent/index.js';
import { holdPostHogBatches } from './_lib/mcp/testing/postHogBatches.js';

const mocks = vi.hoisted(() => ({
  allowed: true,
  count: 0,
  counts: {} as Record<string, number>,
  redisFails: false,
  binSizeThrows: false,
}));

vi.mock('./_lib/agent/index.js', async (actual) => {
  const agent = await actual<typeof AgentModule>();
  return {
    ...agent,
    runBinSizeFor: (...args: Parameters<typeof agent.runBinSizeFor>) => {
      if (mocks.binSizeThrows) throw new Error('bin sizes broke at redis.internal:6379');
      return agent.runBinSizeFor(...args);
    },
  };
});

vi.mock('./_lib/serverEvents.js', () => ({
  captureServerEvent: () => undefined,
  withRequestMetrics: (_route: string, handler: unknown) => handler,
}));

vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: () => Promise.resolve({ allowed: mocks.allowed, retryAfterSeconds: 30 }),
  getClientIP: () => '203.0.113.9',
  getRedis: () => ({
    multi: () => {
      let counter = '';
      let added = 0;
      const chain = {
        incrby: (key: string, uses: number) => {
          counter = key.slice(0, key.lastIndexOf(':'));
          added = uses;
          return chain;
        },
        expire: () => chain,
        exec: () => {
          if (mocks.redisFails) return Promise.reject(new Error('redis down'));
          let count: number;
          if (counter === 'mcp:calls') {
            mocks.count += added;
            count = mocks.count;
          } else {
            count = (mocks.counts[counter] ?? 0) + added;
            mocks.counts[counter] = count;
          }
          return Promise.resolve([
            [null, count],
            [null, 1],
          ]);
        },
      };
      return chain;
    },
  }),
}));

let url: URL;
let server: http.Server;

beforeAll(async () => {
  const { default: handler } = await import('./mcp.js');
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
  url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/mcp`);
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  mocks.allowed = true;
  mocks.count = 0;
  mocks.counts = {};
  mocks.redisFails = false;
  mocks.binSizeThrows = false;
  vi.stubEnv('MCP_SERVER_ENABLED', 'true');
  vi.stubEnv('VERCEL_ENV', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

interface ToolClient {
  listTools(): Promise<{ tools: unknown[] }>;
  callTool(call: {
    name: string;
    arguments: Record<string, unknown>;
    _meta?: Record<string, unknown>;
  }): Promise<unknown>;
  close(): Promise<void>;
}

async function connect(headers?: Record<string, string>): Promise<Client> {
  const client = new Client(
    { name: 'test-client', version: '1.0.0' },
    { versionNegotiation: { mode: 'auto' } }
  );
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
  return client;
}

// The v1 SDK client: it opens with `initialize` and speaks 2025-11-25.
async function connectLegacy(headers?: Record<string, string>): Promise<LegacyClient> {
  const client = new LegacyClient({ name: 'legacy-client', version: '1.0.0' });
  await client.connect(new LegacyTransport(url, { requestInit: { headers } }));
  return client;
}

describe('the MCP server', () => {
  it('lists the tools, each read-only, with instructions', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'baseplate_setup',
      'bin_size_for',
      'check_layout',
      'design_bin',
      'design_bins',
      'docs_read',
      'docs_search',
      'drawer_fit',
      'plan_drawers',
      'plan_layout',
      'print_estimate',
      'split_plan',
    ]);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(tool.inputSchema.type).toBe('object');
    }
    expect(client.getInstructions()).toContain('plan_layout');
    await client.close();
  });

  it('runs a calculator and returns a plan with a link to open it', async () => {
    const client = await connect();
    const split = await client.callTool({
      name: 'split_plan',
      arguments: { grid: { width: 6, depth: 5 }, bed: { width: 18, unit: 'cm' } },
    });
    expect(JSON.stringify(split.content)).toContain('It splits into 4 pieces');
    const plan = await client.callTool({
      name: 'plan_layout',
      arguments: {
        grid: { width: 3, depth: 2 },
        bins: [{ label: 'M3', width: 1, depth: 1, height: 3 }],
      },
    });
    const link = (plan.content as { type: string; uri?: string }[]).find(
      (part) => part.type === 'resource_link'
    );
    expect(link?.uri).toMatch(/^https:\/\/gridfinitylayouttool\.com\/#plan=v4\./);
    await client.close();
  });

  it('answers bad input with an error that names the field', async () => {
    const client = await connect();
    const result = await client
      .callTool({
        name: 'print_estimate',
        arguments: { bins: [{ width: 1, depth: 1, height: 1 }] },
      })
      .catch((error: unknown) => ({
        isError: true,
        content: [{ type: 'text', text: String(error) }],
      }));
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toMatch(/height/);
    await client.close();
  });

  it('serves the Agent Skill over HTTP, with files that pass the digest check', async () => {
    const client = await connect();
    const skills = new SkillsClient(client);
    const { skills: entries } = await skills.list();
    expect(entries.map((entry) => entry.frontmatter.name)).toEqual(['gridfinity-layout-tool']);
    expect((await skills.read(entries[0])).verified).toBe(true);
    await client.close();
  });

  it('answers server/discover with the 2026-07-28 revision', async () => {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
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
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      result: { supportedVersions: string[]; ttlMs: number; cacheScope: string };
    };
    expect(body.result.supportedVersions).toEqual(['2026-07-28']);
    expect(body.result).toMatchObject({ ttlMs: 3_600_000, cacheScope: 'public' });
  });

  const modern = (
    method: string,
    params: Record<string, unknown> = {},
    headers: Record<string, string> = {}
  ): Promise<Response> =>
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Mcp-Protocol-Version': '2026-07-28',
        'Mcp-Method': method,
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
      signal: AbortSignal.timeout(5_000),
    });

  it('tells a client that its lists do not change', async () => {
    const response = await modern('server/discover');
    const body = (await response.json()) as { result: { capabilities: unknown } };
    expect(body.result.capabilities).toMatchObject({
      tools: { listChanged: false },
      resources: { listChanged: false },
      prompts: { listChanged: false },
    });

    const legacy = await connectLegacy();
    expect(legacy.getServerCapabilities()).toMatchObject({
      tools: { listChanged: false },
      resources: { listChanged: false },
      prompts: { listChanged: false },
    });
    await legacy.close();
  });

  it('ends a subscriptions/listen request at once, with nothing to wait for', async () => {
    const response = await modern('subscriptions/listen', {
      notifications: {
        toolsListChanged: true,
        promptsListChanged: true,
        resourcesListChanged: true,
      },
    });
    expect(response.status).toBe(200);
    const frames = (await response.text())
      .split('\n')
      .filter((line) => line.startsWith('data: '))
      .map((line) => JSON.parse(line.slice('data: '.length)) as Record<string, unknown>);
    expect(frames).toHaveLength(2);
    expect(frames[0]).toMatchObject({
      method: 'notifications/subscriptions/acknowledged',
      params: { notifications: {} },
    });
    expect(frames[1]).toMatchObject({ id: 1, result: { resultType: 'complete' } });
  });

  it('answers a 2026-07-28 tool call with one JSON body', async () => {
    const response = await modern(
      'tools/call',
      { name: 'drawer_fit', arguments: { widthMm: 300, depthMm: 200 } },
      { 'Mcp-Name': 'drawer_fit' }
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as { id: number; result: { content: unknown } };
    expect(body.id).toBe(1);
    expect(JSON.stringify(body.result.content)).toContain('?drawer=300x200');
  });

  it('logs no responseMode warning when the handler loads', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      vi.resetModules();
      await import('./_lib/mcp/door.js');
      const messages = warn.mock.calls.map((args) => args.map(String).join(' '));
      expect(messages.filter((message) => message.includes('responseMode'))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });

  it('counts a design_bins call once for each design against the daily cap', async () => {
    const client = await connect();
    const before = mocks.count;
    await client.callTool({
      name: 'design_bins',
      arguments: { designs: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] },
    });
    expect(mocks.count - before).toBe(3);
  });

  // Hosted clients move to a new revision on their own schedule.
  it('serves a 2025-era client that opens with initialize', async () => {
    const client = await connectLegacy();
    expect(client.getServerVersion()?.name).toBe('gridfinity-layout-tool');
    expect(client.getInstructions()).toContain('plan_layout');
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(12);
    const fit = await client.callTool({
      name: 'drawer_fit',
      arguments: { widthMm: 300, depthMm: 200 },
    });
    expect(JSON.stringify(fit.content)).toContain('?drawer=300x200');
    await client.close();
  });

  describe('the daily event ceilings', () => {
    const TOOL_EVENTS = 'mcp:events:tools';
    const OTHER_EVENTS = 'mcp:events:other';

    const callFit = async () => {
      const client = await connect();
      await client.callTool({
        name: 'drawer_fit',
        arguments: { widthMm: 300, depthMm: 200 },
      });
      await client.close();
    };

    beforeEach(() => {
      vi.stubEnv('VERCEL_ENV', 'production');
      vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
    });

    it('records a tool call after other requests pass their ceiling', async () => {
      const sent = holdPostHogBatches();
      mocks.count = 2_500;
      mocks.counts[OTHER_EVENTS] = 3_001;
      await callFit();
      await vi.waitFor(() => expect(sent.map((e) => e.event)).toContain('$mcp_tool_call'));
      expect(sent.filter((e) => e.event === '$mcp_tool_call')).toHaveLength(1);
    });

    it('sends no tool-call event past the tool-call ceiling', async () => {
      const sent = holdPostHogBatches();
      mocks.counts[TOOL_EVENTS] = 2_000;
      await callFit();
      mocks.counts[TOOL_EVENTS] = 0;
      await callFit();
      await vi.waitFor(() => expect(sent.map((e) => e.event)).toContain('$mcp_tool_call'));
      expect(sent.filter((e) => e.event === '$mcp_tool_call')).toHaveLength(1);
    });

    it('sends no list event past the other-event ceiling', async () => {
      const sent = holdPostHogBatches();
      mocks.counts[OTHER_EVENTS] = 3_001;
      const client = await connect();
      await client.listTools();
      await client.callTool({
        name: 'drawer_fit',
        arguments: { widthMm: 300, depthMm: 200 },
      });
      await client.close();
      await vi.waitFor(() => expect(sent.map((e) => e.event)).toContain('$mcp_tool_call'));
      expect(sent.map((e) => e.event)).not.toContain('$mcp_tools_list');
    });

    it('counts no event for a notification', async () => {
      mocks.counts[TOOL_EVENTS] = 7;
      mocks.counts[OTHER_EVENTS] = 11;
      await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      });
      expect(mocks.count).toBe(1);
      expect(mocks.counts).toEqual({ [TOOL_EVENTS]: 7, [OTHER_EVENTS]: 11 });
    });
  });

  it.each([
    // 2026-07-28 has no protocol session, so its list and its call are two.
    { era: '2026-07-28', open: connect, clientName: 'test-client', sessions: 2 },
    { era: '2025-11-25', open: connectLegacy, clientName: 'legacy-client', sessions: 1 },
  ] satisfies {
    era: string;
    open: (headers: Record<string, string>) => Promise<ToolClient>;
    clientName: string;
    sessions: number;
  }[])(
    'sends PostHog each tool call on $era without payloads, and leaves tools and results as they are',
    async ({ open, clientName, sessions }) => {
      vi.stubEnv('VERCEL_ENV', 'production');
      vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'b0a1d2e3f4');
      vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', '');
      const sent = holdPostHogBatches();
      const listAndCall = async () => {
        // With this User-Agent, the SDK takes the call's chat ID as its session.
        const client = await open({ 'User-Agent': 'claude-code/2.1.0' });
        const { tools } = await client.listTools();
        const fit = await client.callTool({
          name: 'drawer_fit',
          arguments: { widthMm: 300, depthMm: 200 },
          _meta: {
            'com.anthropic/session': 'chat-7f3a',
            'x-codex-turn-metadata': { model: 'gpt-5.5-codex' },
          },
        });
        await client.close();
        return { tools, fit };
      };
      const untracked = await listAndCall();
      vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
      const tracked = await listAndCall();

      expect(tracked.fit).toEqual(untracked.fit);
      expect(tracked.tools).toEqual([
        ...untracked.tools,
        expect.objectContaining({ name: 'send_feedback' }),
      ]);
      await vi.waitFor(() => expect(sent.map((e) => e.event)).toContain('$mcp_tool_call'));
      const call = sent.find((e) => e.event === '$mcp_tool_call');
      expect(call?.properties).toMatchObject({
        $mcp_tool_name: 'drawer_fit',
        $mcp_is_error: false,
        $mcp_client_name: clientName,
        $mcp_server_name: 'gridfinity-layout-tool',
        $mcp_server_build: 'b0a1d2e3f4',
        $mcp_llm_model: 'gpt-5.5-codex',
        $mcp_llm_model_source: 'client_metadata',
        mcp_access: 'public',
      });
      expect(call?.options).toEqual({ process_person_profile: false });
      expect(call?.properties).not.toHaveProperty('$mcp_parameters');
      expect(call?.properties).not.toHaveProperty('$mcp_response');
      expect(new Set(sent.map((e) => e.session_id)).size).toBe(sessions);
    }
  );

  it('sends PostHog no caller text, error text or User-Agent comment', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
    const sent = holdPostHogBatches();
    const client = await connect({
      'User-Agent': 'claude-code/2.1.0 (external, cli)',
      'X-Anthropic-Client': 'claude-code/2.1.0 (cli)',
    });
    const fails = () => undefined;
    await client.callTool({ name: 'alice@example.com plan', arguments: {} }).catch(fails);
    await client
      .callTool({
        name: 'print_estimate',
        arguments: { bins: [{ width: 1, depth: 1, height: 1 }] },
      })
      .catch(fails);
    await client.readResource({ uri: 'ui://gridfinity-layout-tool/plan-map' });
    await client.readResource({ uri: 'file:///home/alice/notes.txt' }).catch(fails);
    await client.close();

    const named = (event: string) => sent.filter((e) => e.event === event);
    await vi.waitFor(() => expect(named('$mcp_resource_read')).toHaveLength(2));
    expect(named('$mcp_unknown_tool')[0]?.properties).toMatchObject({
      $mcp_tool_name: 'unknown',
      $mcp_resource_name: 'unknown',
    });
    expect(named('$mcp_tool_call')[0]?.properties).toMatchObject({
      $mcp_tool_name: 'print_estimate',
      $mcp_is_error: true,
      $mcp_error_message: 'Tool print_estimate returned an error',
    });
    expect(named('$mcp_resource_read').map((e) => e.properties.$mcp_resource_name)).toEqual(
      expect.arrayContaining(['ui://gridfinity-layout-tool/plan-map', 'unknown'])
    );
    expect(named('$exception')).toEqual([]);
    for (const { properties } of sent) {
      expect(properties).toMatchObject({
        $mcp_client_user_agent: 'claude-code/2.1.0',
        $mcp_vendor_client: 'claude-code/2.1.0',
      });
    }
    expect(JSON.stringify(sent)).not.toMatch(/alice|external/);
  });

  it.each([
    { era: '2026-07-28', open: connect },
    { era: '2025-11-25', open: connectLegacy },
  ] satisfies { era: string; open: () => Promise<ToolClient> }[])(
    'records a missing capability that an agent reports on $era, without the contact details in it',
    async ({ open }) => {
      vi.stubEnv('VERCEL_ENV', 'production');
      vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
      const sent = holdPostHogBatches();
      const client = await open();
      const result = await client.callTool({
        name: 'send_feedback',
        arguments: {
          feedback_type: 'missing_capability',
          summary: 'No tool makes a lid for alice@example.com to print.',
          details: 'Call 415-555-0132 or see 203.0.113.9 for the lid size.',
          invented: 'not in the schema',
        },
      });
      await client.close();
      expect(result).not.toMatchObject({ isError: true });
      await vi.waitFor(() => expect(sent.map((e) => e.event)).toContain('$mcp_feedback'));
      expect(sent.map((e) => e.event)).not.toContain('$mcp_tool_call');
      expect(sent.find((e) => e.event === '$mcp_feedback')?.properties).toMatchObject({
        $mcp_feedback_type: 'missing_capability',
        $mcp_feedback_summary: 'No tool makes a lid for [redacted] to print.',
        $mcp_feedback_details: 'Call [redacted] or see [redacted] for the lid size.',
        mcp_access: 'public',
      });
      expect(JSON.stringify(sent)).not.toMatch(/alice|555-0132|203\.0\.113|not in the schema/);
    }
  );

  describe('the reason of a failed call', () => {
    const callAndRecord = async (name: string, args: Record<string, unknown>) => {
      vi.stubEnv('VERCEL_ENV', 'production');
      vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
      const sent = holdPostHogBatches();
      const client = await connect();
      const result = await client.callTool({ name, arguments: args });
      await client.close();
      await vi.waitFor(() => expect(sent.map((e) => e.event)).toContain('$mcp_tool_call'));
      const text = (result.content as { type: string; text?: string }[])
        .map((part) => part.text ?? '')
        .join('');
      return { sent, result, text, call: sent.find((e) => e.event === '$mcp_tool_call') };
    };

    it('records crash as the reason of a tool that throws', async () => {
      mocks.binSizeThrows = true;
      const { sent, result, text, call } = await callAndRecord('bin_size_for', {
        labels: ['brass grommets'],
      });
      expect(result.isError).toBe(true);
      expect(call?.properties).toMatchObject({
        $mcp_tool_name: 'bin_size_for',
        $mcp_is_error: true,
        $mcp_error_type: 'crash',
      });
      expect(text).not.toBe('');
      expect(JSON.stringify(sent)).not.toContain(text);
      expect(JSON.stringify(sent)).not.toMatch(/redis\.internal|brass grommets/);
    });

    it('records no reason for a call that works', async () => {
      const { sent, result, text, call } = await callAndRecord('drawer_fit', {
        widthMm: 300,
        depthMm: 200,
      });
      expect(result.isError).toBeFalsy();
      expect(call?.properties).toMatchObject({
        $mcp_tool_name: 'drawer_fit',
        $mcp_is_error: false,
      });
      expect(call?.properties).not.toHaveProperty('$mcp_error_type');
      expect(JSON.stringify(sent)).not.toContain(text);
    });
  });

  it('refuses a batch, so one request is at most one tool call', async () => {
    const toolCall = (id: number) => ({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name: 'drawer_fit', arguments: { widthMm: 300, depthMm: 200 } },
    });
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify([toolCall(1), toolCall(2)]),
    });
    expect(response.status).toBe(400);
    expect(mocks.count).toBe(0);
  });

  it('refuses in production when the daily count fails', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    mocks.redisFails = true;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    expect(response.status).toBe(429);
  });

  it('refuses when off, on GET, over the rate limit and over the daily cap', async () => {
    const post = (): Promise<Response> =>
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      });
    vi.stubEnv('MCP_SERVER_ENABLED', '');
    expect((await post()).status).toBe(503);
    vi.stubEnv('MCP_SERVER_ENABLED', 'true');
    expect((await fetch(url)).status).toBe(405);
    mocks.allowed = false;
    expect((await post()).status).toBe(429);
    mocks.allowed = true;
    mocks.count = 1_000_000;
    const capped = await post();
    expect(capped.status).toBe(429);
    expect(await capped.json()).toMatchObject({ jsonrpc: '2.0', error: { code: -32000 } });
  });
});
