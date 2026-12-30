import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { formatProposeDesignChanges } from '@/agent/contract';
import type { ProposeDesignChangesData } from '@/agent/contract';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { binId, designId, gridUnits } from '@/core/types';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import { saveDesign, useDesignerStore } from '@/features/bin-designer';
import type { Cutout } from '@/features/bin-designer/types';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { cutoutRules } from './cutoutRules';
import { designerAdapter } from './designerAdapter';
import { DESIGN_RULES, applyDesignCall, designOwner, prepareDesignCall } from './designerChanges';
import type * as PocketFindings from './pocketFindings';

const outlines = vi.hoisted(() => ({ loaded: Promise.resolve(), release: vi.fn() }));
vi.mock('./pocketFindings', async (importOriginal) => {
  const real = await importOriginal<typeof PocketFindings>();
  return {
    ...real,
    holdPocketOutlines: async (...args: Parameters<typeof real.holdPocketOutlines>) => {
      const release = await real.holdPocketOutlines(...args);
      await outlines.loaded;
      return () => {
        outlines.release();
        release();
      };
    },
  };
});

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
    gridUnitMm: 42,
    gridUnitMmY: undefined,
    style: 'solid',
    base: { ...params().base, solid: true },
    cellMask: undefined,
    cutouts,
  });
  useDesignerStore.setState({ history: { past: [], future: [] } });
}

const wrenches = (index: number, sizes: string[]) => ({
  path: `toolSet.${index}`,
  value: { family: 'combinationWrench', units: 'metric', sizes },
});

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
    const card = await prepared(call({ pockets: [wrenches(1, ['8', '10'])] }));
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

  it('is suggested when its card would shrink the bin, and only then', async () => {
    const { packsSmaller } = designerAdapter;
    if (packsSmaller === undefined) throw new Error('no search');
    open(4, 3, [pocket('a', 5, 5), pocket('b', 120, 80)]);
    const before = useDesignerStore.getState();
    await expect(packsSmaller()).resolves.toBe(true);
    expect(useDesignerStore.getState()).toBe(before);
    // Its own pack would grow this bin.
    open(1, 1, [pocket('a', 5, 5, 60)]);
    await expect(packsSmaller()).resolves.toBe(false);
    open(1, 1, [pocket('a', 5, 5)]);
    await expect(packsSmaller()).resolves.toBe(false);
    open(4, 3, []);
    await expect(packsSmaller()).resolves.toBe(false);
    useDesignerStore.setState({ itemKind: 'toolRack' as never });
    await expect(packsSmaller()).resolves.toBe(false);
  });

  it('is not searched for on a bin so large that the search would block the page', async () => {
    const pockets = [pocket('a', 5, 5), pocket('b', 120, 80)];
    open(32, 32, pockets);
    await expect(designerAdapter.packsSmaller?.()).resolves.toBe(true);
    open(32, 32, pockets);
    const { ui } = useDesignerStore.getState();
    useDesignerStore.setState({ ui: { ...ui, halfGridMode: true } });
    await expect(designerAdapter.packsSmaller?.()).resolves.toBe(false);
    useDesignerStore.setState({ ui });
  });

  it('is searched for once the outlines of the pockets are loaded, on the design of then', async () => {
    let load = (): void => undefined;
    outlines.loaded = new Promise((resolve) => (load = () => resolve()));
    outlines.release.mockClear();
    open(4, 3, [pocket('a', 5, 5), pocket('b', 120, 80)]);
    const found = designerAdapter.packsSmaller?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    open(1, 1, [pocket('a', 5, 5)]);
    load();
    await expect(found).resolves.toBe(false);
    expect(outlines.release).toHaveBeenCalledTimes(1);
  });

  it('is found also while the build of the bin has failed, as a later build brings no new work', async () => {
    open(4, 3, [pocket('a', 5, 5), pocket('b', 120, 80)]);
    const { generation } = useDesignerStore.getState();
    useDesignerStore.setState({
      wasmStatus: 'ready',
      generation: { ...generation, status: 'error' },
    });
    expect(designerAdapter.situation?.get()).toBe('failed');
    await expect(designerAdapter.packsSmaller?.()).resolves.toBe(true);
    useDesignerStore.setState({ generation });
  });

  it('is not suggested for a variant, whose parent sets its size', async () => {
    const parent = expectOk(
      await saveDesign({
        name: 'Parent',
        params: params(),
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    const variant = expectOk(
      await saveDesign({
        name: 'Variant',
        params: params(),
        thumbnail: null,
        exportFileNameConfig: null,
        variantOf: parent.id,
      })
    );
    open(4, 3, [pocket('a', 5, 5), pocket('b', 120, 80)]);
    useDesignerStore.setState({ currentDesignId: variant.id });
    await expect(designerAdapter.packsSmaller?.()).resolves.toBe(false);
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

  it('writes the deeper fill that a new tool set needs, as the card shows it', async () => {
    open(8, 6, []);
    useDesignerStore.getState().setParams({
      height: 2,
      cutoutConfig: { ...params().cutoutConfig, fillReference: 'floor', topOffset: 0 },
    });
    const card = await prepared(call({ pockets: [wrenches(1, ['8', '19'])] }));
    expect(card.settled).toBeUndefined();
    const rows = (card.data as DesignCallData).changes;
    const height = rows.find(({ path }) => path === 'height')?.to;
    expect(height).toBeGreaterThan(2);
    const result = await apply(card);
    expect(result).toMatchObject({ outcome: 'applied' });
    expect(params().height).toBe(height);
    expect(params().cutoutConfig.topOffset).toBe(0);
    expect(result).toMatchObject({ alsoChanged: [{ path: 'height', from: 2, to: height }] });
  });

  it('takes as many pocket changes and settings beside the pack as without it', async () => {
    open(4, 3, [pocket('a', 5, 5), pocket('b', 120, 80)]);
    const moves = Array.from({ length: 40 }, (_, index) => ({ path: 'a.x', value: 5 + index }));
    const moved = await prepared(call({ pockets: moves }));
    expect(moved.settled).toBeUndefined();
    expect(sizeRows(moved)).toEqual([
      ['width', 4, 1],
      ['depth', 3, 2],
    ]);

    const heights = Array.from({ length: 40 }, (_, index) => ({
      path: 'height',
      value: index % 2 === 0 ? 7 : 8,
    }));
    const sized = await prepared(call({ set: heights }));
    expect(sized.settled).toBeUndefined();
    expect(sizeRows(sized)).toEqual([
      ['width', 4, 1],
      ['depth', 3, 2],
    ]);
  });

  it('makes room for each of several tool sets', async () => {
    open(1, 1, []);
    const card = await prepared(
      call({
        pockets: [
          wrenches(1, ['8']),
          wrenches(2, ['10', '11']),
          wrenches(3, ['12', '13', '14']),
          wrenches(4, ['15', '16', '17', '18']),
          wrenches(5, ['19', '21', '22', '24']),
        ],
      })
    );
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({ outcome: 'applied' });
    expect(pastFloor()).toEqual([]);
    // Each set alone goes beside the last one, which makes a row over 24 units long.
    expect(Math.max(params().width, params().depth)).toBeLessThanOrEqual(12);
  });

  it('packs two new tool sets into the bin that holds them, and not beside each other', async () => {
    open(1, 1, []);
    const card = await prepared(call({ pockets: [wrenches(1, ['8']), wrenches(2, ['10', '11'])] }));
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({ outcome: 'applied' });
    expect(params()).toMatchObject({ width: 5, depth: 2 });
    expect(pastFloor()).toEqual([]);
  });

  it('grows a narrow bin whose pockets would make a column longer than any bin', async () => {
    open(
      1,
      1,
      Array.from({ length: 60 }, (_, index) => pocket(`p${index}`, 2, 2, 36))
    );
    const card = await prepared(call());
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({ outcome: 'applied' });
    expect(Math.max(params().width, params().depth)).toBeLessThanOrEqual(12);
    expect(pastFloor()).toEqual([]);
  });

  it('grows for one long tool, and for a group as long as one', async () => {
    open(1, 1, [{ ...pocket('level', 2, 2), width: 610, depth: 8 }]);
    expect(await apply(await prepared(call()))).toMatchObject({ outcome: 'applied' });
    expect(params()).toMatchObject({ width: 15, depth: 1 });

    const ends = [pocket('left', 2, 2, 8), pocket('right', 602, 2, 8)];
    open(
      1,
      1,
      ends.map((end) => ({ ...end, groupId: 'g1' }))
    );
    expect(await apply(await prepared(call()))).toMatchObject({ outcome: 'applied' });
    expect(params()).toMatchObject({ width: 15, depth: 1 });

    // A container group keeps its members in place too.
    open(
      1,
      1,
      ends.map((end) => ({ ...end, parentGroups: ['box'] }))
    );
    expect(await apply(await prepared(call()))).toMatchObject({ outcome: 'applied' });
    expect(params()).toMatchObject({ width: 15, depth: 1 });
  });

  it('grows on a grid whose two pitches differ', async () => {
    open(1, 1, [{ ...pocket('pen', 2, 2), width: 20, depth: 80 }]);
    useDesignerStore.getState().setParams({ gridUnitMm: 42, gridUnitMmY: 7 });
    const card = await prepared(call({ pack: { turn: false } }));
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({ outcome: 'applied' });
    expect(params()).toMatchObject({ width: 1, depth: 13 });
    expect(pastFloor()).toEqual([]);
  });

  it('grows as far as a locked pocket stands', async () => {
    open(1, 1, [{ ...pocket('a', 200, 5), locked: true }, pocket('b', 5, 5)]);
    const card = await prepared(call());
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({ outcome: 'applied' });
    expect(params()).toMatchObject({ width: 6, depth: 1 });
    expect(pastFloor()).toEqual([]);
  });

  it('takes the next size when the smallest would come too close to a locked pocket', async () => {
    // At 2 units wide, the rounded corner of the wall leaves 0.9 mm beside the locked pocket.
    const { innerW } = cutoutInterior({ ...params(), width: 2, depth: 1 });
    const locked = { ...pocket('a', innerW - 20.5, 0.5), locked: true };
    for (const width of [4, 1]) {
      open(width, 1, [locked, pocket('b', 8, 8)]);
      const card = await prepared(call());
      expect(card.settled).toBeUndefined();
      expect(await apply(card)).toMatchObject({ outcome: 'applied' });
      expect(params()).toMatchObject({ width: 3, depth: 1 });
      expect(pastFloor()).toEqual([]);
    }
    const thin = cutoutRules(DESIGN_RULES)
      .issues(params() as unknown as Record<string, unknown>)
      .filter(({ kind }) => kind === 'wall');
    expect(thin).toEqual([]);
  });

  it('leaves no locked pocket past the floor', async () => {
    open(1, 1, [{ ...pocket('a', 50, 5), locked: true }, pocket('b', 5, 5)]);
    const card = await prepared(call());
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({ outcome: 'applied' });
    expect(pastFloor()).toEqual([]);
    expect(params().width).toBe(2);

    open(1, 1, [{ ...pocket('a', -30, 5), locked: true }, pocket('b', 5, 5)]);
    expect((await prepared(call())).settled).toMatchObject({
      outcome: 'refused',
      path: 'pack',
      reason: expect.stringMatching(/"a".*locked/),
    });

    // Many pockets past a small floor do not crowd the one that no floor holds out of the reason.
    const many = Array.from({ length: 60 }, (_, index) => pocket(`p${index}`, 5, 5, 30));
    open(1, 1, [{ ...pocket('a', -30, 5), locked: true }, ...many]);
    expect((await prepared(call())).settled).toMatchObject({
      reason: expect.stringMatching(/^The pack leaves "a" past the floor.*locked/),
    });
  });
});
