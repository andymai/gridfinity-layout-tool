import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const logged = vi.hoisted(() => [] as [string, unknown][]);
vi.mock('../logger.js', () => ({
  logger: {
    error: (message: string, context: unknown) => logged.push([message, context]),
    warn: () => undefined,
    info: () => undefined,
  },
}));

import { createMcpServer } from './server.js';
import { TOOL_FAILED, WRITE_FAILED } from './toolGuard.js';

async function connect(
  run: () => Promise<{ content: { type: 'text'; text: string }[] }>,
  readOnlyHint = false
) {
  const server = createMcpServer('https://example.test', 'test', undefined, true);
  server.registerTool(
    'probe',
    {
      title: 'Probe',
      description: 'A tool for this test.',
      inputSchema: z.object({}).strict(),
      annotations: { readOnlyHint },
    },
    run
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

beforeEach(() => {
  logged.length = 0;
});

describe('guardTools', () => {
  it('answers a throw with a fixed text, and logs the tool and the cause', async () => {
    const client = await connect(() =>
      Promise.reject(new Error('connect ECONNREFUSED redis-host.internal:6379'))
    );
    const result = await client.callTool({ name: 'probe', arguments: {} });
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: WRITE_FAILED }]);
    expect(logged).toEqual([
      [
        'MCP tool failed',
        { tool: 'probe', error: 'connect ECONNREFUSED redis-host.internal:6379' },
      ],
    ]);
  });

  it('says nothing of a change for a tool that only reads', async () => {
    const client = await connect(() => Promise.reject(new Error('down')), true);
    const result = await client.callTool({ name: 'probe', arguments: {} });
    expect(result.content).toEqual([{ type: 'text', text: TOOL_FAILED }]);
  });

  it('leaves the result of a tool that does not throw', async () => {
    const client = await connect(() =>
      Promise.resolve({ content: [{ type: 'text' as const, text: 'done' }] })
    );
    const result = await client.callTool({ name: 'probe', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([{ type: 'text', text: 'done' }]);
    expect(logged).toEqual([]);
  });
});
