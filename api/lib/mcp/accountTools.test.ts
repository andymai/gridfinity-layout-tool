import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import type { StoredDesign, StoredFolder, StoredLayout } from '../agent/index.js';
import { LISTED_DESIGNS_MAX, LISTED_LAYOUTS_MAX } from './accountSource.js';
import type { AccountSource } from './accountSource.js';
import { ACCOUNT_READ_TOOL_NAMES, registerAccountTools } from './accountTools.js';
import { needsAccess } from './scopeGate.js';
import { createMcpServer } from './server.js';

const LAYOUT = {
  version: '1.0',
  name: 'Bench drawer',
  drawer: { width: 4, depth: 3, height: 6 },
  gridUnitMm: 42,
  heightUnitMm: 7,
  printBedSize: 256,
  layers: [{ id: 'layer-1', name: 'Layer 1', height: 3 }],
  categories: [{ id: 'cat-1', name: 'Coral', color: '#ff0000' }],
  bins: [
    {
      id: 'b1',
      layerId: 'layer-1',
      x: 0,
      y: 0,
      width: 2,
      depth: 1,
      height: 3,
      label: 'Screws',
      category: 'cat-1',
    },
  ],
};
const STORED: StoredLayout = {
  id: 'aaaaaaaaaaaa',
  modifiedAt: Date.UTC(2026, 10, 3),
  layout: LAYOUT,
};

const DESIGN: StoredDesign = {
  id: 'cccccccccccc',
  modifiedAt: Date.UTC(2026, 10, 4),
  design: { name: 'Screw bin', params: { width: 2, depth: 1, height: 3 } },
};

const FOLDERS: StoredFolder[] = [
  { id: 'folder_1_a', modifiedAt: 1, folder: { name: 'Garage', parentId: null, kind: 'place' } },
  { id: 'folder_2_b', modifiedAt: 1, folder: { name: 'Bench', parentId: 'folder_1_a' } },
];
const FILED: StoredLayout = { ...STORED, layout: { ...LAYOUT, folderId: 'folder_2_b' } };

interface Calls {
  folders: [string, readonly string[] | undefined][];
  list: [string, number][];
  read: [string, string][];
  designs: [string, number | string][];
}

function fakeSource(
  down = false,
  listed: StoredLayout[] = [STORED],
  foldersDown: boolean | 'throws' = down
): { source: AccountSource; calls: Calls } {
  const calls: Calls = { folders: [], list: [], read: [], designs: [] };
  return {
    calls,
    source: {
      folders: (userId, of) => {
        calls.folders.push([userId, of]);
        if (foldersDown === 'throws') return Promise.reject(new Error('The blob store failed'));
        return Promise.resolve(foldersDown ? null : { total: 2, stored: FOLDERS });
      },
      layouts: (userId, most) => {
        calls.list.push([userId, most]);
        return Promise.resolve(down ? null : { total: 4, stored: listed });
      },
      layout: (userId, id) => {
        calls.read.push([userId, id]);
        if (down) return Promise.resolve('unavailable');
        return Promise.resolve(id === STORED.id ? STORED : null);
      },
      designs: (userId, most) => {
        calls.designs.push([userId, most]);
        return Promise.resolve(down ? null : { total: 3, stored: [DESIGN] });
      },
      design: (userId, id) => {
        calls.designs.push([userId, id]);
        if (down) return Promise.resolve('unavailable');
        return Promise.resolve(id === DESIGN.id ? DESIGN : null);
      },
    },
  };
}

async function connect(scopes: string[], source: AccountSource): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test', undefined, true);
  registerAccountTools(server, { userId: 'u1', scopes, client: 'Desk Helper' }, source);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

describe('the account read tools', () => {
  it('are listed for each grant, and read only for a grant with library:read', async () => {
    const names = async (scopes: string[]): Promise<string[]> => {
      const { tools } = await (await connect(scopes, fakeSource().source)).listTools();
      return tools.map((tool) => tool.name).filter((name) => name.includes('_my_'));
    };
    for (const scopes of [['library:read'], ['library:write'], []]) {
      expect(await names(scopes)).toEqual([...ACCOUNT_READ_TOOL_NAMES]);
    }

    const made = fakeSource();
    const client = await connect(['library:write', 'library:edit'], made.source);
    const result = await client.callTool({ name: 'list_my_layouts', arguments: {} });
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: needsAccess('library:read') }]);
    expect(made.calls).toEqual({ folders: [], list: [], read: [], designs: [] });
  });

  it('list the layouts of the account that the token names', async () => {
    const { source, calls } = fakeSource();
    const client = await connect(['library:read'], source);
    const result = await client.callTool({ name: 'list_my_layouts', arguments: {} });
    expect(calls.list).toEqual([['u1', LISTED_LAYOUTS_MAX]]);
    expect(result.structuredContent).toMatchObject({
      total: 4,
      layouts: [{ id: STORED.id, name: 'Bench drawer', bins: 1, active: false }],
    });
    expect(JSON.stringify(result.content)).toContain('Bench drawer');
    expect(result.structuredContent).toMatchObject({ layouts: [{ folder: null }] });
    expect(calls.folders).toEqual([]);
  });

  it('list the folders of the account, each with its path', async () => {
    const { source, calls } = fakeSource();
    const client = await connect(['library:read'], source);
    const result = await client.callTool({ name: 'list_my_folders', arguments: {} });
    expect(calls.folders).toEqual([['u1', undefined]]);
    expect(result.structuredContent).toEqual({
      total: 2,
      folders: [
        { id: 'folder_1_a', name: 'Garage', parentId: null, path: ['Garage'], kind: 'place' },
        { id: 'folder_2_b', name: 'Bench', parentId: 'folder_1_a', path: ['Garage', 'Bench'] },
      ],
    });
    expect(JSON.stringify(result.content)).toContain('Garage / Bench');
  });

  it('name the folder of a listed layout, and read only the folders that the list needs', async () => {
    const { source, calls } = fakeSource(false, [FILED, STORED]);
    const client = await connect(['library:read'], source);
    const result = await client.callTool({ name: 'list_my_layouts', arguments: {} });
    expect(calls.folders).toEqual([['u1', ['folder_2_b']]]);
    expect(result.structuredContent).toMatchObject({
      layouts: [{ folder: { id: 'folder_2_b', path: ['Garage', 'Bench'] } }, { folder: null }],
    });
    expect(JSON.stringify(result.content)).toContain('in folder \\"Garage / Bench\\"');
  });

  it.each([true, 'throws'] as const)(
    'still list the layouts when the folder read fails (%s), with no word on folders',
    async (foldersDown) => {
      const { source } = fakeSource(false, [FILED], foldersDown);
      const client = await connect(['library:read'], source);
      const result = await client.callTool({ name: 'list_my_layouts', arguments: {} });
      expect(result.isError).toBeFalsy();
      const { layouts } = result.structuredContent as { layouts: Record<string, unknown>[] };
      expect(layouts).toHaveLength(1);
      expect(layouts[0]).not.toHaveProperty('folder');
      expect(JSON.stringify(result.content)).not.toContain('folder');
    }
  );

  it('say so when the folders are not available', async () => {
    const { source } = fakeSource(false, [FILED], true);
    const client = await connect(['library:read'], source);
    const down = await client.callTool({ name: 'list_my_folders', arguments: {} });
    expect(down.isError).toBe(true);
  });

  it('read one layout by its id, and give null for an id that is not there', async () => {
    const { source, calls } = fakeSource();
    const client = await connect(['library:read'], source);
    const found = await client.callTool({
      name: 'read_my_layout',
      arguments: { layoutId: STORED.id },
    });
    expect(found.structuredContent).toMatchObject({
      layout: { name: 'Bench drawer', bins: [{ label: 'Screws', category: 'Coral' }] },
    });
    const missing = await client.callTool({
      name: 'read_my_layout',
      arguments: { layoutId: 'bbbbbbbbbbbb' },
    });
    expect(missing.isError).toBeFalsy();
    expect(missing.structuredContent).toEqual({ layout: null });
    expect(calls.read).toEqual([
      ['u1', STORED.id],
      ['u1', 'bbbbbbbbbbbb'],
    ]);
  });

  it('read the baseplate of a layout of the account', async () => {
    const { source, calls } = fakeSource();
    const client = await connect(['library:read'], source);
    const found = await client.callTool({
      name: 'read_my_baseplate',
      arguments: { layoutId: STORED.id },
    });
    expect(found.structuredContent).toMatchObject({
      baseplate: { layout: 'Bench drawer', grid: { width: 4, depth: 3 } },
    });
    const missing = await client.callTool({
      name: 'read_my_baseplate',
      arguments: { layoutId: 'bbbbbbbbbbbb' },
    });
    expect(missing.structuredContent).toEqual({ baseplate: null });
    expect(calls.read).toEqual([
      ['u1', STORED.id],
      ['u1', 'bbbbbbbbbbbb'],
    ]);
  });

  it('list and read the designs of the account that the token names', async () => {
    const { source, calls } = fakeSource();
    const client = await connect(['library:read'], source);
    const list = await client.callTool({ name: 'list_my_designs', arguments: {} });
    expect(list.structuredContent).toMatchObject({
      total: 3,
      designs: [{ id: DESIGN.id, name: 'Screw bin', size: { width: 2, depth: 1, height: 3 } }],
    });
    const found = await client.callTool({
      name: 'read_my_design',
      arguments: { designId: DESIGN.id },
    });
    expect(found.structuredContent).toMatchObject({
      design: { name: 'Screw bin', settings: { width: 2 } },
      missing: null,
    });
    const missing = await client.callTool({
      name: 'read_my_design',
      arguments: { designId: 'dddddddddddd' },
    });
    expect(missing.structuredContent).toEqual({ design: null, missing: 'notFound' });
    const forged = await client.callTool({
      name: 'read_my_design',
      arguments: { designId: DESIGN.id, userId: 'u2' },
    });
    expect(forged.isError).toBe(true);
    expect(calls.designs).toEqual([
      ['u1', LISTED_DESIGNS_MAX],
      ['u1', DESIGN.id],
      ['u1', 'dddddddddddd'],
    ]);
  });

  it('take no account id from the caller', async () => {
    const { source, calls } = fakeSource();
    const client = await connect(['library:read'], source);
    const result = await client.callTool({
      name: 'read_my_layout',
      arguments: { layoutId: STORED.id, userId: 'u2' },
    });
    expect(result.isError).toBe(true);
    expect(calls.read).toEqual([]);
  });

  it('answer with an error when the store cannot answer', async () => {
    const client = await connect(['library:read'], fakeSource(true).source);
    const list = await client.callTool({ name: 'list_my_layouts', arguments: {} });
    const read = await client.callTool({
      name: 'read_my_layout',
      arguments: { layoutId: STORED.id },
    });
    const designs = await client.callTool({ name: 'list_my_designs', arguments: {} });
    const design = await client.callTool({
      name: 'read_my_design',
      arguments: { designId: DESIGN.id },
    });
    expect([list.isError, read.isError, designs.isError, design.isError]).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});
