import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { StoredLayout } from '../agent/index.js';
import { resource as layouts } from '../../sync/layouts/[id].js';
import type { AccountSource } from './accountSource.js';
import type { AccountStore, Replace, ReplaceResult } from './accountStore.js';
import { ACCOUNT_EDIT_TOOL_NAMES, registerEditTools } from './editTools.js';
import { createMcpServer } from './server.js';

const STORED: StoredLayout = {
  id: 'aaaaaaaaaaaa',
  modifiedAt: Date.UTC(2026, 10, 3),
  layout: {
    version: '1.0',
    name: 'Bench drawer',
    folderId: 'folder-1',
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
        notes: '',
      },
    ],
  },
};

const addBin = (x: number) => ({
  op: 'addBin',
  ref: 'nuts',
  layer: { id: 'layer-1' },
  x,
  y: 0,
  width: 1,
  depth: 1,
  height: 3,
  label: 'Nuts',
});
const CHANGES = { layoutId: STORED.id, summary: 'Add a bin for nuts', ops: [addBin(2)] };
const VERSION_ID = '11111111-2222-3333-4444-555555555555';

type Written = [string, string, { name?: string; folderId?: string; bins: unknown[] }, Replace];

function fakes(options: { down?: boolean; result?: ReplaceResult } = {}): {
  source: AccountSource;
  store: AccountStore;
  reads: [string, string][];
  written: Written[];
} {
  const reads: [string, string][] = [];
  const written: Written[] = [];
  const none = (): Promise<null> => Promise.resolve(null);
  const never = (): Promise<never> => Promise.reject(new Error('an edit saves no new item'));
  return {
    reads,
    written,
    source: {
      layouts: none,
      designs: none,
      design: none,
      layout: (userId, id) => {
        reads.push([userId, id]);
        return Promise.resolve(options.down ? 'unavailable' : id === STORED.id ? STORED : null);
      },
    },
    store: {
      addLayout: never,
      addDesign: never,
      replaceLayout: (userId, id, layout, write) => {
        written.push([userId, id, layout as Written[2], write]);
        return Promise.resolve(
          options.result ?? {
            ok: true,
            value: { id, modifiedAt: STORED.modifiedAt + 1, versionId: VERSION_ID },
          }
        );
      },
    },
  };
}

async function connect(scopes: string[], made = fakes()): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test', undefined, true);
  registerEditTools(
    server,
    { userId: 'u1', scopes, client: 'Desk Helper' },
    made.source,
    made.store
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

const textOf = (result: { content?: unknown }): string =>
  (result.content as { text: string }[]).map((part) => part.text).join('\n');

describe('the edit tools', () => {
  it('are there only for a grant with library:edit, and say that they overwrite', async () => {
    const tools = async (scopes: string[]) =>
      (await (await connect(scopes)).listTools()).tools.filter((tool) =>
        (ACCOUNT_EDIT_TOOL_NAMES as readonly string[]).includes(tool.name)
      );
    expect(await tools(['library:read', 'library:write'])).toEqual([]);
    expect(await tools([])).toEqual([]);
    const there = await tools(['library:edit']);
    expect(there.map((tool) => tool.name)).toEqual(['apply_changes']);
    expect(there[0].annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
  });

  it('refuses the call of a grant without library:edit', async () => {
    const made = fakes();
    const client = await connect(['library:read', 'library:write'], made);
    await expect(client.callTool({ name: 'apply_changes', arguments: CHANGES })).rejects.toThrow(
      'apply_changes not found'
    );
    expect(made.reads).toEqual([]);
    expect(made.written).toEqual([]);
  });
});

describe('apply_changes', () => {
  it('writes the layout after the changes over the stored one, and names the kept copy', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool({ name: 'apply_changes', arguments: CHANGES });

    expect(result.isError).toBeFalsy();
    expect(made.reads).toEqual([['u1', STORED.id]]);
    expect(made.written).toHaveLength(1);
    const [userId, id, layout, write] = made.written[0];
    expect([userId, id]).toEqual(['u1', STORED.id]);
    expect(write).toEqual({ from: STORED.modifiedAt, name: 'Bench drawer', by: 'Desk Helper' });
    expect(layout.name).toBe('Bench drawer');
    expect(layout.bins).toHaveLength(2);
    expect(layout.bins).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'b1', label: 'Screws' }),
        expect.objectContaining({ label: 'Nuts', x: 2, y: 0, layerId: 'layer-1' }),
      ])
    );
    expect(result.structuredContent).toEqual({
      kind: 'layout',
      targetId: STORED.id,
      name: 'Bench drawer',
      versionId: VERSION_ID,
    });
    expect(textOf(result)).toContain(VERSION_ID);
    expect(textOf(result)).toContain('2 bins');
  });

  it('keeps the folder of the layout', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    await client.callTool({ name: 'apply_changes', arguments: CHANGES });
    expect(made.written[0][2].folderId).toBe('folder-1');
  });

  it('leaves each field that it does not change as the sync store has it', async () => {
    const example = JSON.parse(readFileSync('docs/schemas/examples/layout-full.json', 'utf8')) as {
      bins: Record<string, unknown>[];
    };
    const [first, ...rest] = example.bins;
    const full = {
      ...example,
      folderId: 'folder_1_abc',
      bins: [
        {
          ...first,
          items: [{ name: 'M3x10', qty: 40 }],
          extendToMargin: true,
          slant: { angleDeg: 20, side: 'back' },
          pairId: 'pair-1',
          pairRole: 'block',
        },
        ...rest,
      ],
    };
    const asStored = (layout: unknown): unknown => {
      const built = layouts.buildPut(layout, 1, STORED.id, { schemaVersion: 5 });
      if (!built.ok) throw new Error(built.error);
      return built.envelope.layout;
    };
    const before = asStored(full) as { bins: { id: string; label: string }[] };
    expect(before).toMatchObject({ folderId: 'folder_1_abc', drawer: { measuredMm: {} } });
    expect(Object.keys(before.bins[0])).toEqual(
      expect.arrayContaining(['items', 'slant', 'extendToMargin', 'pairId', 'linkedDesignId'])
    );
    const made = fakes();
    made.source.layout = () =>
      Promise.resolve({ id: STORED.id, modifiedAt: STORED.modifiedAt, layout: before });
    const client = await connect(['library:edit'], made);
    const result = await client.callTool({
      name: 'apply_changes',
      arguments: {
        layoutId: STORED.id,
        summary: 'Name the drivers',
        ops: [{ op: 'updateBin', bin: { id: 'bin-drivers' }, set: { label: 'Screwdrivers' } }],
      },
    });
    expect(result.isError).toBeFalsy();

    expect(asStored(made.written[0][2])).toEqual({
      ...before,
      bins: before.bins.map((bin) =>
        bin.id === 'bin-drivers' ? { ...bin, label: 'Screwdrivers' } : bin
      ),
    });
  });

  it('refuses changes that the app refuses, with the words of this tool, and writes nothing', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool({
      name: 'apply_changes',
      arguments: { ...CHANGES, ops: [addBin(0)] },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Nothing changed.');
    expect(textOf(result)).toContain('call apply_changes again');
    expect(textOf(result)).not.toContain('propose_changes');
    expect(made.written).toEqual([]);
  });

  it.each([
    ['a layout that the account does not have', { layoutId: 'bbbbbbbbbbbb' }, {}],
    ['an account that is down', {}, { down: true }],
  ])('writes nothing for %s', async (_name, change, options) => {
    const made = fakes(options);
    const client = await connect(['library:edit'], made);
    const result = await client.callTool({
      name: 'apply_changes',
      arguments: { ...CHANGES, ...change },
    });
    expect(result.isError).toBe(true);
    expect(made.written).toEqual([]);
  });

  it('says that the layout did not change when the store refuses the write', async () => {
    const made = fakes({
      result: {
        ok: false,
        error: {
          reason: 'changed',
          message:
            'The layout changed after this call read it, so nothing changed. Call the tool again.',
        },
      },
    });
    const client = await connect(['library:edit'], made);
    const result = await client.callTool({ name: 'apply_changes', arguments: CHANGES });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('The layout did not change.');
    expect(textOf(result)).toContain('Call the tool again.');
    expect(result.structuredContent).toBeUndefined();
  });
});
