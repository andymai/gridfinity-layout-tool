import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { err, ok } from '../agent/index.js';
import type { StoredDesign, StoredFolder, StoredLayout } from '../agent/index.js';
import { resource as designs } from '../../sync/designs/[id].js';
import { resource as layouts } from '../../sync/layouts/[id].js';
import type { AccountSource } from './accountSource.js';
import type { AccountStore, SaveError } from './accountStore.js';
import type { KeptVersion } from './versionStore.js';
import { ACCOUNT_EDIT_TOOL_NAMES, registerEditTools } from './editTools.js';
import { needsAccess } from './scopeGate.js';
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

const FOLDERS: StoredFolder[] = [
  { id: 'folder-1', modifiedAt: 1, folder: { name: 'Garage', parentId: null } },
  { id: 'folder-2', modifiedAt: 1, folder: { name: 'Bench', parentId: 'folder-1' } },
];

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

const DESIGN_ID = 'design_1765000000000_abc123';
const DESIGN: StoredDesign = {
  id: DESIGN_ID,
  modifiedAt: Date.UTC(2026, 10, 3),
  design: { name: 'Screw bin', params: { width: 2, depth: 1, height: 3 }, tags: ['M3', 'bolts'] },
};

interface WrittenDesign {
  userId: string;
  id: string;
  by: string;
  design: Record<string, unknown>;
  copyName: string;
}

function fakes(
  options: {
    stored?: StoredLayout;
    design?: StoredDesign;
    refusal?: SaveError;
    kept?: KeptVersion[] | null;
    /** The restore brings a deleted item back, so the server keeps no copy. */
    revived?: boolean;
    /** null for a folder store that cannot answer, 'throws' for one that fails. */
    folders?: StoredFolder[] | null | 'throws';
    designRead?: 'unavailable' | 'throws';
  } = {}
): {
  store: AccountStore;
  folders: AccountSource['folders'];
  layout: AccountSource['layout'];
  design: AccountSource['design'];
  folderReads: [string, readonly string[] | undefined][];
  written: Written[];
  designs: WrittenDesign[];
  copyNames: string[];
  restores: [string, string, string][];
  deletes: [string, string, string][];
} {
  const deletes: [string, string, string][] = [];
  const folderReads: [string, readonly string[] | undefined][] = [];
  const written: Written[] = [];
  const writtenDesigns: WrittenDesign[] = [];
  const copyNames: string[] = [];
  const restores: [string, string, string][] = [];
  const never = (): Promise<never> => Promise.reject(new Error('an edit saves no new item'));
  const stored = options.stored ?? STORED;
  const design = options.design ?? DESIGN;
  return {
    written,
    designs: writtenDesigns,
    copyNames,
    restores,
    deletes,
    folderReads,
    layout: (_userId, id) => Promise.resolve(id === stored.id ? stored : null),
    design: (_userId, id) => {
      if (options.designRead === 'throws') return Promise.reject(new Error('The store failed'));
      return Promise.resolve(options.designRead ?? (id === design.id ? design : null));
    },
    folders: (userId, of) => {
      folderReads.push([userId, of]);
      if (options.folders === 'throws') return Promise.reject(new Error('The blob store failed'));
      const all = options.folders === undefined ? FOLDERS : options.folders;
      return Promise.resolve(all === null ? null : { total: all.length, stored: all });
    },
    store: {
      deleteLayout: (userId, id, by) => {
        if (options.refusal) return Promise.resolve(err(options.refusal));
        if (id !== stored.id) {
          return Promise.resolve(
            err({ reason: 'gone' as const, message: 'The account has no layout with this id.' })
          );
        }
        deletes.push([userId, id, by]);
        return Promise.resolve(
          ok({ id, modifiedAt: 9, versionId: VERSION_ID, report: { name: 'Bench drawer' } })
        );
      },
      keptVersions: () =>
        Promise.resolve(options.kept === undefined ? [KEPT, OTHER] : options.kept),
      restoreVersion: (userId, versionId, by) => {
        restores.push([userId, versionId, by]);
        if (options.refusal) return Promise.resolve(err(options.refusal));
        return Promise.resolve(
          ok({
            id: KEPT.itemId,
            modifiedAt: 7,
            ...(options.revived === true ? {} : { versionId: AFTER_ID }),
            report: { kind: 'layout' as const, name: 'Bench drawer', from: KEPT },
          })
        );
      },
      addLayout: never,
      addDesign: never,
      addCutoutItem: never,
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
        copyNames.push(edited.value.name);
        return Promise.resolve(
          ok({
            id,
            modifiedAt: stored.modifiedAt + 1,
            versionId: VERSION_ID,
            report: edited.value.report,
          })
        );
      },
      replaceDesign: (userId, id, by, edit) => {
        if (options.refusal) return Promise.resolve(err(options.refusal));
        if (id !== design.id) {
          return Promise.resolve(
            err({ reason: 'gone' as const, message: 'The account has no design with this id.' })
          );
        }
        const edited = edit(design);
        if (!edited.ok) {
          return Promise.resolve(err({ reason: 'refused' as const, message: edited.error }));
        }
        writtenDesigns.push({
          userId,
          id,
          by,
          design: edited.value.payload as Record<string, unknown>,
          copyName: edited.value.name,
        });
        return Promise.resolve(
          ok({
            id,
            modifiedAt: design.modifiedAt + 1,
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
  registerEditTools(server, { userId: 'u1', scopes, client: 'Desk Helper' }, made.store, {
    folders: made.folders,
    layout: made.layout,
    design: made.design,
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

const textOf = (result: { content?: unknown }): string =>
  (result.content as { text: string }[]).map((part) => part.text).join('\n');

describe('the edit tools', () => {
  it('are listed for each grant, and say that they overwrite', async () => {
    const tools = async (scopes: string[]) =>
      (await (await connect(scopes)).listTools()).tools.filter((tool) =>
        (ACCOUNT_EDIT_TOOL_NAMES as readonly string[]).includes(tool.name)
      );
    const there = await tools(['library:edit']);
    expect(await tools(['library:read', 'library:write'])).toEqual(there);
    expect(await tools([])).toEqual(there);
    expect(there.map((tool) => tool.name)).toEqual([
      'apply_changes',
      'rename_item',
      'tag_design',
      'move_layout',
      'delete_layout',
      'list_versions',
      'restore_version',
    ]);
    const hints = Object.fromEntries(there.map((tool) => [tool.name, tool.annotations]));
    expect(hints.apply_changes).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.restore_version).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.rename_item).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.tag_design).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.move_layout).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.delete_layout).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.list_versions).toMatchObject({ readOnlyHint: true, destructiveHint: false });
  });

  it('changes nothing and reads no version for a grant without library:edit', async () => {
    const made = fakes();
    const client = await connect(['library:read', 'library:write'], made);
    for (const call of [
      { name: 'apply_changes', arguments: CHANGES },
      { name: 'delete_layout', arguments: { layoutId: STORED.id } },
      { name: 'list_versions', arguments: {} },
    ]) {
      const result = await client.callTool(call);
      expect(result.isError).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: needsAccess('library:edit') }]);
    }
    expect(made.written).toEqual([]);
    expect(made.deletes).toEqual([]);
  });
});

describe('apply_changes', () => {
  describe('a bin of 3u that goes to 1u', () => {
    const base = STORED.layout as { bins: object[] };
    const linked: StoredLayout = {
      ...STORED,
      layout: { ...base, bins: [{ ...base.bins[0], linkedDesignId: DESIGN_ID }] },
    };
    const lower = async (options: Parameters<typeof fakes>[0]) => {
      const made = fakes({ stored: linked, ...options });
      const result = await (
        await connect(['library:edit'], made)
      ).callTool({
        name: 'apply_changes',
        arguments: {
          layoutId: STORED.id,
          summary: 'Lower the bin',
          ops: [{ op: 'updateBin', bin: { id: 'b1' }, set: { height: 1 } }],
        },
      });
      return { made, result };
    };

    it.each([
      ['spacer', { name: 'Spacer', params: { width: 2, depth: 1, height: 1 } }],
      [
        'imported model',
        {
          name: 'Plate',
          kind: 'importedMesh',
          structure: { kind: 'importedMesh', heightUnits: 1 },
        },
      ],
      [
        'assembly',
        {
          name: 'Tray',
          kind: 'assembly',
          envelope: { width: 2, depth: 1, gridUnitMm: 42, heightUnitMm: 7 },
          structure: {
            kind: 'assembly',
            schemaVersion: 1,
            base: { floorThickness: 1 },
            mirrorAxis: 'x',
            parts: [],
          },
        },
      ],
    ])('is taken when it is linked to a 1u %s', async (_name, design) => {
      const { made, result } = await lower({ design: { ...DESIGN, design } });
      expect(result.isError).toBeFalsy();
      expect(made.written[0].layout.bins).toEqual([expect.objectContaining({ height: 1 })]);
    });

    it.each([
      ['a design of 3u', {}],
      ['a design that the account does not have', { design: { ...DESIGN, id: 'design_2_abc123' } }],
      ['no design', { stored: STORED }],
    ])('is refused with %s', async (_name, options) => {
      const { made, result } = await lower(options);
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('at least 2');
      expect(made.written).toEqual([]);
    });

    it.each(['unavailable', 'throws'] as const)(
      'changes nothing when the design read is %s',
      async (designRead) => {
        const { made, result } = await lower({ designRead });
        expect(result.isError).toBe(true);
        expect(textOf(result)).toContain('not available');
        expect(made.written).toEqual([]);
      }
    );
  });

  it('names setGridShift with its unit, its sign and the shaped drawer that it needs', async () => {
    const { tools } = await (await connect(['library:edit'])).listTools();
    const text = tools.find((tool) => tool.name === 'apply_changes')?.description ?? '';
    for (const part of [
      'setGridShift',
      'only in a shaped drawer',
      'in mm',
      'a positive x moves the grid to the right and a positive y to the back',
    ]) {
      expect(text).toContain(part);
    }
  });

  it('names setPrintBed as the layout print bed, in mm', async () => {
    const { tools } = await (await connect(['library:edit'])).listTools();
    const text = tools.find((tool) => tool.name === 'apply_changes')?.description ?? '';
    for (const part of ['setPrintBed', 'Print bed field', 'in mm']) {
      expect(text).toContain(part);
    }
  });

  it('names setLowProfileBase as a layout setting that changes each bin', async () => {
    const { tools } = await (await connect(['library:edit'])).listTools();
    const text = tools.find((tool) => tool.name === 'apply_changes')?.description ?? '';
    for (const part of ['setLowProfileBase', 'Low-profile base', 'each bin']) {
      expect(text).toContain(part);
    }
  });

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
        message: 'The layout changed during this call. Call the tool again.',
      },
    });
    const client = await connect(['library:edit'], made);
    const result = await client.callTool({ name: 'apply_changes', arguments: CHANGES });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(
      'The layout did not change. The layout changed during this call. Call the tool again.'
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

describe('delete_layout', () => {
  const call = (layoutId: string) => ({ name: 'delete_layout', arguments: { layoutId } });

  it('deletes as the assistant of the grant, and says how to bring the layout back', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(call(STORED.id));
    expect(result.isError).toBeFalsy();
    expect(made.deletes).toEqual([['u1', STORED.id, 'Desk Helper']]);
    expect(textOf(result)).toBe(
      `Deleted layout "Bench drawer". It goes from the app after the next sync. The server keeps the layout as version ${VERSION_ID} for 30 days, and restore_version with that id brings it back.`
    );
    expect(result.structuredContent).toEqual({
      kind: 'layout',
      targetId: STORED.id,
      name: 'Bench drawer',
      versionId: VERSION_ID,
    });
  });

  it.each([
    [undefined, 'cccccccccccc', 'Nothing changed. The account has no layout with this id.'],
    [
      {
        reason: 'changed' as const,
        message: 'The layout changed during this call. Call the tool again.',
      },
      STORED.id,
      'Nothing changed. The layout changed during this call. Call the tool again.',
    ],
  ])('says why it deleted nothing (%#)', async (refusal, id, words) => {
    const made = fakes({ refusal });
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(call(id));
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(words);
    expect(result.structuredContent).toBeUndefined();
    expect(made.deletes).toEqual([]);
  });
});

describe('restore_version', () => {
  it('says that it brought a deleted layout back, and names no version from before', async () => {
    const client = await connect(['library:edit'], fakes({ revived: true }));
    const result = await client.callTool({
      name: 'restore_version',
      arguments: { versionId: VERSION_ID },
    });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toBe(
      `Brought back deleted layout "Bench drawer" from version ${VERSION_ID}, which is the layout from before 2026-12-06 14:03 UTC. It shows in the app after the next sync.`
    );
    expect(result.structuredContent).toEqual({
      kind: 'layout',
      targetId: STORED.id,
      name: 'Bench drawer',
    });
  });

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
      'Nothing changed. The account keeps no version with this id. list_versions gives the ids.',
    ],
    [
      {
        reason: 'changed' as const,
        message: 'The layout changed during this call. Call the tool again.',
      },
      'Nothing changed. The layout changed during this call. Call the tool again.',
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

describe('move_layout', () => {
  const move = (folderId: string | null, layoutId = STORED.id) => ({
    name: 'move_layout',
    arguments: { layoutId, folderId },
  });
  const { folderId: _folder, ...AT_TOP } = STORED.layout as Record<string, unknown>;

  it('puts the layout in the folder, and changes nothing else in it', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(move('folder-2'));
    expect(result.isError).toBeFalsy();
    expect(made.folderReads).toEqual([['u1', ['folder-2']]]);
    expect(made.written).toEqual([
      {
        userId: 'u1',
        id: STORED.id,
        by: 'Desk Helper',
        layout: { ...(STORED.layout as object), folderId: 'folder-2' },
      },
    ]);
    expect(made.copyNames).toEqual(['Bench drawer']);
    expect(textOf(result)).toBe(
      `Moved layout "Bench drawer" to folder "Garage / Bench". It shows in the app after the next sync. The server keeps the layout from before the change as version ${VERSION_ID}.`
    );
    expect(result.structuredContent).toEqual({
      kind: 'layout',
      targetId: STORED.id,
      name: 'Bench drawer',
      versionId: VERSION_ID,
      folder: { id: 'folder-2', path: ['Garage', 'Bench'] },
    });
  });

  it('puts the layout at the top level, and reads no folder for that', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(move(null));
    expect(result.isError).toBeFalsy();
    expect(made.folderReads).toEqual([]);
    expect(made.written.map((one) => one.layout)).toEqual([AT_TOP]);
    expect(textOf(result)).toContain('Moved layout "Bench drawer" to the top level.');
    expect(result.structuredContent).toMatchObject({ folder: null });
  });

  it('refuses a folder that the account does not have, before it reads the layout', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(move('folder-9'));
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(
      'Nothing changed. The account has no folder with this id. list_my_folders gives the ids.'
    );
    expect(made.written).toEqual([]);
  });

  it('writes nothing for the place where the layout is', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const same = await client.callTool(move('folder-1'));
    expect(same.isError).toBe(true);
    expect(textOf(same)).toBe('The layout is in this folder already. Nothing changed.');

    const top = fakes({ stored: { ...STORED, layout: AT_TOP } });
    const atTop = await (await connect(['library:edit'], top)).callTool(move(null));
    expect(textOf(atTop)).toBe('The layout is at the top level already. Nothing changed.');
    expect([...made.written, ...top.written]).toEqual([]);
  });

  it('says so when the folders are not available, or the layout is not there', async () => {
    for (const folders of [null, 'throws'] as const) {
      const down = fakes({ folders });
      const noFolders = await (await connect(['library:edit'], down)).callTool(move('folder-2'));
      expect(noFolders.isError).toBe(true);
      expect(textOf(noFolders)).toBe(
        'Nothing changed. The folders are not available at this time.'
      );
      expect(down.written).toEqual([]);
    }

    const made = fakes();
    const gone = await (
      await connect(['library:edit'], made)
    ).callTool(move('folder-2', 'bbbbbbbbbbbb'));
    expect(gone.isError).toBe(true);
    expect(textOf(gone)).toBe('Nothing changed. The account has no layout with this id.');
  });
});

describe('rename_item', () => {
  const rename = (kind: string, id: string, name: string) => ({
    name: 'rename_item',
    arguments: { kind, id, name },
  });

  it('gives a layout the new name, and changes nothing else in it', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(rename('layout', STORED.id, '  Garage drawer '));
    expect(result.isError).toBeFalsy();
    expect(made.written).toEqual([
      {
        userId: 'u1',
        id: STORED.id,
        by: 'Desk Helper',
        layout: { ...(STORED.layout as object), name: 'Garage drawer' },
      },
    ]);
    expect(made.copyNames).toEqual(['Bench drawer']);
    expect(textOf(result)).toBe(
      `Renamed layout "Bench drawer" to "Garage drawer". It shows in the app after the next sync. The server keeps the layout from before the change as version ${VERSION_ID}.`
    );
    expect(result.structuredContent).toEqual({
      kind: 'layout',
      targetId: STORED.id,
      name: 'Garage drawer',
      versionId: VERSION_ID,
    });
  });

  it('gives a bin design the new name, and leaves each other field as the sync store has it', async () => {
    const example = JSON.parse(
      readFileSync('docs/schemas/examples/bin-design-full.json', 'utf8')
    ) as { params: { compartments: { compartmentTexts: (string | null)[] } } };
    // The sync store takes a text for each compartment, and the example file has a null.
    example.params.compartments.compartmentTexts = example.params.compartments.compartmentTexts.map(
      (one) => one ?? ''
    );
    const asStored = (design: unknown): Record<string, unknown> => {
      const built = designs.buildPut(design, 1, DESIGN_ID, { schemaVersion: 2 });
      if (!built.ok) throw new Error(built.error);
      return JSON.parse(JSON.stringify(built.envelope.design)) as Record<string, unknown>;
    };
    const before = asStored({
      name: 'Screw bin',
      params: example.params,
      tags: ['M3', 'bolts'],
      publishedId: 'aaaaaaaaaaaa',
      lineage: {
        parentId: 'bbbbbbbbbbbb',
        rootId: 'cccccccccccc',
        parentName: 'Parts bin',
        parentAuthorName: 'Ana',
        rootAuthorName: 'Ben',
      },
      parentDesignId: 'design_1764000000000_parent',
      parentVersionId: 'v1',
      parentVersionName: 'First',
      variantOf: 'design_1764000000000_parent',
      overrides: { dimensions: { width: 3 } },
    });
    expect(Object.keys(before)).toEqual(
      expect.arrayContaining(['params', 'tags', 'publishedId', 'lineage', 'variantOf', 'overrides'])
    );
    const made = fakes({ design: { ...DESIGN, design: before } });
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(rename('design', DESIGN_ID, 'M3 screw bin'));
    expect(result.isError).toBeFalsy();
    expect(asStored(made.designs[0].design)).toEqual({ ...before, name: 'M3 screw bin' });
    expect(made.designs[0].copyName).toBe('Screw bin');
    expect(textOf(result)).toContain('Renamed bin design "Screw bin" to "M3 screw bin".');
  });

  it('wraps the bare settings of an old app, so the name has a place', async () => {
    const made = fakes({ design: { ...DESIGN, design: { width: 2, depth: 1, height: 3 } } });
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(rename('design', DESIGN_ID, 'Old bin'));
    expect(result.isError).toBeFalsy();
    expect(made.designs[0].design).toEqual({
      name: 'Old bin',
      params: { width: 2, depth: 1, height: 3 },
      tags: [],
    });
    expect(textOf(result)).toContain('Renamed bin design "" to "Old bin".');
  });

  it('gives the name that the sync store keeps for a cut that ends on a space', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(rename('layout', STORED.id, `${'a'.repeat(63)} b`));
    const written = made.written[0].layout;
    const built = layouts.buildPut(written, 1, STORED.id, { schemaVersion: 5 });
    if (!built.ok) throw new Error(built.error);
    const kept = (built.envelope.layout as { name: string }).name;
    expect(kept).toBe('a'.repeat(63));
    expect(written.name).toBe(kept);
    expect((result.structuredContent as { name: string }).name).toBe(kept);

    const again = fakes({ stored: { ...STORED, layout: built.envelope.layout } });
    const second = await (
      await connect(['library:edit'], again)
    ).callTool(rename('layout', STORED.id, `${'a'.repeat(63)} b`));
    expect(second.isError).toBe(true);
    expect(again.written).toEqual([]);
  });

  it('cuts a layout name to the length that the sync store keeps', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(rename('layout', STORED.id, 'n'.repeat(80)));
    expect(made.written[0].layout.name).toBe('n'.repeat(64));
    expect((result.structuredContent as { name: string }).name).toBe('n'.repeat(64));
  });

  it.each([
    ['layout', STORED.id, 'Bench drawer', 'The layout has this name already. Nothing changed.'],
    ['design', DESIGN_ID, 'Screw bin', 'The bin design has this name already. Nothing changed.'],
    ['layout', STORED.id, '\u0007\u0001x\u0000'.replace('x', ''), null],
    [
      'layout',
      'bbbbbbbbbbbb',
      'Garage drawer',
      'Nothing changed. The account has no layout with this id.',
    ],
    [
      'design',
      'design_1_zzzzzz',
      'Garage bin',
      'Nothing changed. The account has no design with this id.',
    ],
  ])('writes nothing for a %s that it cannot rename (%#)', async (kind, id, name, words) => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    if (words === null) {
      // A name of control characters only does not pass the input schema or the cleaner.
      const result = await client
        .callTool(rename(kind, id, name))
        .catch((error: unknown) => ({ isError: true, content: [{ text: String(error) }] }));
      expect(result.isError).toBe(true);
    } else {
      const result = await client.callTool(rename(kind, id, name));
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(words);
    }
    expect(made.written).toEqual([]);
    expect(made.designs).toEqual([]);
  });
});

describe('tag_design', () => {
  const call = (input: Record<string, unknown>, designId = DESIGN_ID) => ({
    name: 'tag_design',
    arguments: { designId, ...input },
  });
  const tagsOf = (made: ReturnType<typeof fakes>): unknown => made.designs[0]?.design.tags;

  it('adds and removes tags of the design, and says what it had and has', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(
      call({ add: ['Workshop', 'workshop', ' drawer 2 '], remove: ['BOLTS'] })
    );
    expect(result.isError).toBeFalsy();
    expect(made.designs).toEqual([
      {
        userId: 'u1',
        id: DESIGN_ID,
        by: 'Desk Helper',
        design: { ...(DESIGN.design as object), tags: ['M3', 'Workshop', 'drawer 2'] },
        copyName: 'Screw bin',
      },
    ]);
    expect(textOf(result)).toBe(
      `Bin design "Screw bin" now has "M3", "Workshop", "drawer 2". Before, it had "M3", "bolts". It shows in the app after the next sync. The server keeps the bin design from before the change as version ${VERSION_ID}.`
    );
    expect(result.structuredContent).toEqual({
      kind: 'design',
      targetId: DESIGN_ID,
      name: 'Screw bin',
      versionId: VERSION_ID,
      tags: ['M3', 'Workshop', 'drawer 2'],
    });
  });

  it('replaces each tag for tags, and removes each tag for an empty list', async () => {
    const replaced = fakes();
    await (await connect(['library:edit'], replaced)).callTool(call({ tags: ['Washers'] }));
    expect(tagsOf(replaced)).toEqual(['Washers']);

    const emptied = fakes();
    const result = await (await connect(['library:edit'], emptied)).callTool(call({ tags: [] }));
    expect(tagsOf(emptied)).toEqual([]);
    expect(textOf(result)).toContain(
      'Bin design "Screw bin" now has no tag. Before, it had "M3", "bolts".'
    );
  });

  it('gives the bare settings of an old app a place for the tags', async () => {
    const made = fakes({ design: { ...DESIGN, design: { width: 2, depth: 1, height: 3 } } });
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(call({ add: ['M3'] }));
    expect(made.designs[0].design).toEqual({
      name: '',
      params: { width: 2, depth: 1, height: 3 },
      tags: ['M3'],
    });
    expect(textOf(result)).toContain('Before, it had no tag.');
  });

  it('refuses a new tag past the limit, and takes it when the call removes one', async () => {
    const twelve = Array.from({ length: 12 }, (_, at) => `tag ${at}`);
    const full = { ...DESIGN, design: { ...(DESIGN.design as object), tags: twelve } };
    const refused = fakes({ design: full });
    const result = await (
      await connect(['library:edit'], refused)
    ).callTool(call({ add: ['one more'] }));
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(
      'A bin design has 12 tags at most. Remove a tag in the same call. Nothing changed.'
    );
    expect(refused.designs).toEqual([]);

    const swapped = fakes({ design: full });
    await (
      await connect(['library:edit'], swapped)
    ).callTool(call({ add: ['one more'], remove: ['tag 0'] }));
    expect(tagsOf(swapped)).toEqual([...twelve.slice(1), 'one more']);
  });

  it.each([
    [{ add: ['m3'] }, 'The bin design has these tags already. Nothing changed.'],
    [{ tags: ['M3', 'bolts'] }, 'The bin design has these tags already. Nothing changed.'],
    [{ remove: ['nuts'] }, 'The bin design has these tags already. Nothing changed.'],
    [{}, 'Give add, remove or tags. Nothing changed.'],
    [
      { tags: ['M3'], add: ['nuts'] },
      'Give tags, or give add and remove, not both. Nothing changed.',
    ],
  ])('writes nothing for a call that changes no tag (%#)', async (input, words) => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(call(input));
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(words);
    expect(made.designs).toEqual([]);
  });

  it('writes nothing for a design that the account does not have', async () => {
    const made = fakes();
    const client = await connect(['library:edit'], made);
    const result = await client.callTool(call({ add: ['M3'] }, 'design_1_zzzzzz'));
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe('Nothing changed. The account has no design with this id.');
  });
});
