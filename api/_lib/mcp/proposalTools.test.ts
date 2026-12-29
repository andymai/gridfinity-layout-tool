import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { err, ok, runDesignBin } from '../agent/index.js';
import type { StoredDesign, StoredLayout, StoredProposal } from '../agent/index.js';
import type { AccountSource } from './accountSource.js';
import type { ProposalDraft, ProposalStore } from './proposalStore.js';
import { ACCOUNT_PROPOSAL_TOOL_NAMES, registerProposalTools } from './proposalTools.js';
import { needsAccess } from './scopeGate.js';
import { createMcpServer } from './server.js';

const STORED: StoredLayout = {
  id: 'aaaaaaaaaaaa',
  modifiedAt: Date.UTC(2026, 10, 3),
  layout: {
    version: '1.0',
    name: 'Bench drawer',
    drawer: { width: 4, depth: 3, height: 6 },
    gridUnitMm: 42,
    heightUnitMm: 7,
    printBedSize: 256,
    layers: [{ id: 'layer-1', name: 'Layer 1', height: 3 }],
    categories: [{ id: 'cat-1', name: 'Coral', color: '#ff0000' }],
    bins: [],
  },
};

const CHANGES = {
  layoutId: STORED.id,
  summary: 'Add a bin for nuts',
  ops: [
    {
      op: 'addBin',
      ref: 'nuts',
      layer: { id: 'layer-1' },
      x: 0,
      y: 0,
      width: 1,
      depth: 1,
      height: 3,
      label: 'Nuts',
    },
  ],
};

const designed = await runDesignBin(
  { name: 'Screw bin', set: [{ path: 'depth', value: 1 }] },
  { origin: 'https://example.test' }
);
const DESIGN: StoredDesign = {
  id: 'design_1_abc123',
  modifiedAt: Date.UTC(2026, 10, 4),
  design: { ...designed.design, tags: [] },
};
const DESIGN_CHANGES = {
  designId: DESIGN.id,
  summary: 'Make it wider',
  set: [{ path: 'width', value: 3 }],
};

const PROPOSAL_ID = '11111111-2222-3333-4444-555555555555';

function fakes(options: { full?: boolean; down?: boolean } = {}): {
  source: AccountSource;
  proposals: ProposalStore;
  reads: [string, string][];
  added: [string, ProposalDraft][];
  kept: StoredProposal[];
} {
  const reads: [string, string][] = [];
  const added: [string, ProposalDraft][] = [];
  const kept: StoredProposal[] = [];
  const none = (): Promise<null> => Promise.resolve(null);
  return {
    reads,
    added,
    kept,
    source: {
      layouts: none,
      designs: none,
      folders: none,
      design: (userId, id) => {
        reads.push([userId, id]);
        return Promise.resolve(options.down ? 'unavailable' : id === DESIGN.id ? DESIGN : null);
      },
      layout: (userId, id) => {
        reads.push([userId, id]);
        return Promise.resolve(options.down ? 'unavailable' : id === STORED.id ? STORED : null);
      },
    },
    proposals: {
      add: (userId, draft) => {
        added.push([userId, draft]);
        if (options.full) {
          return Promise.resolve(err({ reason: 'quota' as const, message: 'Too many pending.' }));
        }
        const proposal = {
          ...draft,
          id: PROPOSAL_ID,
          createdAt: Date.UTC(2026, 11, 1),
          status: 'pending',
        } as StoredProposal;
        kept.push(proposal);
        return Promise.resolve(ok(proposal));
      },
      list: (userId) => Promise.resolve(options.down || userId !== 'u1' ? null : kept),
      decide: () => Promise.resolve(ok(null)),
    },
  };
}

async function connect(scopes: string[], made = fakes()): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test', undefined, true);
  registerProposalTools(
    server,
    { userId: 'u1', scopes, client: 'Desk Helper' },
    made.source,
    made.proposals
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

describe('the proposal tools', () => {
  it('are listed for each grant, and only the list is read-only', async () => {
    const tools = async (scopes: string[]) =>
      (await (await connect(scopes)).listTools()).tools.filter((tool) =>
        (ACCOUNT_PROPOSAL_TOOL_NAMES as readonly string[]).includes(tool.name)
      );
    for (const scopes of [['library:write'], ['library:read'], []]) {
      const there = await tools(scopes);
      expect(there.map((tool) => [tool.name, tool.annotations?.readOnlyHint])).toEqual([
        ['propose_changes', false],
        ['propose_design_changes', false],
        ['list_proposals', true],
      ]);
      for (const tool of there) expect(tool.annotations?.destructiveHint).toBe(false);
    }
  });

  it('names setGridShift in propose_changes, with its unit, its sign and the shaped drawer that it needs', async () => {
    const { tools } = await (await connect(['library:write'])).listTools();
    const text = tools.find((tool) => tool.name === 'propose_changes')?.description ?? '';
    for (const part of [
      'setGridShift',
      'only in a shaped drawer',
      'in mm',
      'a positive x moves the grid to the right and a positive y to the back',
    ]) {
      expect(text).toContain(part);
    }
  });

  it('names setLowProfileBase in propose_changes, as a layout setting that changes each bin', async () => {
    const { tools } = await (await connect(['library:write'])).listTools();
    const text = tools.find((tool) => tool.name === 'propose_changes')?.description ?? '';
    for (const part of ['setLowProfileBase', 'Low-profile base', 'each bin']) {
      expect(text).toContain(part);
    }
  });

  it('sends nothing and lists nothing for a grant without library:write', async () => {
    const made = fakes();
    const client = await connect(['library:read', 'library:edit'], made);
    for (const call of [
      { name: 'propose_changes', arguments: CHANGES },
      { name: 'list_proposals', arguments: {} },
    ]) {
      const result = await client.callTool(call);
      expect(result.isError).toBe(true);
      expect(result.content).toEqual([{ type: 'text', text: needsAccess('library:write') }]);
    }
    expect(made.added).toEqual([]);
  });

  it('sends a proposal for a layout of the account that the token names', async () => {
    const made = fakes();
    const client = await connect(['library:write'], made);
    const result = await client.callTool({ name: 'propose_changes', arguments: CHANGES });
    expect(made.reads).toEqual([['u1', STORED.id]]);
    expect(made.added).toHaveLength(1);
    expect(made.added[0][0]).toBe('u1');
    expect(made.added[0][1]).toMatchObject({
      kind: 'layout',
      name: 'Bench drawer',
      changeSet: { v: 1, layoutId: STORED.id, summary: 'Add a bin for nuts' },
    });
    expect(result.structuredContent).toEqual({
      proposal: {
        proposalId: PROPOSAL_ID,
        kind: 'layout',
        targetId: STORED.id,
        name: 'Bench drawer',
        summary: 'Add a bin for nuts',
        changes: 1,
        status: 'pending',
        created: '2026-12-01',
        decided: null,
      },
    });
    const said = JSON.stringify(result.content);
    expect(said).toContain('The layout did not change');
    expect(said).toContain('leave 1 bins');
  });

  it('sends a bin back to the 1u of the spacer that it is linked to', async () => {
    const made = fakes();
    const bin = { id: 'b1', layerId: 'layer-1', x: 0, y: 0, width: 2, depth: 1, height: 3 };
    const linked = { ...bin, category: 'cat-1', label: '', notes: '', linkedDesignId: DESIGN.id };
    const layout = { ...(STORED.layout as object), bins: [linked] };
    const spacer = { name: 'Spacer', params: { width: 2, depth: 1, height: 1 } };
    made.source.layout = () => Promise.resolve({ ...STORED, layout });
    made.source.design = () => Promise.resolve({ ...DESIGN, design: spacer });
    const client = await connect(['library:write'], made);
    const ops = [{ op: 'updateBin', bin: { id: 'b1' }, set: { height: 1 } }];
    const result = await client.callTool({
      name: 'propose_changes',
      arguments: { ...CHANGES, ops },
    });
    expect(result.isError).toBeFalsy();
    expect(made.added).toHaveLength(1);
  });

  it.each([
    [
      'a layout that the account does not have',
      { ...CHANGES, layoutId: 'bbbbbbbbbbbb' },
      'no layout with this id',
    ],
    [
      'a change that the app refuses',
      { ...CHANGES, ops: [{ ...CHANGES.ops[0], x: 9 }] },
      'The app refuses change 1 (addBin)',
    ],
    ['an op that the schema does not know', { ...CHANGES, ops: [{ op: 'deleteLayout' }] }, 'ops'],
    ['an input that names an account', { ...CHANGES, userId: 'u2' }, 'userId'],
  ])('sends nothing for %s, and says why', async (_name, input, why) => {
    const made = fakes();
    const client = await connect(['library:write'], made);
    const result = await client.callTool({ name: 'propose_changes', arguments: input });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(JSON.stringify(result.content)).toContain(why);
    expect(made.added).toEqual([]);
  });

  it('sends a proposal for a bin design of the account that the token names', async () => {
    const made = fakes();
    const client = await connect(['library:write'], made);
    const result = await client.callTool({
      name: 'propose_design_changes',
      arguments: DESIGN_CHANGES,
    });
    expect(made.reads).toEqual([['u1', DESIGN.id]]);
    expect(made.added).toEqual([
      [
        'u1',
        {
          kind: 'design',
          name: 'Screw bin',
          designId: DESIGN.id,
          summary: 'Make it wider',
          set: [{ path: 'width', value: 3 }],
          pockets: [],
        },
      ],
    ]);
    expect(result.structuredContent).toMatchObject({
      proposal: { kind: 'design', targetId: DESIGN.id, name: 'Screw bin', changes: 1 },
    });
    const said = JSON.stringify(result.content);
    expect(said).toContain('The design did not change');
    expect(said).toContain('width from 2 to 3');
  });

  it.each([
    [
      'a design that the account does not have',
      { ...DESIGN_CHANGES, designId: 'design_2_abc123' },
      'no bin design with this id',
    ],
    [
      'a value that the designer refuses',
      { ...DESIGN_CHANGES, set: [{ path: 'width', value: 9000 }] },
      'width',
    ],
    [
      'a setting that is no bin setting',
      { ...DESIGN_CHANGES, set: [{ path: 'nope', value: 1 }] },
      'nope',
    ],
    ['an input that names an account', { ...DESIGN_CHANGES, userId: 'u2' }, 'userId'],
  ])('sends no design proposal for %s, and says why', async (_name, input, why) => {
    const made = fakes();
    const client = await connect(['library:write'], made);
    const result = await client.callTool({ name: 'propose_design_changes', arguments: input });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(JSON.stringify(result.content)).toContain(why);
    expect(made.added).toEqual([]);
  });

  it('answers with an error when the store refuses or the account is down', async () => {
    const full = await (
      await connect(['library:write'], fakes({ full: true }))
    ).callTool({ name: 'propose_changes', arguments: CHANGES });
    expect(full.isError).toBe(true);
    expect(JSON.stringify(full.content)).toContain('not sent. Too many pending.');
    const down = fakes({ down: true });
    const client = await connect(['library:write'], down);
    expect((await client.callTool({ name: 'propose_changes', arguments: CHANGES })).isError).toBe(
      true
    );
    expect(down.added).toEqual([]);
    expect((await client.callTool({ name: 'list_proposals', arguments: {} })).isError).toBe(true);
  });

  it('lists the proposals of the account with the status of each', async () => {
    const made = fakes();
    const client = await connect(['library:write'], made);
    const none = await client.callTool({ name: 'list_proposals', arguments: {} });
    expect(none.structuredContent).toEqual({ proposals: [], pendingMax: 20 });
    await client.callTool({ name: 'propose_changes', arguments: CHANGES });
    made.kept[0] = { ...made.kept[0], status: 'applied', decidedAt: Date.UTC(2026, 11, 2) };
    const listed = await client.callTool({ name: 'list_proposals', arguments: {} });
    expect(listed.structuredContent).toMatchObject({
      proposals: [{ proposalId: PROPOSAL_ID, status: 'applied', decided: '2026-12-02' }],
    });
    expect(JSON.stringify(listed.content)).toContain('applied on 2026-12-02');
  });
});
