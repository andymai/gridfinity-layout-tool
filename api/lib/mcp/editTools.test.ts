import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { err, ok } from '../agent/index.js';
import type { StoredLayout } from '../agent/index.js';
import { resource as layouts } from '../../sync/layouts/[id].js';
import type { AccountStore, SaveError } from './accountStore.js';
import type { KeptVersion } from './versionStore.js';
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

interface Written {
  userId: string;
  id: string;
  by: string;
  layout: { name?: string; folderId?: string; bins: unknown[] };
}

const KEPT: KeptVersion = {
  id: VERSION_ID,
  kind: 'layout',
  itemId: STORED.id,
  name: 'Bench drawer',
  cause: 'change',
  by: 'Desk Helper',
  createdAt: Date.UTC(2026, 11, 6, 14, 3),
  bytes: 300,
};
const OTHER: KeptVersion = {
  ...KEPT,
  id: '99999999-2222-3333-4444-555555555555',
  itemId: 'cccccccccccc',
  name: 'Wall rack',
  cause: 'restore',
  createdAt: Date.UTC(2026, 11, 5, 9, 30),
};
const AFTER_ID = '77777777-2222-3333-4444-555555555555';

function fakes(
  options: { stored?: StoredLayout; refusal?: SaveError; kept?: KeptVersion[] | null } = {}
): {
  store: AccountStore;
  written: Written[];
  restores: [string, string, string][];
} {
  const written: Written[] = [];
  const restores: [string, string, string][] = [];
  const never = (): Promise<never> => Promise.reject(new Error('an edit saves no new item'));
  const stored = options.stored ?? STORED;
  return {
    written,
    restores,
    store: {
      keptVersions: () =>
        Promise.resolve(options.kept === undefined ? [KEPT, OTHER] : options.kept),
      restoreVersion: (userId, versionId, by) => {
        restores.push([userId, versionId, by]);
        if (options.refusal) return Promise.resolve(err(options.refusal));
        return Promise.resolve(
          ok({
            id: KEPT.itemId,
            modifiedAt: 7,
            versionId: AFTER_ID,
            report: { kind: 'layout' as const, name: 'Bench drawer', from: KEPT },
          })
        );
      },
      addLayout: never,
      addDesign: never,
      replaceLayout: (userId, id, by, edit) => {
        if (options.refusal) return Promise.resolve(err(options.refusal));
        if (id !== stored.id) {
          return Promise.resolve(
            err({ reason: 'gone' as const, message: 'The account has no layout with this id.' })
          );
        }
        const edited = edit(stored);
        if (!edited.ok) {
          return Promise.resolve(err({ reason: 'refused' as const, message: edited.error }));
        }
        written.push({ userId, id, by, layout: edited.value.payload as Written['layout'] });
        return Promise.resolve(
          ok({
            id,
            modifiedAt: stored.modifiedAt + 1,
            versionId: VERSION_ID,
            report: edited.value.report,
          })
        );
      },
    },
  };
}

async function connect(scopes: string[], made = fakes()): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test', undefined, true);
  registerEditTools(server, { userId: 'u1', scopes, client: 'Desk Helper' }, made.store);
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
    expect(there.map((tool) => tool.name)).toEqual([
      'apply_changes',
      'list_versions',
      'restore_version',
    ]);
    const hints = Object.fromEntries(there.map((tool) => [tool.name, tool.annotations]));
    expect(hints.apply_changes).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.restore_version).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.list_versions).toMatchObject({ readOnlyHint: true, destructiveHint: false });
  });

  it('refuses the call of a grant without library:edit', async () => {
    const made = fakes();
    const client = await connect(['library:read', 'library:write'], made);
    await expect(client.callTool({ name: 'apply_changes', arguments: CHANGES })).rejects.toThrow(
      'apply_changes not found'
    );
    expect(made.written).toEqual([]);
  });
});

describe('apply_changes', () => {
  it('writes the layout after the changes over the stored one, and names the kept copy', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool({ name: 'apply_changes', arguments: CHANGES });

    expect(result.isError).toBeFalsy();
    expect(made.written).toHaveLength(1);
    const { layout, ...write } = made.written[0];
    expect(write).toEqual({ userId: 'u1', id: STORED.id, by: 'Desk Helper' });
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
    expect(made.written[0].layout.folderId).toBe('folder-1');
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
    const made = fakes({
      stored: { id: STORED.id, modifiedAt: STORED.modifiedAt, layout: before },
    });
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

    expect(asStored(made.written[0].layout)).toEqual({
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

  it('writes nothing for a layout that the account does not have', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool({
      name: 'apply_changes',
      arguments: { ...CHANGES, layoutId: 'bbbbbbbbbbbb' },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(
      'The layout did not change. The account has no layout with this id.'
    );
    expect(made.written).toEqual([]);
  });

  it('says that the layout did not change when the store refuses the write', async () => {
    const made = fakes({
      refusal: {
        reason: 'changed',
        message: 'A device changed the layout during this call. Call the tool again.',
      },
    });
    const client = await connect(['library:edit'], made);
    const result = await client.callTool({ name: 'apply_changes', arguments: CHANGES });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(
      'The layout did not change. A device changed the layout during this call. Call the tool again.'
    );
    expect(result.structuredContent).toBeUndefined();
  });
});

describe('list_versions', () => {
  it('lists each kept version with its layout, its moment and its assistant', async () => {
    const client = await connect(['library:edit']);
    const result = await client.callTool({ name: 'list_versions', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(textOf(result).split('\n').slice(1)).toEqual([
      `- ${VERSION_ID}: layout "Bench drawer" (id aaaaaaaaaaaa), as it was before "Desk Helper" changed it on 2026-12-06 14:03 UTC.`,
      `- ${OTHER.id}: layout "Wall rack" (id cccccccccccc), as it was before "Desk Helper" restored an older version over it on 2026-12-05 09:30 UTC.`,
    ]);
    expect(result.structuredContent).toMatchObject({
      versions: [{ versionId: VERSION_ID }, { versionId: OTHER.id }],
      keptMax: 50,
      keptDays: 30,
    });
  });

  it('lists the versions of one layout only for targetId', async () => {
    const client = await connect(['library:edit']);
    const result = await client.callTool({
      name: 'list_versions',
      arguments: { targetId: 'cccccccccccc' },
    });
    expect((result.structuredContent as { versions: { versionId: string }[] }).versions).toEqual([
      expect.objectContaining({ versionId: OTHER.id }),
    ]);
    expect(textOf(result).split('\n')[0]).toContain('1 kept version (');

    const none = await client.callTool({ name: 'list_versions', arguments: { targetId: 'other' } });
    expect(none.isError).toBeFalsy();
    expect(textOf(none)).toBe('The account keeps no version of an item with this id.');
    expect(none.structuredContent).toMatchObject({ versions: [] });
  });

  it('says that the account has no version, and that the account is not available', async () => {
    const none = await connect(['library:edit'], fakes({ kept: [] }));
    expect(textOf(await none.callTool({ name: 'list_versions', arguments: {} }))).toBe(
      'The account has no kept version.'
    );
    const down = await connect(['library:edit'], fakes({ kept: null }));
    const result = await down.callTool({ name: 'list_versions', arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe('The account is not available at this time.');
  });
});

describe('restore_version', () => {
  it('restores as the assistant of the grant, and names both versions', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool({
      name: 'restore_version',
      arguments: { versionId: VERSION_ID },
    });
    expect(result.isError).toBeFalsy();
    expect(made.restores).toEqual([['u1', VERSION_ID, 'Desk Helper']]);
    expect(textOf(result)).toBe(
      `Restored layout "Bench drawer" to version ${VERSION_ID}, which is the layout from before 2026-12-06 14:03 UTC. It shows in the app after the next sync. The server keeps the layout from before the restore as version ${AFTER_ID}.`
    );
    expect(result.structuredContent).toEqual({
      kind: 'layout',
      targetId: STORED.id,
      name: 'Bench drawer',
      versionId: AFTER_ID,
    });
  });

  it.each([
    [
      { reason: 'refused' as const, message: 'The layout is as this version has it already.' },
      'The layout is as this version has it already. Nothing changed.',
    ],
    [
      {
        reason: 'gone' as const,
        message: 'The account keeps no version with this id. list_versions gives the ids.',
      },
      'The layout did not change. The account keeps no version with this id. list_versions gives the ids.',
    ],
    [
      {
        reason: 'changed' as const,
        message: 'A device changed the layout during this call. Call the tool again.',
      },
      'The layout did not change. A device changed the layout during this call. Call the tool again.',
    ],
  ])('says why the layout did not change (%#)', async (refusal, words) => {
    const client = await connect(['library:edit'], fakes({ refusal }));
    const result = await client.callTool({
      name: 'restore_version',
      arguments: { versionId: VERSION_ID },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(words);
    expect(result.structuredContent).toBeUndefined();
  });
});
