import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { McpServer } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { OAUTH_SCOPES } from '../oauth/store.js';
import { needsAccess, registerForScope } from './scopeGate.js';
import { createMcpServer } from './server.js';

function add(server: McpServer, name: string, ran: string[]): void {
  server.registerTool(name, { description: `The tool ${name}.` }, () => {
    ran.push(name);
    return { content: [{ type: 'text', text: `${name} ran` }] };
  });
}

async function connect(server: McpServer): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

const textOf = (result: { content?: unknown }): string =>
  (result.content as { text: string }[]).map((part) => part.text).join('\n');

describe('registerForScope', () => {
  it('runs the tools of a scope that the grant has', async () => {
    const ran: string[] = [];
    const server = createMcpServer('https://example.test', 'test', undefined, true);
    registerForScope(server, ['library:read', 'library:edit'], 'library:edit', () =>
      add(server, 'gated', ran)
    );
    const result = await (await connect(server)).callTool({ name: 'gated', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toBe('gated ran');
    expect(ran).toEqual(['gated']);
  });

  it('lists the tools of a scope that the grant does not have, and runs none of them', async () => {
    const ran: string[] = [];
    const server = createMcpServer('https://example.test', 'test', undefined, true);
    registerForScope(server, ['library:read'], 'library:edit', () => {
      add(server, 'gated', ran);
      add(server, 'gated_too', ran);
    });
    const client = await connect(server);
    const listed = (await client.listTools()).tools.filter((tool) => tool.name.startsWith('gated'));
    expect(listed.map((tool) => [tool.name, tool.description])).toEqual([
      ['gated', 'The tool gated.'],
      ['gated_too', 'The tool gated_too.'],
    ]);
    for (const name of ['gated', 'gated_too']) {
      const result = await client.callTool({ name, arguments: {} });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(needsAccess('library:edit'));
    }
    expect(ran).toEqual([]);
  });

  it('gates only the tools that its callback registers', async () => {
    const ran: string[] = [];
    const server = createMcpServer('https://example.test', 'test', undefined, true);
    add(server, 'before', ran);
    registerForScope(server, [], 'library:write', () => add(server, 'gated', ran));
    add(server, 'after', ran);
    const client = await connect(server);
    for (const name of ['before', 'gated', 'after']) await client.callTool({ name, arguments: {} });
    expect(ran).toEqual(['before', 'after']);
  });

  it('stops the gate when the callback throws', async () => {
    const ran: string[] = [];
    const server = createMcpServer('https://example.test', 'test', undefined, true);
    expect(() =>
      registerForScope(server, [], 'library:write', () => {
        throw new Error('The registration failed');
      })
    ).toThrow('The registration failed');
    add(server, 'after', ran);
    await (await connect(server)).callTool({ name: 'after', arguments: {} });
    expect(ran).toEqual(['after']);
  });
});

describe('needsAccess', () => {
  it('names what each scope gives, and who can give it', () => {
    const texts = OAUTH_SCOPES.map(needsAccess);
    expect(new Set(texts).size).toBe(OAUTH_SCOPES.length);
    for (const text of texts) {
      expect(text).toContain('Nothing changed.');
      expect(text).toContain('Only the maker can give the access');
    }
  });
});
