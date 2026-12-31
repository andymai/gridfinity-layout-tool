import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

vi.mock('@/shared/analytics/posthog', () => ({
  trackDesignCreated: () => {},
  trackEvent: () => {},
}));
import { commandBus, createCommand } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { err, validationCollision } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import {
  listDesigns,
  loadDesign,
  loadRegistry,
  registerDesign,
  saveDesign,
  subscribeToRegistry,
} from '@/features/bin-designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { closeDesignerDb } from '@/features/bin-designer/storage/designerDb';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { noteLentMargin } from '@/shared/utils/marginLedger';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { buildSteppedStack } from './buildSteppedStack';
import { useDesignMargins } from './useDesignMargins';

const HERE = layoutId('here');

const LOW: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 3,
  height: 3,
  base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
  lowFront: { side: 'front', heightMm: 10, angleDeg: 60 },
};

const PLATE: NonNullable<Layout['baseplateParams']> = {
  magnetHoles: false,
  magnetDiameter: mm(6),
  magnetDepth: mm(2),
  paddingLeft: mm(0),
  paddingRight: mm(0),
  paddingFront: mm(0),
  paddingBack: mm(0),
};

async function design(params: BinParams = LOW, name = 'Screws'): Promise<SavedDesign> {
  const saved = expectOk(
    await saveDesign({ name, params, thumbnail: null, exportFileNameConfig: null })
  );
  registerDesign(saved);
  return saved;
}

const lowBin = (linked: SavedDesign, over: Partial<Bin> = {}): Bin =>
  createTestBin({
    id: binId('low'),
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(2),
    depth: gridUnits(3),
    height: heightUnits(3),
    linkedDesignId: linked.id,
    ...over,
  });

function open(bins: Bin[], over: Partial<Layout> = {}): void {
  act(() =>
    useLayoutStore.getState().importLayout(
      createTestLayout({
        drawer: { width: gridUnits(8), depth: gridUnits(4), height: heightUnits(20) },
        bins,
        ...over,
      }),
      HERE,
      'init'
    )
  );
}

function build(count = 3, id = 'low'): ReturnType<typeof buildSteppedStack> {
  const { addBin, addLayer, deleteLayer } = createCqrsMutations(commandBus);
  return act(() =>
    buildSteppedStack({
      binId: binId(id),
      count,
      nameOf: (name, tier) => `${name}, tier ${String(tier)}`,
      addBin,
      addLayer,
      deleteLayer,
    })
  );
}

const layoutNow = (): Layout => useLayoutStore.getState().layout;
const names = async (): Promise<string[]> =>
  expectOk(await listDesigns())
    .map(({ name }) => name)
    .sort();

const deleteDb = (name: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error(`could not delete ${name}`));
  });

beforeEach(async () => {
  resetAllStores();
  useLibraryStore.setState((state) => ({ library: { ...state.library, entries: [] } }));
  localStorage.clear();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  closeDesignerDb();
  await deleteDb('gridfinity-designer-v1');
  registerLinkedSlantResolver((id) => loadRegistry().find((ref) => ref.id === id));
});
afterEach(() => registerLinkedSlantResolver(null));

describe('buildSteppedStack', () => {
  it('puts a shorter bin with its own design on each layer above', async () => {
    open([lowBin(await design())]);
    const placed = await build();
    expect(placed).toHaveLength(2);

    const { bins, layers } = layoutNow();
    expect(layers).toHaveLength(3);
    expect(bins.map((b) => [layers.findIndex((l) => l.id === b.layerId), b.y, b.depth])).toEqual([
      [0, 0, 3],
      [1, 1, 2],
      [2, 2, 1],
    ]);
    for (const bin of bins) {
      if (bin.linkedDesignId === undefined) throw new Error('expected a linked bin');
      const { params } = expectOk(await loadDesign(bin.linkedDesignId));
      expect(params).toMatchObject({
        width: bin.width,
        depth: bin.depth,
        height: bin.height,
        lowFront: LOW.lowFront,
      });
    }
    expect(await names()).toEqual(['Screws', 'Screws, tier 2', 'Screws, tier 3']);
  });

  it('takes the bins and the new layers back with one undo', async () => {
    open([lowBin(await design())]);
    await build();
    act(() => useHistoryStore.getState().undo());
    expect(layoutNow().bins.map(({ id }) => id)).toEqual(['low']);
    expect(layoutNow().layers).toHaveLength(1);
  });

  it('links a second stack to the designs of the first', async () => {
    const low = await design();
    open([lowBin(low), lowBin(low, { id: binId('beside'), x: gridUnits(3) })]);
    await build();
    await build(3, 'beside');
    expect(await names()).toHaveLength(3);
    const linked = layoutNow().bins.map(({ linkedDesignId }) => linkedDesignId);
    expect(new Set(linked).size).toBe(3);
    expect(layoutNow().layers).toHaveLength(3);
  });

  it('makes a new tier when the design of the first stack changed', async () => {
    const low = await design();
    open([lowBin(low), lowBin(low, { id: binId('beside'), x: gridUnits(3) })]);
    await build(2);
    const edited = { ...LOW, wallThickness: 2 };
    registerDesign(
      expectOk(
        await saveDesign({ ...low, params: edited, thumbnail: null, exportFileNameConfig: null })
      )
    );
    await build(2, 'beside');
    expect(await names()).toEqual(['Screws', 'Screws, tier 2', 'Screws, tier 2 2']);
  });

  it('builds nothing and keeps no design when the drawer is too low for the stack', async () => {
    open([lowBin(await design())], {
      drawer: { width: gridUnits(8), depth: gridUnits(4), height: heightUnits(7) },
    });
    expect(await build(3)).toBeNull();
    expect(layoutNow().bins).toHaveLength(1);
    expect(await names()).toEqual(['Screws']);
  });

  it('reports the bins that it placed and keeps only their designs when one is refused', async () => {
    open([lowBin(await design())]);
    const { addBin, addLayer, deleteLayer } = createCqrsMutations(commandBus);
    let asked = 0;
    const placed = await act(() =>
      buildSteppedStack({
        binId: binId('low'),
        count: 3,
        nameOf: (name, tier) => `${name}, tier ${String(tier)}`,
        addBin: (bin) => (++asked === 1 ? addBin(bin) : err(validationCollision())),
        addLayer,
        deleteLayer,
      })
    );
    expect(placed).toHaveLength(1);
    expect(layoutNow().bins).toHaveLength(2);
    expect(layoutNow().layers).toHaveLength(2);
    expect(await names()).toEqual(['Screws', 'Screws, tier 2']);
  });

  it('keeps no design when the bin goes while the designs are saved', async () => {
    const low = await design();
    open([lowBin(low)]);
    const stop = subscribeToRegistry(() => {
      stop();
      commandBus.dispatch(createCommand('bin.delete', { id: binId('low') }));
    });
    expect(await build()).toBeNull();
    expect(layoutNow().bins).toHaveLength(0);
    expect(await names()).toEqual(['Screws']);
  });

  it('links a second stack to the designs of the first in the drawer margin too', async () => {
    const low = await design();
    const bin = lowBin(low, { extendToMargin: false });
    open([bin, { ...bin, id: binId('beside'), x: gridUnits(3) }], {
      drawer: { width: gridUnits(8), depth: gridUnits(3), height: heightUnits(20) },
      baseplateParams: { ...PLATE, paddingBack: mm(5) },
    });
    renderHook(() => useDesignMargins());
    act(() => {
      for (const id of ['low', 'beside']) {
        commandBus.dispatch(
          createCommand('bin.update', { id: binId(id), updates: { extendToMargin: true } })
        );
      }
    });
    const backOf = async (index: number): Promise<number | undefined> => {
      const id = layoutNow().bins.at(index)?.linkedDesignId;
      if (id === undefined) throw new Error('expected a linked bin');
      return expectOk(await loadDesign(id)).params?.overhang?.back;
    };
    await waitFor(async () => expect(await backOf(0)).toBe(5));
    await build(2);
    await waitFor(async () => expect(await backOf(-1)).toBe(5));
    await build(2, 'beside');
    expect(await names()).toEqual(['Screws', 'Screws, tier 2']);
  });

  it('makes a new tier when someone edited the margin of the first one', async () => {
    const low = await design();
    const bin = lowBin(low, { extendToMargin: false });
    open([bin, { ...bin, id: binId('beside'), x: gridUnits(3) }]);
    await build(2);
    const tier = expectOk(await listDesigns()).find(({ name }) => name === 'Screws, tier 2');
    if (!tier?.params?.overhang) throw new Error('expected a tier with an overhang');
    const { overhang } = tier.params;
    noteLentMargin(tier.id, { written: { ...overhang, back: 5 }, previous: overhang });
    const store = async (back: number): Promise<void> => {
      const params = { ...tier.params, overhang: { ...overhang, back } } as BinParams;
      expectOk(await saveDesign({ ...tier, params, thumbnail: null, exportFileNameConfig: null }));
    };
    await store(8);
    await build(2, 'beside');
    expect(await names()).toEqual(['Screws', 'Screws, tier 2', 'Screws, tier 2 2']);
  });

  it('gives each tier the drawer margin on the sides that it still touches', async () => {
    open([lowBin(await design(), { extendToMargin: false })], {
      baseplateParams: { ...PLATE, paddingLeft: mm(8), paddingFront: mm(5) },
    });
    renderHook(() => useDesignMargins());
    act(() => {
      commandBus.dispatch(
        createCommand('bin.update', { id: binId('low'), updates: { extendToMargin: true } })
      );
    });
    const reachOf = async (bin: Bin | undefined): Promise<(number | undefined)[]> => {
      if (bin?.linkedDesignId === undefined) throw new Error('expected a linked bin');
      const overhang = expectOk(await loadDesign(bin.linkedDesignId)).params?.overhang;
      return [overhang?.left, overhang?.front];
    };
    await waitFor(async () => expect(await reachOf(layoutNow().bins[0])).toEqual([8, 5]));
    await build(2);
    await waitFor(async () => expect(await reachOf(layoutNow().bins[1])).toEqual([8, 0]));
    expect(await reachOf(layoutNow().bins[0])).toEqual([8, 5]);
  });
});
