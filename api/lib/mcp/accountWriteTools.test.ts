import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import type { AccountStore, SaveResult } from './accountStore.js';
import { ACCOUNT_WRITE_TOOL_NAMES, registerAccountWriteTools } from './accountWriteTools.js';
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
} {
  const saves: [string, { name?: string; bins?: unknown[] }][] = [];
  return {
    saves,
    store: {
      addLayout: (userId, layout) => {
        saves.push([userId, layout as { name?: string; bins?: unknown[] }]);
        return Promise.resolve(result);
      },
    },
  };
}

async function connect(scopes: string[], store: AccountStore): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test', undefined, true);
  registerAccountWriteTools(server, { userId: 'u1', scopes }, store, 'https://example.test');
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

describe('save_layout', () => {
  it('is there only for a grant with library:write, and says that it writes', async () => {
    const tools = async (scopes: string[]) =>
      (await (await connect(scopes, fakeStore().store)).listTools()).tools.filter((tool) =>
        (ACCOUNT_WRITE_TOOL_NAMES as readonly string[]).includes(tool.name)
      );
    expect(await tools(['library:read'])).toEqual([]);
    expect(await tools([])).toEqual([]);
    const [save] = await tools(['library:write']);
    expect(save.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    });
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
