import { beforeEach, describe, expect, it } from 'vitest';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { formatProposeDesignChanges } from '@/agent/contract';
import type { ProposeDesignChangesData } from '@/agent/contract';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { binId, designId, gridUnits } from '@/core/types';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import { useDesignerStore } from '@/features/bin-designer';
import type { Cutout } from '@/features/bin-designer/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { cutoutRules } from './cutoutRules';
import { DESIGN_RULES, applyDesignCall, designOwner, prepareDesignCall } from './designerChanges';

let seq = 0;
const call = (extra: object = {}): BrowserCall => ({
  id: `toolu_pack_${++seq}`,
  name: 'propose_design_changes',
  input: { summary: 'Pack the pockets', target: 'open', set: [], pack: {}, ...extra },
});

async function prepared(browser: BrowserCall): Promise<PreparedCall> {
  const result = await prepareDesignCall(browser);
  if (result === null) throw new Error('not a design call');
  return result;
}

const apply = (card: PreparedCall): Promise<ProposeDesignChangesData> =>
  applyDesignCall(card, createCqrsMutations(commandBus));

const params = () => useDesignerStore.getState().params;
const pocket = (id: string, x: number, y: number, size = 20): Cutout => ({
  id,
  shape: 'rectangle',
  x,
  y,
  width: size,
  depth: size,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
});

function open(width: number, depth: number, cutouts: Cutout[]): void {
  useDesignerStore.getState().setParams({
    width,
    depth,
    height: 6,
    style: 'solid',
    base: { ...params().base, solid: true },
    cellMask: undefined,
    cutouts,
  });
  useDesignerStore.setState({ history: { past: [], future: [] } });
}

const pastFloor = (): readonly string[] =>
  cutoutRules(DESIGN_RULES).offFloor(params() as unknown as Record<string, unknown>).ids;
const sizeRows = (card: PreparedCall) =>
  (card.data as DesignCallData).changes
    .filter(({ path }) => path === 'width' || path === 'depth')
    .map(({ path, from, to }) => [path, from, to]);

beforeEach(() => {
  resetAllStores();
  useHistoryStore.getState().clear();
  localStorage.clear();
  useDesignerStore.setState({ currentDesignId: 'd1', designName: 'Sockets', itemKind: 'bin' });
});

describe('a design change that packs the pockets', () => {
  it('shrinks the bin and packs its pockets in one card, one Apply and one Undo', async () => {
    const before = [pocket('a', 5, 5), pocket('b', 120, 80)];
    open(4, 3, before);
    const card = await prepared(call());
    expect(card.settled).toBeUndefined();
    expect(sizeRows(card)).toEqual([
      ['width', 4, 1],
      ['depth', 3, 2],
    ]);

    const result = await apply(card);
    expect(result).toMatchObject({
      outcome: 'applied',
      packed: { from: { width: 4, depth: 3 }, to: { width: 1, depth: 2 } },
      pockets: { added: 0, removed: 0 },
    });
    expect(formatProposeDesignChanges(result, 'Pack the pockets')).toContain(
      'the bin went from 4 x 3 to 1 x 2 grid units'
    );
    expect(params()).toMatchObject({ width: 1, depth: 2 });
    expect(pastFloor()).toEqual([]);
    expect(useDesignerStore.getState().history.past).toHaveLength(1);

    designOwner.undo(card.id);
    expect(params()).toMatchObject({ width: 4, depth: 3 });
    expect(params().cutouts.map(({ x, y }) => [x, y])).toEqual([
      [5, 5],
      [120, 80],
    ]);
  });

  it('grows the bin when its floor is too small, to a compact size and not to one long row', async () => {
    open(
      1,
      1,
      Array.from({ length: 9 }, (_, index) => pocket(`p${index}`, 2 + index, 2, 24))
    );
    const card = await prepared(call());
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({ outcome: 'applied' });
    expect(params()).toMatchObject({ width: 2, depth: 2 });
    expect(pastFloor()).toEqual([]);
    expect(
      cutoutRules(DESIGN_RULES).issues(params() as unknown as Record<string, unknown>)
    ).toEqual([]);
  });

  it('packs the pockets that the same card adds', async () => {
    open(1, 1, [pocket('a', 5, 5)]);
    const tape = { shape: 'circle', x: 10, y: 10, width: 66, depth: 66, cutDepth: 12 };
    const card = await prepared(call({ pockets: [{ path: 'new.1', value: tape }] }));
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({ outcome: 'applied', pockets: { added: 1 } });
    expect(params().cutouts).toHaveLength(2);
    expect(params().width * params().depth).toBeGreaterThan(1);
    expect(pastFloor()).toEqual([]);
  });

  it('packs a tool set that the same card adds, whose finger channel cuts through its pockets', async () => {
    open(8, 6, []);
    const wrenches = {
      path: 'toolSet.1',
      value: { family: 'combinationWrench', units: 'metric', sizes: ['8', '10'] },
    };
    const card = await prepared(call({ pockets: [wrenches] }));
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({ outcome: 'applied' });
    expect(params().width * params().depth).toBeLessThan(48);
    expect(pastFloor()).toEqual([]);

    const again = await prepared(call());
    expect(again.settled).toMatchObject({
      outcome: 'refused',
      path: 'pack',
      reason: expect.stringContaining('already the smallest'),
    });
  });

  it('shows no card for a bin that is the smallest already', async () => {
    open(1, 1, [pocket('a', 5, 5)]);
    const card = await prepared(call());
    expect(card.settled).toMatchObject({
      outcome: 'refused',
      path: 'pack',
      reason: expect.stringContaining('already the smallest'),
    });
  });

  it('refuses a bin with no pockets, a size beside the pack and a custom footprint', async () => {
    open(2, 2, []);
    expect((await prepared(call())).settled).toMatchObject({
      path: 'pack',
      reason: expect.stringContaining('no pockets'),
    });
    open(2, 2, [pocket('a', 5, 5)]);
    expect((await prepared(call({ set: [{ path: 'width', value: 3 }] }))).settled).toMatchObject({
      path: 'width',
      reason: expect.stringContaining('pack'),
    });
    useDesignerStore.getState().setParams({ cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] } });
    expect((await prepared(call())).settled).toMatchObject({
      path: 'pack',
      reason: expect.stringContaining('custom footprint'),
    });
  });

  it('packs a copy and leaves the open design as it is', async () => {
    open(4, 3, [pocket('a', 5, 5), pocket('b', 120, 80)]);
    const card = await prepared(call({ target: 'copy', name: 'Small sockets' }));
    expect(card.settled).toBeUndefined();
    expect(sizeRows(card)).toEqual([
      ['width', 4, 1],
      ['depth', 3, 2],
    ]);
  });

  it('counts the linked bins that resize with the design', async () => {
    open(4, 3, [pocket('a', 5, 5), pocket('b', 120, 80)]);
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [
          createTestBin({
            id: binId('placed'),
            width: gridUnits(4),
            depth: gridUnits(3),
            linkedDesignId: designId('d1'),
          }),
        ],
      }),
    });
    const card = await prepared(call());
    expect((card.data as DesignCallData).plan).toMatchObject({ resize: 1 });
    expect(await apply(card)).toMatchObject({ resized: 1 });
    expect(useLayoutStore.getState().layout.bins[0]).toMatchObject({ width: gridUnits(1) });
  });

  it('refuses at Apply when an edit since the card changed the size that it showed', async () => {
    open(4, 3, [pocket('a', 5, 5), pocket('b', 120, 80)]);
    const card = await prepared(call());
    useDesignerStore.getState().setParams({ cutouts: [pocket('a', 5, 5)] });
    expect(await apply(card)).toMatchObject({ outcome: 'refused' });
    expect(params()).toMatchObject({ width: 4, depth: 3 });
  });
});
