import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { READER_TOOL_NAMES } from '../agent/index.js';
import { createMcpServer, MCP_TOOL_NAMES } from './server.js';

async function connect(): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test');
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

async function listTools() {
  const client = await connect();
  const { tools } = await client.listTools();
  await client.close();
  return tools;
}

interface SchemaNode {
  readonly type?: string;
  readonly description?: string;
  readonly properties?: Record<string, SchemaNode>;
  readonly items?: SchemaNode;
}

/** Number fields that neither they nor their parent property describe. */
function bareNumbers(node: SchemaNode, path: string, parentDescribed: boolean): string[] {
  const fields = Object.entries(node.properties ?? {}).flatMap(([key, child]) => {
    const described = Boolean(child.description);
    const bare =
      (child.type === 'number' || child.type === 'integer') && !described && !parentDescribed;
    return [
      ...(bare ? [`${path}.${key}`] : []),
      ...bareNumbers(child, `${path}.${key}`, described),
    ];
  });
  const items = node.items ? bareNumbers(node.items, `${path}[]`, parentDescribed) : [];
  return [...fields, ...items];
}

describe('createMcpServer', () => {
  it('lists exactly the named tools, each with a title', async () => {
    const tools = await listTools();
    expect(new Set(tools.map((tool) => tool.name))).toEqual(MCP_TOOL_NAMES);
    for (const tool of tools) expect(tool.title, tool.name).toBeTruthy();
  });

  // An MCP client sees only the schema: a bare number invites millimetres
  // where the tool wants grid units.
  it('gives every number field its unit, on itself or its parent', async () => {
    const bare = (await listTools()).flatMap((tool) =>
      bareNumbers(tool.inputSchema as SchemaNode, tool.name, false)
    );
    expect(bare).toEqual([]);
  });

  // Descriptions are shared with Ask AI, whose browser tools and panel an
  // outside agent does not have.
  it('names no Ask AI tool or panel in what an outside agent reads', async () => {
    for (const tool of await listTools()) {
      const text = JSON.stringify([tool.description, tool.inputSchema]);
      expect(text, tool.name).not.toMatch(/panel/i);
      for (const name of READER_TOOL_NAMES) expect(text, tool.name).not.toContain(name);
    }
  });

  it('ends the drawer_fit text with the drawer link', async () => {
    const client = await connect();
    const result = await client.callTool({
      name: 'drawer_fit',
      arguments: { widthMm: 400, depthMm: 300, heightMm: 80 },
    });
    await client.close();
    const [part] = result.content as { type: string; text?: string }[];
    expect(part.text).toMatch(
      /\nPlan this drawer in the app: https:\/\/example\.test\/\?drawer=400x300x80$/
    );
  });

  // A drawer link opens whole units only, so a drawer under one unit gets the
  // plan that opens its half-unit grid.
  it('sends a drawer under one grid unit to plan_layout with halfGrid', async () => {
    const client = await connect();
    const result = await client.callTool({
      name: 'drawer_fit',
      arguments: { widthMm: 30, depthMm: 30 },
    });
    await client.close();
    const [part] = result.content as { type: string; text?: string }[];
    expect(result.isError).toBeFalsy();
    expect(part.text).not.toContain('?drawer=');
    expect(part.text).toMatch(
      /\nTo plan this drawer in the app, call plan_layout with it and halfGrid: true\.$/
    );
  });
});
