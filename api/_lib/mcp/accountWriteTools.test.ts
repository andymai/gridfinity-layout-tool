import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const scans = vi.hoisted(() => ({ open: new Map<string, readonly string[]>() }));
vi.mock('./photoScans.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  scanPhotos: (ids: readonly string[]) =>
    Promise.resolve(new Map([...scans.open].filter(([id]) => ids.includes(id)))),
}));

import {
  resource as designResource,
  SCHEMA_VERSION as DESIGN_SCHEMA_VERSION,
} from '../../sync/designs/[id].js';
import { resource as layoutResource, SCHEMA_VERSION } from '../../sync/layouts/[id].js';
import type { Layout } from '../../../src/core/types';
import type { BinParams } from '../../../src/shared/types/bin';
import {
  hasFootLatticeMismatch,
  hasFractionalEdgeMismatch,
} from '../../../src/shared/utils/fractionalEdge';
import type { AccountStore, SaveResult } from './accountStore.js';
import {
  ACCOUNT_WRITE_TOOL_NAMES,
  CUTOUT_SAVE_TOOL_NAMES,
  registerAccountWriteTools,
} from './accountWriteTools.js';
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
  items: [string, { name: string; content: unknown }][];
} {
  const saves: [string, { name?: string; bins?: unknown[] }][] = [];
  const designs: [string, { name: string; params: unknown }][] = [];
  const items: [string, { name: string; content: unknown }][] = [];
  return {
    saves,
    designs,
    items,
    store: {
      addCutoutItem: (userId, item) => {
        items.push([userId, item]);
        return Promise.resolve(result);
      },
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

  describe('with bins that have no stacking lip', () => {
    const UTENSILS = {
      title: 'Utensils',
      grid: { width: 8, depth: 4 },
      bins: [
        { label: 'Spatulas', width: 8, depth: 1, height: 8, stackingLip: false },
        { label: 'Spoons', width: 8, depth: 1, height: 8, stackingLip: false },
        { label: 'Ladles', width: 4, depth: 2, height: 8, stackingLip: false },
        { label: 'Clips', width: 1, depth: 1, height: 3 },
      ],
    };
    type SavedBin = { label: string; linkedDesignId?: string };

    async function save(
      results: readonly SaveResult[],
      args: object = UTENSILS,
      layoutResult?: SaveResult
    ) {
      const made = fakeStore(layoutResult);
      const calls: string[] = [];
      const store: AccountStore = {
        ...made.store,
        addDesign: async (userId, design) => {
          calls.push('design');
          await made.store.addDesign(userId, design);
          return results[made.designs.length - 1];
        },
        addLayout: (userId, layout) => {
          calls.push('layout');
          return made.store.addLayout(userId, layout);
        },
      };
      const client = await connect(['library:write'], store);
      const result = await client.callTool({
        name: 'save_layout',
        arguments: args as Record<string, unknown>,
      });
      const links = Object.fromEntries(
        ((made.saves[0]?.[1].bins ?? []) as SavedBin[]).map((bin) => [
          bin.label,
          bin.linkedDesignId,
        ])
      );
      return { ...made, calls, result, links };
    }
    const saved = (id: string): SaveResult => ({ ok: true, value: { id, modifiedAt: 5 } });
    const refused: SaveResult = {
      ok: false,
      error: { reason: 'quota', message: 'The account is full of designs.' },
    };

    const invalid: SaveResult = {
      ok: false,
      error: { reason: 'invalid', message: 'The design is not valid.' },
    };

    it('makes one design for each size before the layout, and links the bins', async () => {
      const { calls, designs, links, result } = await save([saved('d-long'), saved('d-wide')]);
      expect(calls).toEqual(['design', 'design', 'layout']);
      expect(designs.map(([user]) => user)).toEqual(['u1', 'u1']);
      expect(designs.map(([, { params }]) => params)).toMatchObject([
        { width: 8, depth: 1, height: 8, base: { stackingLip: false } },
        { width: 4, depth: 2, height: 8, base: { stackingLip: false } },
      ]);
      expect(links).toEqual({
        Spatulas: 'd-long',
        Spoons: 'd-long',
        Ladles: 'd-wide',
        Clips: undefined,
      });
      expect(result.structuredContent).toMatchObject({
        designs: [
          { designId: 'd-long', name: '8 × 1 × 8 bin, no lip', bins: ['Spatulas', 'Spoons'] },
          { designId: 'd-wide', name: '4 × 2 × 8 bin, no lip', bins: ['Ladles'] },
        ],
        plainBins: [],
      });
      expect(JSON.stringify(result.content)).not.toContain('When the reader saves the plan');
    });

    it('writes designs and a layout that the account sync takes', async () => {
      const { designs, saves } = await save([saved('d-long'), saved('d-wide')]);
      for (const [, design] of designs) {
        const put = designResource.buildPut({ ...design, tags: [] }, 5, ID, {
          schemaVersion: DESIGN_SCHEMA_VERSION,
        });
        expect(put).toMatchObject({ ok: true });
      }
      const put = layoutResource.buildPut(saves[0][1], 5, ID, { schemaVersion: SCHEMA_VERSION });
      expect(put).toMatchObject({ ok: true });
      expect(JSON.stringify(put)).toContain('"linkedDesignId":"d-long"');
    });

    it('puts the feet of each design where its bins seat in the plate', async () => {
      const { designs, saves } = await save(['a', 'b', 'c', 'd'].map(saved), {
        title: 'Half',
        grid: { width: 4, depth: 1 },
        halfGrid: true,
        bins: [
          {
            label: 'A',
            width: 1.5,
            depth: 1,
            height: 4,
            count: 2,
            turn: false,
            stackingLip: false,
          },
          { label: 'B', width: 1, depth: 1, height: 4, stackingLip: false },
        ],
      });
      const { drawer, bins } = saves[0][1] as unknown as Layout;
      expect(bins.filter((bin) => !Number.isInteger(bin.x))).not.toEqual([]);
      for (const bin of bins) {
        const at = ['a', 'b', 'c', 'd'].indexOf(bin.linkedDesignId ?? '');
        const params = designs[at][1].params as BinParams;
        const design = { ...params, ...params.base };
        expect(hasFractionalEdgeMismatch(design, drawer, [bin])).toBe(false);
        expect(hasFootLatticeMismatch(design, drawer, [bin])).toBe(false);
      }
      expect(new Set(designs.map(([, design]) => design.name)).size).toBe(designs.length);
      expect(designs.length).toBeGreaterThan(1);
    });

    it('saves a bin as a plain bin when its design does not save, and names it', async () => {
      const { links, result } = await save([invalid, saved('d-wide')]);
      expect(result.isError).toBeFalsy();
      expect(links).toEqual({
        Spatulas: undefined,
        Spoons: undefined,
        Ladles: 'd-wide',
        Clips: undefined,
      });
      expect(result.structuredContent).toMatchObject({
        designs: [{ designId: 'd-wide' }],
        plainBins: ['Spatulas', 'Spoons'],
      });
      expect(JSON.stringify(result.content)).toContain(
        'because their design did not save: Spatulas, Spoons. The design is not valid.'
      );
    });

    it('asks for no more designs when the account takes none', async () => {
      const { calls, result } = await save([refused, saved('d-wide')]);
      expect(calls).toEqual(['design', 'layout']);
      expect(result.structuredContent).toMatchObject({
        designs: [],
        plainBins: ['Spatulas', 'Spoons', 'Ladles'],
      });
    });

    it('gives each bin the reason of its own design', async () => {
      const { result } = await save([invalid, refused]);
      const content = JSON.stringify(result.content);
      expect(content).toContain('Spatulas, Spoons. The design is not valid.');
      expect(content).toContain('Ladles. The account is full of designs.');
    });

    it('names the designs that it made when the layout does not save', async () => {
      const { result } = await save([saved('d-long'), saved('d-wide')], UTENSILS, refused);
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain('d-long');
    });

    it('names the designs that it made when the write of the layout throws', async () => {
      const { store } = fakeStore(saved('d-long'));
      const client = await connect(['library:write'], {
        ...store,
        addLayout: () => Promise.reject(new Error('blob down')),
      });
      const result = await client.callTool({ name: 'save_layout', arguments: UTENSILS });
      expect(result.isError).toBe(true);
      const content = JSON.stringify(result.content);
      expect(content).toContain('it is not known if the layout was saved');
      expect(content).toContain('d-long');
      expect(content).not.toContain('blob down');
    });

    it('makes no design for a bin in the stash, and names it', async () => {
      const { designs, result } = await save([], {
        ...UTENSILS,
        bins: [{ label: 'Rolling pin', width: 9, depth: 1, height: 8, stackingLip: false }],
      });
      expect(designs).toEqual([]);
      expect(result.structuredContent).toMatchObject({ designs: [], plainBins: ['Rolling pin'] });
    });

    it('refuses a bin with no lip under another layer', async () => {
      const { calls, result } = await save([], {
        ...UTENSILS,
        bins: [
          { label: 'Low', width: 1, depth: 1, height: 3, stackingLip: false },
          { label: 'High', width: 1, depth: 1, height: 3, layer: 2 },
        ],
      });
      expect(result.isError).toBe(true);
      expect(calls).toEqual([]);
    });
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

const SCAN = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const WRENCH_PHOTO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 24" data-scan-units="mm"><path d="M0 0 L120 0 L120 24 L0 24 Z"/></svg>';
const TRACED = {
  name: 'Wrench',
  set: [
    { path: 'width', value: 4 },
    { path: 'depth', value: 2 },
  ],
  pockets: [{ path: 'new.1', value: { shape: 'path', x: 10, y: 10, trace: `${SCAN}.p1.t1` } }],
};

describe('with photo scans and the cutout library', () => {
  const on = (photo: string, library: string) => {
    vi.stubEnv('MCP_PHOTO_TRACE_ENABLED', photo);
    vi.stubEnv('CUTOUT_LIBRARY_SYNC_ENABLED', library);
  };
  const listed = async () =>
    (await (await connect(['library:write'], fakeStore().store)).listTools()).tools.map(
      (tool) => tool.name
    );

  afterEach(() => {
    vi.unstubAllEnvs();
    scans.open.clear();
  });

  it('lists save_cutouts only while photo scans are on and the library syncs', async () => {
    on('true', 'true');
    expect(await listed()).toEqual(expect.arrayContaining([...CUTOUT_SAVE_TOOL_NAMES]));
    for (const [photo, library] of [
      ['true', 'false'],
      ['false', 'true'],
    ]) {
      on(photo, library);
      const names = await listed();
      for (const name of CUTOUT_SAVE_TOOL_NAMES) expect(names).not.toContain(name);
    }
  });

  it('saves a design with the outline of a scan trace', async () => {
    on('true', 'false');
    scans.open.set(SCAN, [WRENCH_PHOTO]);
    const { store, designs } = fakeStore();
    const client = await connect(['library:write'], store);
    const result = await client.callTool({ name: 'save_design', arguments: TRACED });
    expect(result.isError).toBeFalsy();
    const [cutout] = (designs[0][1].params as { cutouts: { shape: string }[] }).cutouts;
    expect(cutout.shape).toBe('path');
  });

  it('saves the chosen pockets of a design as one new library item', async () => {
    on('true', 'true');
    scans.open.set(SCAN, [WRENCH_PHOTO]);
    const { store, items } = fakeStore();
    const client = await connect(['library:write'], store);
    const designed = await client.callTool({ name: 'design_bin', arguments: TRACED });
    const data = designed.structuredContent as {
      link: string;
      floor: { pockets: { id: string }[] };
    };
    const result = await client.callTool({
      name: 'save_cutouts',
      arguments: { base: data.link, pockets: [data.floor.pockets[0].id], name: 'Wrench' },
    });
    expect(result.isError).toBeFalsy();
    expect(items).toHaveLength(1);
    expect(items[0][0]).toBe('u1');
    expect(items[0][1]).toMatchObject({
      name: 'Wrench',
      content: { params: { cutouts: [expect.objectContaining({ shape: 'path' })] } },
    });
    expect(result.structuredContent).toEqual({ itemId: ID, name: 'Wrench', cutouts: 1 });
    expect(JSON.stringify(result.content)).toContain('cutout library');
  });

  it('saves nothing for a pocket id that the design does not hold, or without library:write', async () => {
    on('true', 'true');
    const designed = await (
      await connect(['library:write'], fakeStore().store)
    ).callTool({
      name: 'design_bin',
      arguments: {
        ...TRACED,
        pockets: [
          { path: 'new.1', value: { shape: 'circle', x: 20, y: 20, width: 10, depth: 10 } },
        ],
      },
    });
    const link = (designed.structuredContent as { link: string }).link;
    const { store, items } = fakeStore();
    const unknown = await (
      await connect(['library:write'], store)
    ).callTool({
      name: 'save_cutouts',
      arguments: { base: link, pockets: ['pocket-7'], name: 'x' },
    });
    expect(unknown.isError).toBe(true);
    expect(JSON.stringify(unknown.content)).toContain('pocket-7');
    const denied = await (
      await connect(['library:read'], store)
    ).callTool({
      name: 'save_cutouts',
      arguments: { base: link, pockets: ['pocket-1'], name: 'x' },
    });
    expect(denied.content).toEqual([{ type: 'text', text: needsAccess('library:write') }]);
    expect(items).toEqual([]);
  });
});
