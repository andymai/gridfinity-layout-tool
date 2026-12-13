import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { McpServer } from '@modelcontextprotocol/server';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  DESIGN_READER_TOOL_NAMES,
  POCKET_HEADS,
  POCKET_OPTIONS,
  READER_TOOL_NAMES,
} from '../agent/index.js';
import { TOOL_NAMES as ASK_AI_TOOL_NAMES } from '../docsAsk/tools.js';
import { toolText, untypedProperties } from '../../../src/test/toolText';
import type { AccountSource } from './accountSource.js';
import type { AccountStore } from './accountStore.js';
import { ACCOUNT_READ_TOOL_NAMES, registerAccountTools } from './accountTools.js';
import {
  ACCOUNT_WRITE_TOOL_NAMES,
  CUTOUT_SAVE_TOOL_NAMES,
  registerAccountWriteTools,
} from './accountWriteTools.js';
import { ACCOUNT_EDIT_TOOL_NAMES, registerEditTools } from './editTools.js';
import { PHOTO_SCAN_TOOL_NAMES } from './photoScans.js';
import type { ProposalStore } from './proposalStore.js';
import { ACCOUNT_PROPOSAL_TOOL_NAMES, registerProposalTools } from './proposalTools.js';
import { createMcpServer, MCP_TOOL_NAMES } from './server.js';

interface ListedTool {
  readonly name: string;
  readonly text: string;
  readonly inputSchema: unknown;
}

const EVERY_TOOL_NAME: readonly string[] = [
  ...new Set([
    ...MCP_TOOL_NAMES,
    ...ACCOUNT_READ_TOOL_NAMES,
    ...ACCOUNT_WRITE_TOOL_NAMES,
    ...CUTOUT_SAVE_TOOL_NAMES,
    ...ACCOUNT_PROPOSAL_TOOL_NAMES,
    ...ACCOUNT_EDIT_TOOL_NAMES,
    ...PHOTO_SCAN_TOOL_NAMES,
    ...READER_TOOL_NAMES,
    ...DESIGN_READER_TOOL_NAMES,
    ...ASK_AI_TOOL_NAMES,
  ]),
];

// Registering a tool reads no store, and no test here calls a tool.
const source = {} as AccountSource;
const store = {} as AccountStore;
const proposals = {} as ProposalStore;

async function listed(server: McpServer): Promise<ListedTool[]> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  const { tools } = await client.listTools();
  await client.close();
  return tools.map((tool) => ({
    name: tool.name,
    inputSchema: tool.inputSchema,
    text: toolText({ description: tool.description, input_schema: tool.inputSchema }),
  }));
}

function anonymousServer(): McpServer {
  return createMcpServer('https://example.test', 'test');
}

function accountServer(): McpServer {
  const server = createMcpServer('https://example.test', 'test', undefined, true);
  const account = {
    userId: 'u1',
    scopes: ['library:read', 'library:write', 'library:edit'],
    client: 'Desk Helper',
  };
  registerAccountTools(server, account, source);
  registerAccountWriteTools(server, account, store, 'https://example.test');
  registerProposalTools(server, account, source, proposals);
  registerEditTools(server, account, store, source);
  return server;
}

const names = (text: string, word: string): boolean =>
  new RegExp(`(?<![A-Za-z0-9_])${word}(?![A-Za-z0-9_])`).test(text);

const unnamed = (text: string, words: readonly string[]): string[] =>
  words.filter((word) => !names(text, word));

function strangers(tools: readonly ListedTool[]): Record<string, string[]> {
  const listed = new Set(tools.map((tool) => tool.name));
  const found: Record<string, string[]> = {};
  for (const tool of tools) {
    const missing = EVERY_TOOL_NAME.filter((name) => !listed.has(name) && names(tool.text, name));
    if (missing.length > 0) found[tool.name] = missing;
  }
  return found;
}

// Each of these leaves its value open on purpose; its refine and the run check it.
const OPEN_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  baseplate_setup: ['set.value'],
  design_bin: ['set.value', 'pockets.value'],
  design_bins: ['designs.set.value', 'designs.pockets.value'],
  save_design: ['set.value', 'pockets.value'],
  propose_design_changes: ['set.value', 'pockets.value'],
};

describe('the text of the anonymous MCP tools', () => {
  let tools: ListedTool[];
  beforeAll(async () => {
    tools = await listed(anonymousServer());
  });

  const tool = (name: string): ListedTool => {
    const found = tools.find((one) => one.name === name);
    if (found === undefined) throw new Error(`no ${name}`);
    return found;
  };

  it('names no tool that the server does not list', () => {
    expect(strangers(tools)).toEqual({});
  });

  it.each(['design_bin', 'design_bins'])('names each pocket option and head in %s', (name) => {
    expect(unnamed(tool(name).text, POCKET_OPTIONS)).toEqual([]);
    expect(unnamed(tool(name).text, POCKET_HEADS)).toEqual([]);
  });

  it('names lengthMm and the turn of fit.<n> in design_bin', () => {
    const text = tool('design_bin').text;
    expect(unnamed(text, ['lengthMm'])).toEqual([]);
    expect(text).toMatch(/"fit\.<n>"[^"]*\bturn\b/);
  });

  it('leaves open only the allowed properties', () => {
    for (const one of tools) {
      expect([one.name, untypedProperties(one.inputSchema)]).toEqual([
        one.name,
        OPEN_PROPERTIES[one.name] ?? [],
      ]);
    }
  });
});

describe('the text of the account MCP tools', () => {
  let tools: ListedTool[];
  beforeAll(async () => {
    tools = await listed(accountServer());
  });

  it('lists the edit tools', () => {
    expect(tools.map((one) => one.name)).toEqual(
      expect.arrayContaining([...ACCOUNT_EDIT_TOOL_NAMES])
    );
  });

  it('names no tool that the server does not list', () => {
    expect(strangers(tools)).toEqual({});
  });

  it('sends the settings of a design to the design read', () => {
    const propose = tools.find((one) => one.name === 'propose_design_changes');
    const schema = propose?.inputSchema as {
      properties: { set: { items: { properties: Record<string, { description: string }> } } };
    };
    for (const field of Object.values(schema.properties.set.items.properties)) {
      expect(field.description).toContain('read_my_design');
    }
    const designTools = tools.filter((one) => /design/.test(one.name));
    expect(designTools.map((one) => one.name)).toEqual(
      expect.arrayContaining(['save_design', 'propose_design_changes'])
    );
    for (const one of designTools)
      expect([one.name, names(one.text, 'read_my_baseplate')]).toEqual([one.name, false]);
  });

  it('names each pocket option and head in save_design', () => {
    const save = tools.find((one) => one.name === 'save_design');
    expect(save).toBeDefined();
    expect(unnamed(save?.text ?? '', POCKET_OPTIONS)).toEqual([]);
    expect(unnamed(save?.text ?? '', POCKET_HEADS)).toEqual([]);
  });

  it('leaves open only the allowed properties', () => {
    for (const one of tools) {
      expect([one.name, untypedProperties(one.inputSchema)]).toEqual([
        one.name,
        OPEN_PROPERTIES[one.name] ?? [],
      ]);
    }
  });
});
