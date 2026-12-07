import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import type { AccountStore, SaveResult } from './accountStore.js';
import { ACCOUNT_WRITE_TOOL_NAMES, registerAccountWriteTools } from './accountWriteTools.js';
import { needsAccess } from './scopeGate.js';
import { createMcpServer } from './server.js';

const PLAN = {
  title: 'Bench drawer',
  grid: { width: 4, depth: 3 },
  bins: [{ label: 'M3', width: 1, depth: 1, height: 3 }],
};
const ID = '11111111-2222-3333-4444-555555555555';

function fakeStore(result: SaveResult = { ok: true, value: { id: ID, modifiedAt: 5 } }): {
  store: AccountStore;
  saves: [string, { name?: string; bins?: unknown[] }][];
  designs: [string, { name: string; params: unknown }][];
} {
  const saves: [string, { name?: string; bins?: unknown[] }][] = [];
  const designs: [string, { name: string; params: unknown }][] = [];
  return {
    saves,
    designs,
    store: {
      addDesign: (userId, design) => {
        designs.push([userId, design]);
        return Promise.resolve(result);
      },
      addLayout: (userId, layout) => {
        saves.push([userId, layout as { name?: string; bins?: unknown[] }]);
        return Promise.resolve(result);
      },
      replaceLayout: () => Promise.reject(new Error('a save replaces nothing')),
      replaceDesign: () => Promise.reject(new Error('a save replaces nothing')),
      deleteLayout: () => Promise.reject(new Error('a save deletes nothing')),
      keptVersions: () => Promise.reject(new Error('a save reads no version')),
      restoreVersion: () => Promise.reject(new Error('a save restores nothing')),
    },
  };
}

async function connect(scopes: string[], store: AccountStore): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test', undefined, true);
  registerAccountWriteTools(
    server,
    { userId: 'u1', scopes, client: 'Desk Helper' },
    store,
    'https://example.test'
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

describe('save_layout', () => {
  it('is listed for each grant, and says that it writes', async () => {
    const tools = async (scopes: string[]) =>
      (await (await connect(scopes, fakeStore().store)).listTools()).tools.filter((tool) =>
        (ACCOUNT_WRITE_TOOL_NAMES as readonly string[]).includes(tool.name)
      );
    for (const scopes of [['library:write'], ['library:read'], []]) {
      const writes = await tools(scopes);
      expect(writes.map((tool) => tool.name)).toEqual([...ACCOUNT_WRITE_TOOL_NAMES]);
      for (const tool of writes) {
        expect(tool.annotations).toMatchObject({
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        });
      }
    }
  });

  it('saves nothing for a grant without library:write', async () => {
    const made = fakeStore();
    const client = await connect(['library:read', 'library:edit'], made.store);
    const result = await client.callTool({ name: 'save_layout', arguments: PLAN });
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: needsAccess('library:write') }]);
    expect(made.saves).toEqual([]);
  });

  it('saves the planned layout to the account that the token names', async () => {
    const { store, saves } = fakeStore();
    const client = await connect(['library:write'], store);
    const result = await client.callTool({ name: 'save_layout', arguments: PLAN });
    expect(saves).toHaveLength(1);
    expect(saves[0][0]).toBe('u1');
    expect(saves[0][1]).toMatchObject({ name: 'Bench drawer' });
    expect(saves[0][1].bins).toHaveLength(1);
    expect(result.structuredContent).toMatchObject({
      layoutId: ID,
      plan: { title: 'Bench drawer', bins: [{ label: 'M3' }] },
    });
    expect(JSON.stringify(result.content)).toContain('as a new layout in the account');
  });

  it('saves nothing for a plan that the planner refuses or an input with an account id', async () => {
    const { store, saves } = fakeStore();
    const client = await connect(['library:write'], store);
    const refused = await client.callTool({
      name: 'save_layout',
      arguments: { ...PLAN, grid: { width: 500, depth: 3 } },
    });
    const forged = await client.callTool({
      name: 'save_layout',
      arguments: { ...PLAN, userId: 'u2' },
    });
    expect([refused.isError, forged.isError]).toEqual([true, true]);
    expect(saves).toEqual([]);
  });

  it('answers with an error and no layout id when the store refuses', async () => {
    const { store } = fakeStore({
      ok: false,
      error: { reason: 'quota', message: 'The account is full.' },
    });
    const client = await connect(['library:write'], store);
    const result = await client.callTool({ name: 'save_layout', arguments: PLAN });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(JSON.stringify(result.content)).toContain('not saved. The account is full.');
  });
});

describe('save_design', () => {
  const DESIGN = { name: 'Screw bin', set: [{ path: 'width', value: 3 }] };

  it('saves the whole design to the account that the token names', async () => {
    const { store, designs } = fakeStore();
    const client = await connect(['library:write'], store);
    const result = await client.callTool({ name: 'save_design', arguments: DESIGN });
    expect(designs).toHaveLength(1);
    expect(designs[0][0]).toBe('u1');
    expect(designs[0][1]).toMatchObject({ name: 'Screw bin', params: { width: 3, depth: 2 } });
    expect(result.structuredContent).toMatchObject({
      designId: ID,
      design: { name: 'Screw bin', size: { width: 3 } },
    });
    expect(JSON.stringify(result.content)).toContain('as a new bin design in the account');
  });

  it('saves the pockets of a tool set, which the result leaves out', async () => {
    const { store, designs } = fakeStore();
    const client = await connect(['library:write'], store);
    const result = await client.callTool({
      name: 'save_design',
      arguments: {
        name: 'Hex keys',
        toolSet: { family: 'hexKey', units: 'metric', sizes: ['2', '3', '4'] },
      },
    });
    expect(result.isError).toBeFalsy();
    const params = designs[0][1].params as { cutouts?: unknown[] };
    expect(params.cutouts?.length).toBeGreaterThan(0);
    const shown = (result.structuredContent as { design: { settings: object } }).design.settings;
    expect(shown).not.toHaveProperty('cutouts');
  });

  it('saves nothing for a setting that the designer refuses or an input with an account id', async () => {
    const { store, designs } = fakeStore();
    const client = await connect(['library:write'], store);
    const refused = await client.callTool({
      name: 'save_design',
      arguments: { name: 'x', set: [{ path: 'width', value: 9000 }] },
    });
    const forged = await client.callTool({
      name: 'save_design',
      arguments: { ...DESIGN, userId: 'u2' },
    });
    expect([refused.isError, forged.isError]).toEqual([true, true]);
    expect(designs).toEqual([]);
  });

  it('answers with an error and no design id when the store refuses', async () => {
    const { store } = fakeStore({
      ok: false,
      error: { reason: 'rate', message: 'Too many saves.' },
    });
    const client = await connect(['library:write'], store);
    const result = await client.callTool({ name: 'save_design', arguments: DESIGN });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(JSON.stringify(result.content)).toContain('not saved. Too many saves.');
  });
});
