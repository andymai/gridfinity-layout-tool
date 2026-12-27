import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { batch, commandBus, createCqrsMutations } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore, useToastStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layoutId } from '@/core/types';
import type { Bin, BinId, DesignId } from '@/core/types';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_FLOOR_PATTERN_CONFIG,
} from '@/features/bin-designer/constants';
import {
  _resetDesignSaveGate,
  settleDesignSaves,
} from '@/features/bin-designer/hooks/designSaveGate';
import { loadDesign, saveDesign } from '@/features/bin-designer/storage';
import {
  createVariant,
  updateDesignParams,
  updateVariantOverrides,
} from '@/features/bin-designer/storage/DesignerStorage';
import { registerDesign, useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { emitSyncEvent } from '@/shared/events/syncEventBus';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import { importedMeshDescriptor } from '@/shared/items/importedMesh/descriptor';
import type { CellMask } from '@/shared/utils/cellMask';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { useLinkingStore } from '../store';
import { useBinResizedListener } from './useBinResizedListener';
import { useDesignSavedListener } from './useDesignSavedListener';
import { useRestoredSizes } from './useRestoredSizes';

const undo = () => act(() => useHistoryStore.getState().undo());
const redo = () => act(() => useHistoryStore.getState().redo());
const steps = () => useHistoryStore.getState().past.length;
const sizes = () => useLayoutStore.getState().layout.bins.map((b) => `${b.width}x${b.depth}`);

type OnWrite = (design: SavedDesign) => SavedDesign;

/** Changes what a write of the design stores from now on, or makes it fail. The first write is 1. */
function onDesignWrite(of: DesignId, changes: Readonly<Record<number, OnWrite>>) {
  const { put } = IDBObjectStore.prototype;
  let writes = 0;
  return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
    this: IDBObjectStore,
    row: SavedDesign,
    key?: IDBValidKey
  ) {
    const change = row.id === of ? changes[(writes += 1)] : undefined;
    return put.call(this, change ? change(row) : row, key);
  });
}

function openLayoutPage(): () => void {
  return renderHook(() => {
    useDesignSavedListener();
    useBinResizedListener();
    useRestoredSizes();
  }).unmount;
}

describe('undo and redo of a linked bin resize', () => {
  let id: DesignId;
  let leave: () => void;

  const open = (params: Partial<BinParams>, bins?: readonly Partial<Bin>[]): Promise<void> =>
    openWith({ params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 3, ...params } }, bins);

  async function openWith(
    item: Omit<Parameters<typeof saveDesign>[0], 'name' | 'thumbnail' | 'exportFileNameConfig'>,
    bins: readonly Partial<Bin>[] = [{}]
  ): Promise<void> {
    const design = expectOk(
      await saveDesign({ name: 'Pens', thumbnail: null, exportFileNameConfig: null, ...item })
    );
    id = design.id;
    registerDesign(design);
    const layout = createTestLayout({
      bins: bins.map((over, i) =>
        createTestBin({
          id: binId(`bin-${i}`),
          x: gridUnits(i * 5),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          linkedDesignId: id,
          ...over,
        })
      ),
    });
    useLayoutStore.setState({
      layout: {
        ...layout,
        drawer: { ...layout.drawer, width: gridUnits(50), depth: gridUnits(8) },
      },
    });
    leave = openLayoutPage();
  }

  // A test that fails does not reach its own clean-up, and its page would answer the next one.
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  beforeEach(() => {
    resetAllStores();
    _resetDesignSaveGate();
    useHistoryStore.getState().clear();
    useLinkingStore.setState({ pendingDesignerUpdated: null, pendingSync: null });
    useDesignerStore.setState({ currentDesignId: null });
  });

  function resize(bin: BinId, to: { width?: number; depth?: number; height?: number }): void {
    const before = useLayoutStore.getState().layout.bins.find((b) => b.id === bin);
    if (!before) throw new Error('no such bin');
    const width = gridUnits(to.width ?? before.width);
    const depth = gridUnits(to.depth ?? before.depth);
    const height = heightUnits(to.height ?? before.height);
    expectOk(createCqrsMutations(commandBus).updateBin(bin, { width, depth, height }));
    emitSyncEvent({
      type: 'bin-resized',
      binId: bin,
      linkedDesignId: id,
      newDimensions: { width, depth, height },
      previousDimensions: { width: before.width, depth: before.depth, height: before.height },
    });
  }

  const stored = async (): Promise<BinParams> => {
    await settleDesignSaves();
    const { params } = expectOk(await loadDesign(id));
    if (!params) throw new Error('not a bin design');
    return params;
  };
  const FIRST = binId('bin-0');

  const KINDS = ['bin design', 'imported model'] as const;

  async function openKind(
    kind: (typeof KINDS)[number],
    bins: readonly Partial<Bin>[]
  ): Promise<void> {
    if (kind === 'bin design') return open({}, bins);
    const envelope = createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors);
    return openWith(
      {
        kind: 'importedMesh',
        envelope: { ...envelope, width: 2, depth: 2 },
        structure: { ...importedMeshDescriptor.defaults(), heightUnits: 3 },
      },
      bins
    );
  }

  const storedWidth = async (): Promise<number | undefined> => {
    await settleDesignSaves();
    const design = expectOk(await loadDesign(id));
    return design.params?.width ?? design.envelope?.width;
  };

  /** Another tab, which has a save order of its own, stores `edit` right after the next read of a design. */
  function editAfterNextRead(edit: OnWrite) {
    const { get } = IDBObjectStore.prototype;
    return vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementationOnce(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange
    ) {
      const request = get.call(this, key);
      request.addEventListener('success', () => {
        const row = structuredClone(request.result as SavedDesign);
        const store = request.transaction?.db
          .transaction(this.name, 'readwrite')
          .objectStore(this.name);
        store?.put({ ...edit(row), updatedAt: new Date(Date.now() + 1000).toISOString() });
      });
      return request;
    });
  }

  it('takes the design with the bin, and keeps both after a visit to the designer', async () => {
    await open({});
    resize(FIRST, { width: 3 });
    expect((await stored()).width).toBe(3);

    undo();
    expect((await stored()).width).toBe(2);
    leave();
    leave = openLayoutPage();
    expect(sizes()).toEqual(['2x2']);

    redo();
    expect((await stored()).width).toBe(3);
    leave();
    leave = openLayoutPage();
    expect(sizes()).toEqual(['3x2']);
    leave();
  });

  it('takes back the resize and its other bins as one step', async () => {
    await open({}, [{}, {}]);
    resize(FIRST, { width: 3 });
    await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2']));
    expect(steps()).toBe(1);

    undo();
    expect(sizes()).toEqual(['2x2', '2x2']);
    expect((await stored()).width).toBe(2);
    redo();
    expect(sizes()).toEqual(['3x2', '3x2']);
    expect((await stored()).width).toBe(3);
    expect(sizes()).toEqual(['3x2', '3x2']);
    leave();
  });

  it('brings back a custom shape that the smaller size cut off', async () => {
    const cells = Array.from({ length: 6 * 4 }, (_, i) => (i % 6 >= 4 && i >= 12 ? 0 : 1));
    const cellMask = { cols: 6, rows: 4, cells } as unknown as CellMask;
    await open({ width: 3, cellMask }, [{ width: gridUnits(3) }]);
    const before = await stored();
    resize(FIRST, { width: 2 });
    expect((await stored()).cellMask).toBeUndefined();

    undo();
    expect(await stored()).toEqual(before);
    leave();
  });

  it('leaves a move before it alone when it takes back a new shape', async () => {
    await open({});
    expectOk(createCqrsMutations(commandBus).updateBin(FIRST, { x: gridUnits(3) }));
    const cells = Array.from({ length: 4 * 4 }, (_, i) => (i % 4 >= 2 && i >= 8 ? 0 : 1));
    const cellMask = { cols: 4, rows: 4, cells } as unknown as CellMask;
    const design = expectOk(await loadDesign(id));
    act(() =>
      registerDesign({ ...design, params: { ...DEFAULT_BIN_PARAMS, ...design.params, cellMask } })
    );
    const bin = () => useLayoutStore.getState().layout.bins[0];
    await waitFor(() => expect(bin().cellMask).toEqual(cellMask));

    undo();

    expect(bin().cellMask).toBeUndefined();
    expect(bin().x).toBe(3);
    leave();
  });

  it('makes a shape from another device a step of its own, also at the size of an old resize', async () => {
    await open({});
    resize(FIRST, { width: 3 });
    const params = await stored();
    const design = expectOk(await loadDesign(id));
    act(() => registerDesign({ ...design, params: { ...params, width: 4 } }));
    const cellMask = lShape(6, 4);
    act(() => registerDesign({ ...design, params: { ...params, cellMask } }));
    const bin = () => useLayoutStore.getState().layout.bins[0];
    await waitFor(() => expect(bin().cellMask).toEqual(cellMask));

    undo();
    expect(bin().cellMask).toBeUndefined();
    expect(sizes()).toEqual(['3x2']);
    leave();
  });

  it('leaves an unrelated move alone when a design grows under a bin of that size', async () => {
    await open({}, [{}]);
    act(() => {
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({
        layout: { ...layout, bins: [{ ...layout.bins[0], width: gridUnits(3) }] },
      });
    });
    expectOk(createCqrsMutations(commandBus).updateBin(FIRST, { x: gridUnits(3) }));
    const cellMask = lShape(6, 4);
    const design = expectOk(await loadDesign(id));
    act(() =>
      registerDesign({
        ...design,
        params: { ...DEFAULT_BIN_PARAMS, ...design.params, width: 3, cellMask },
      })
    );
    const bin = () => useLayoutStore.getState().layout.bins[0];
    await waitFor(() => expect(bin().cellMask).toEqual(cellMask));

    undo();
    expect(bin().cellMask).toBeUndefined();
    expect(bin().x).toBe(3);
    leave();
  });

  it('keeps an edit of the design made since the resize', async () => {
    await open({});
    resize(FIRST, { width: 3 });
    expectOk(await updateDesignParams(id, { ...(await stored()), wallThickness: 2.4 }));

    undo();
    expect(await stored()).toMatchObject({ width: 2, wallThickness: 2.4 });
    leave();
  });

  it.each(KINDS)('keeps the depth that a %s got in the designer since the resize', async (kind) => {
    await openKind(kind, [{}]);
    const footprint = async (): Promise<string> => {
      const width = await storedWidth();
      const { params, envelope } = expectOk(await loadDesign(id));
      return `${width}x${params?.depth ?? envelope?.depth}`;
    };
    resize(FIRST, { width: 3 });
    expect(await footprint()).toBe('3x2');
    leave();
    const { params, envelope, ...design } = expectOk(await loadDesign(id));
    const edited = expectOk(
      await saveDesign({
        ...design,
        ...(params ? { params: { ...params, depth: 4 } } : {}),
        ...(envelope ? { envelope: { ...envelope, depth: 4 } } : {}),
      })
    );
    registerDesign(edited);
    leave = openLayoutPage();
    expect(sizes()).toEqual(['3x4']);

    undo();
    undo();
    expect(sizes()).toEqual(['2x2']);
    await waitFor(async () => expect(await footprint()).toBe('2x4'));

    redo();
    redo();
    expect(sizes()).toEqual(['3x4']);
    await waitFor(async () => expect(await footprint()).toBe('3x4'));
    leave();
  });

  it('ends on the old size when the undo comes before the design is stored', async () => {
    await open({}, [{}, {}]);
    resize(FIRST, { width: 3 });
    undo();
    expect((await stored()).width).toBe(2);
    await waitFor(() => expect(sizes()).toEqual(['2x2', '2x2']));
    leave();
  });

  it.each(KINDS)(
    'has the other bins in the redo of a resized %s that was undone before it was stored',
    async (kind) => {
      await openKind(kind, [{}, {}]);
      resize(FIRST, { width: 3 });
      undo();
      await new Promise((done) => setTimeout(done, 20));
      expect(await storedWidth()).toBe(2);
      expect(sizes()).toEqual(['2x2', '2x2']);

      redo();
      await waitFor(async () => expect(await storedWidth()).toBe(3));
      expect(sizes()).toEqual(['3x2', '3x2']);
      leave();
    }
  );

  it('takes the design back when a resize of another design follows the undo before it is stored', async () => {
    await open({}, [{}, {}]);
    const other = expectOk(
      await saveDesign({
        name: 'Clips',
        thumbnail: null,
        exportFileNameConfig: null,
        params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 3 },
      })
    );
    registerDesign(other);
    act(() => {
      const { layout } = useLayoutStore.getState();
      const [first, second] = layout.bins;
      useLayoutStore.setState({
        layout: { ...layout, bins: [first, { ...second, linkedDesignId: other.id }] },
      });
    });
    resize(FIRST, { width: 3 });
    undo();
    const pens = id;
    id = other.id;
    resize(binId('bin-1'), { width: 4 });
    expect((await stored()).width).toBe(4);
    id = pens;
    expect((await stored()).width).toBe(2);
    expect(sizes()).toEqual(['2x2', '4x2']);
    leave();
  });

  it('is a step of its own in a layout that was opened before the design is stored', async () => {
    await open({}, [{}, {}]);
    resize(FIRST, { width: 3 });
    act(() => {
      const { layout } = useLayoutStore.getState();
      const bins = [{ ...layout.bins[1], id: binId('bin-9') }];
      useLayoutStore.getState().importLayout({ ...layout, bins }, layoutId('other'), 'init');
      useHistoryStore.getState().clear();
    });
    expect((await stored()).width).toBe(3);
    await waitFor(() => expect(sizes()).toEqual(['3x2']));
    expect(steps()).toBe(1);

    undo();
    expect(sizes()).toEqual(['2x2']);
    leave();
  });

  describe('in a copy of the layout that opens before the design is stored', () => {
    /** A copy keeps the ids of the bins. */
    const openCopy = (change: (bin: Bin) => Bin = (bin) => bin): void =>
      act(() => {
        const { layout, importLayout } = useLayoutStore.getState();
        importLayout({ ...layout, bins: layout.bins.map(change) }, layoutId('copy'), 'init');
        useHistoryStore.getState().clear();
      });
    const wide = (bin: Bin): Bin => ({ ...bin, width: gridUnits(3) });

    it.each(KINDS)('follows an undone resize of a %s as a step of its own', async (kind) => {
      await openKind(kind, [{}, {}]);
      resize(FIRST, { width: 3 });
      await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2']));
      expect(await storedWidth()).toBe(3);
      undo();
      openCopy(wide);

      await waitFor(() => expect(sizes()).toEqual(['2x2', '2x2']));
      expect(await storedWidth()).toBe(2);
      expect(steps()).toBe(1);
      undo();
      expect(sizes()).toEqual(['3x2', '3x2']);
      leave();
    });

    it.each(KINDS)(
      'follows a %s that was undone before it was stored in one step',
      async (kind) => {
        await openKind(kind, [{}, {}]);
        resize(FIRST, { width: 3 });
        undo();
        openCopy((bin) => (bin.id === FIRST ? wide(bin) : bin));

        await waitFor(() => expect(sizes()).toEqual(['2x2', '2x2']));
        expect(await storedWidth()).toBe(2);
        expect(steps()).toBe(1);
        undo();
        expect(sizes()).toEqual(['3x2', '2x2']);
        leave();
      }
    );

    it('follows a resize, also its own bin of that id', async () => {
      await open({}, [{}, {}]);
      resize(FIRST, { width: 3 });
      openCopy((bin) => ({ ...bin, width: gridUnits(2) }));

      expect((await stored()).width).toBe(3);
      await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2']));
      leave();
    });

    it('brings the bins of a variant along with an undo', async () => {
      await open({}, [{}, {}]);
      const variant = expectOk(await createVariant(id, 'Pens, tall', {}));
      registerDesign(variant);
      act(() => {
        const { layout } = useLayoutStore.getState();
        const [first, second] = layout.bins;
        useLayoutStore.setState({
          layout: { ...layout, bins: [first, { ...second, linkedDesignId: variant.id }] },
        });
      });
      resize(FIRST, { width: 3 });
      await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2']));
      await stored();
      undo();
      openCopy(wide);

      expect((await stored()).width).toBe(2);
      await waitFor(() => expect(sizes()).toEqual(['2x2', '2x2']));
      leave();
    });

    it('keeps its own steps when the design refuses the undo', async () => {
      const long = gridUnits(17);
      await open({ width: 17 }, [{ width: long }]);
      resize(FIRST, { width: 4 });
      const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
      expectOk(await updateDesignParams(id, { ...(await stored()), floorPattern }));
      undo();
      openCopy();
      expectOk(createCqrsMutations(commandBus).updateBin(FIRST, { y: gridUnits(3) }));

      expect((await stored()).width).toBe(4);
      await waitFor(() => expect(sizes()).toEqual(['4x2']));
      expect(steps()).toBe(2);
      undo();
      expect(sizes()).toEqual(['17x2']);
      leave();
    });
  });

  it.each(KINDS)(
    'has the other bins at each size of a %s when a resize follows before the one before is stored',
    async (kind) => {
      await openKind(kind, [{}, {}]);
      resize(FIRST, { width: 3 });
      resize(FIRST, { width: 4 });
      await waitFor(() => expect(sizes()).toEqual(['4x2', '4x2']));

      undo();
      await waitFor(async () => expect(await storedWidth()).toBe(3));
      expect(sizes()).toEqual(['3x2', '3x2']);
      undo();
      await waitFor(async () => expect(await storedWidth()).toBe(2));
      expect(sizes()).toEqual(['2x2', '2x2']);
      redo();
      redo();
      await waitFor(async () => expect(await storedWidth()).toBe(4));
      expect(sizes()).toEqual(['4x2', '4x2']);
      leave();
    }
  );

  it.each(KINDS)(
    'takes the other bins of a %s along when undo and redo come before it is stored',
    async (kind) => {
      await openKind(kind, [{}, {}]);
      resize(FIRST, { width: 3 });
      undo();
      redo();
      await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2']));
      expect(await storedWidth()).toBe(3);
      expect(steps()).toBe(1);

      undo();
      expect(sizes()).toEqual(['2x2', '2x2']);
      await waitFor(async () => expect(await storedWidth()).toBe(2));
      leave();
    }
  );

  it.each(KINDS)('has the other bins at each of three quick sizes of a %s', async (kind) => {
    await openKind(kind, [{}, {}]);
    for (const width of [3, 4, 5]) resize(FIRST, { width });
    await waitFor(() => expect(sizes()).toEqual(['5x2', '5x2']));

    for (const width of [4, 3, 2]) {
      undo();
      expect(sizes()).toEqual([`${width}x2`, `${width}x2`]);
      await waitFor(async () => expect(await storedWidth()).toBe(width));
    }
    leave();
  });

  describe('of a slanted design', () => {
    afterEach(() => registerLinkedSlantResolver(null));

    it('gives the design its size back beside a bin that kept a lower one', async () => {
      const at = (y: number, height: number) => ({
        y: gridUnits(y),
        depth: gridUnits(1),
        height: heightUnits(height),
      });
      await open({ depth: 1, height: 12 }, [
        at(0, 12),
        at(0, 12),
        { ...at(2, 3), x: gridUnits(5), linkedDesignId: undefined },
      ]);
      registerLinkedSlantResolver((design) =>
        design === id
          ? {
              config: { angleDeg: 45, side: 'back', endSupport: true },
              width: 2,
              depth: 1,
              height: 6,
            }
          : undefined
      );
      act(() => {
        const { layout } = useLayoutStore.getState();
        const [first, second, behind] = layout.bins;
        const low = { ...second, height: heightUnits(6) };
        useLayoutStore.setState({ layout: { ...layout, bins: [first, low, behind] } });
      });
      expectOk(createCqrsMutations(commandBus).updateBin(FIRST, { height: heightUnits(6) }));
      emitSyncEvent({
        type: 'bin-resized',
        binId: FIRST,
        linkedDesignId: id,
        newDimensions: { width: 2, depth: 1, height: 6 },
        previousDimensions: { width: 2, depth: 1, height: 12 },
      });
      expect((await stored()).height).toBe(6);

      undo();
      expect((await stored()).height).toBe(12);
      leave();
    });
  });

  it('gives every bin the newest size when two bins are resized at once', async () => {
    await open({}, [{}, {}]);
    resize(FIRST, { width: 3 });
    resize(binId('bin-1'), { width: 4 });
    expect((await stored()).width).toBe(4);
    await waitFor(() => expect(sizes()).toEqual(['4x2', '4x2']));
    leave();
  });

  it.each(KINDS)('goes back through quick resizes of two bins of a %s in turn', async (kind) => {
    await openKind(kind, [{}, {}]);
    resize(FIRST, { width: 3 });
    resize(binId('bin-1'), { width: 4 });
    resize(FIRST, { width: 5 });
    await waitFor(() => expect(sizes()).toEqual(['5x2', '5x2']));
    expect(await storedWidth()).toBe(5);

    for (const width of [4, 3, 2]) {
      undo();
      expect(sizes()).toEqual([`${width}x2`, `${width}x2`]);
      expect(await storedWidth()).toBe(width);
    }
    leave();
  });

  it('goes back to both sizes when one bin got a width and the next one a height', async () => {
    await open({}, [{}, {}]);
    const all = () =>
      useLayoutStore.getState().layout.bins.map((b) => [b.width, b.depth, b.height]);
    resize(FIRST, { width: 3 });
    resize(binId('bin-1'), { height: 5 });
    resize(FIRST, { width: 4 });
    await waitFor(() =>
      expect(all()).toEqual([
        [4, 2, 5],
        [4, 2, 5],
      ])
    );
    expect(await stored()).toMatchObject({ width: 4, height: 5 });

    undo();
    expect(all()).toEqual([
      [3, 2, 5],
      [3, 2, 5],
    ]);
    expect(await stored()).toMatchObject({ width: 3, height: 5 });
    leave();
  });

  it.each(KINDS)('has both sides when two bins of a %s get one each at once', async (kind) => {
    await openKind(kind, [{}, {}]);
    const footprint = async (): Promise<string> => {
      await settleDesignSaves();
      const { params, envelope } = expectOk(await loadDesign(id));
      const { width, depth } = params ?? envelope ?? {};
      return `${width}x${depth}`;
    };
    resize(FIRST, { width: 3 });
    resize(binId('bin-1'), { depth: 4 });
    resize(FIRST, { width: 5 });
    await waitFor(() => expect(sizes()).toEqual(['5x4', '5x4']));
    expect(await footprint()).toBe('5x4');

    for (const size of ['3x4', '3x2', '2x2']) {
      undo();
      expect(await footprint()).toBe(size);
      expect(sizes()).toEqual([size, size]);
    }
    leave();
  });

  it.each(['a resize', 'its undo'])(
    'keeps an edit that another tab stores while the design waits for %s',
    async (during) => {
      await open({});
      if (during === 'its undo') {
        resize(FIRST, { width: 3 });
        await stored();
      }
      const edit = editAfterNextRead((design) => ({
        ...design,
        ...(design.params ? { params: { ...design.params, wallThickness: 2.4 } } : {}),
      }));
      if (during === 'its undo') undo();
      else resize(FIRST, { width: 3 });

      const width = during === 'its undo' ? 2 : 3;
      expect(await stored()).toMatchObject({ width, wallThickness: 2.4 });
      expect(sizes()).toEqual([`${width}x2`]);
      edit.mockRestore();
      leave();
    }
  );

  it('takes only the size back when a support stops fitting while the resize is stored', async () => {
    registerLinkedSlantResolver(() => ({
      config: { angleDeg: 45, side: 'back', endSupport: true },
      width: 2,
      depth: 2,
      height: 6,
    }));
    onTestFinished(() => registerLinkedSlantResolver(null));
    await open({ height: 6 }, [{ height: heightUnits(6) }, { height: heightUnits(6) }]);
    const { put } = IDBObjectStore.prototype;
    const other = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (
      this: IDBObjectStore,
      row: SavedDesign
    ) {
      const request = put.call(this, row);
      request.transaction?.addEventListener('complete', () => {
        const { layout } = useLayoutStore.getState();
        const place = { x: gridUnits(7), y: gridUnits(2), width: gridUnits(2) };
        const blocker = createTestBin({ id: binId('behind'), ...place });
        useLayoutStore.setState({ layout: { ...layout, bins: [...layout.bins, blocker] } });
        const params = { ...row.params, wallThickness: 2.4 };
        const updatedAt = new Date(Date.now() + 1000).toISOString();
        const store = this.transaction.db.transaction(this.name, 'readwrite');
        store.objectStore(this.name).put({ ...row, params, updatedAt });
      });
      return request;
    });
    resize(FIRST, { width: 3 });
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    expect(await stored()).toMatchObject({ width: 2, wallThickness: 2.4 });
    other.mockRestore();
    leave();
  });

  it('gives every bin the size that the design kept when a newer resize is refused', async () => {
    const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
    await open({ floorPattern }, [{}, { x: gridUnits(20) }, {}]);
    resize(FIRST, { width: 3 });
    resize(binId('bin-1'), { width: 17 });
    expect((await stored()).width).toBe(3);
    await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2', '3x2']));
    leave();
  });

  describe('with turned bins of the design', () => {
    const turned = { width: gridUnits(3), depth: gridUnits(2) };
    const upright = { width: gridUnits(2), depth: gridUnits(3), x: gridUnits(20) };

    it('keeps each bin turned when two are resized at once', async () => {
      await open({ depth: 3 }, [turned, upright, turned]);
      resize(FIRST, { depth: 1 });
      resize(binId('bin-1'), { depth: 4 });
      expect(await stored()).toMatchObject({ width: 1, depth: 4 });
      await waitFor(() => expect(sizes()).toEqual(['4x1', '1x4', '4x1']));
      leave();
    });

    it('keeps each bin turned at the size before one that is refused', async () => {
      const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
      await open({ depth: 3, floorPattern }, [turned, upright, turned]);
      resize(FIRST, { width: 4 });
      resize(binId('bin-1'), { width: 17 });
      expect(await stored()).toMatchObject({ width: 2, depth: 4 });
      await waitFor(() => expect(sizes()).toEqual(['4x2', '2x4', '4x2']));

      // The refused resize is the last step.
      undo();
      undo();
      expect(await stored()).toMatchObject({ width: 2, depth: 3 });
      expect(sizes()).toEqual(['3x2', '2x3', '3x2']);
      leave();
    });
  });

  it('does not ask about a size that a newer resize replaced', async () => {
    await open({}, [{}, { x: gridUnits(48) }]);
    resize(FIRST, { width: 3 });
    resize(FIRST, { width: 2 });
    expect((await stored()).width).toBe(2);
    await waitFor(() => expect(useToastStore.getState().toasts).not.toHaveLength(0));
    expect(useLinkingStore.getState().pendingSync).toBeNull();
    leave();
  });

  it('does not turn the design when it takes back the turn of a bin', async () => {
    await open({ depth: 3 }, [{ depth: gridUnits(3) }]);
    expectOk(
      createCqrsMutations(commandBus).updateBin(FIRST, { width: gridUnits(3), depth: gridUnits(2) })
    );
    undo();
    redo();
    expect(await stored()).toMatchObject({ width: 2, depth: 3 });
    leave();
  });

  it('takes an imported model with its bins, also a turned one', async () => {
    const envelope = createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors);
    await openWith(
      {
        kind: 'importedMesh',
        envelope: { ...envelope, width: 2, depth: 3 },
        structure: { ...importedMeshDescriptor.defaults(), heightUnits: 3 },
      },
      [{ width: gridUnits(3) }, { depth: gridUnits(3) }]
    );
    const footprint = async (): Promise<string> => {
      await settleDesignSaves();
      const { envelope } = expectOk(await loadDesign(id));
      return `${envelope?.width}x${envelope?.depth}`;
    };
    resize(FIRST, { width: 4 });
    await waitFor(() => expect(sizes()).toEqual(['4x2', '2x4']));
    expect(await footprint()).toBe('2x4');

    undo();
    expect(sizes()).toEqual(['3x2', '2x3']);
    await waitFor(async () => expect(await footprint()).toBe('2x3'));
    expect(sizes()).toEqual(['3x2', '2x3']);
    redo();
    await waitFor(async () => expect(await footprint()).toBe('2x4'));
    expect(sizes()).toEqual(['4x2', '2x4']);
    leave();
  });

  it('takes back a size that the designer cannot hold as one step', async () => {
    await open({ floorPattern: { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true } });
    resize(FIRST, { width: 17 });
    await stored();
    expect(sizes()).toEqual(['2x2']);
    undo();
    await stored();
    expect(sizes()).toEqual(['2x2']);
    expect(steps()).toBe(0);
    leave();
  });

  it.each([
    ['', () => undefined],
    [' and the last one is undone first', undo],
  ])('takes back two quick sizes that the designer cannot hold%s', async (_, then) => {
    await open({ floorPattern: { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true } });
    resize(FIRST, { width: 17, height: 4 });
    resize(FIRST, { width: 18, height: 5 });
    then();
    for (const step of [() => undefined, undo, undo, redo, redo]) {
      step();
      expect(await stored()).toMatchObject({ width: 2, height: 3 });
      expect(useLayoutStore.getState().layout.bins[0]).toMatchObject({ width: 2, height: 3 });
    }
    leave();
  });

  it('keeps the size when the design cannot go back to the old one, also in the steps before', async () => {
    await open({ width: 17 }, [{ width: gridUnits(17) }]);
    expectOk(createCqrsMutations(commandBus).updateBin(FIRST, { y: gridUnits(3) }));
    resize(FIRST, { width: 4 });
    const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
    expectOk(await updateDesignParams(id, { ...(await stored()), floorPattern }));

    undo();
    expect((await stored()).width).toBe(4);
    expect(sizes()).toEqual(['4x2']);
    expect(useToastStore.getState().toasts.at(-1)?.message).toContain('The bin kept its size');

    undo();
    expect((await stored()).width).toBe(4);
    expect(sizes()).toEqual(['4x2']);
    expect(useLayoutStore.getState().layout.bins[0].y).toBe(0);
    leave();
  });

  it('keeps the size in the steps of a bin that is resized before the undo is refused', async () => {
    await open({ width: 17 }, [{ width: gridUnits(17) }]);
    resize(FIRST, { width: 4 });
    const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
    expectOk(await updateDesignParams(id, { ...(await stored()), floorPattern }));
    undo();
    resize(FIRST, { width: 6 });
    expect((await stored()).width).toBe(6);
    expect(sizes()).toEqual(['6x2']);

    undo();
    expect((await stored()).width).toBe(4);
    expect(sizes()).toEqual(['4x2']);
    leave();
  });

  describe('when the design cannot go back to the old size', () => {
    const LONG = gridUnits(17);
    const other = binId('bin-1');
    const update = (bin: BinId, to: Partial<Bin>) =>
      expectOk(createCqrsMutations(commandBus).updateBin(bin, to));

    /** Undoes the resize of `bin`, once the design has a pattern that forbids its old size. */
    async function refuseUndoOf(bin: BinId, to: { width: number; depth?: number }): Promise<void> {
      resize(bin, to);
      const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
      expectOk(await updateDesignParams(id, { ...(await stored()), floorPattern }));
      undo();
      expect((await stored()).width).toBe(4);
    }

    it('keeps the size of a turned bin of it too, also in the steps before', async () => {
      await open({ width: 17 }, [
        { width: LONG },
        { x: gridUnits(20), width: gridUnits(2), depth: LONG },
      ]);
      const { layout } = useLayoutStore.getState();
      const drawer = { ...layout.drawer, depth: gridUnits(20) };
      useLayoutStore.setState({ layout: { ...layout, drawer } });
      update(FIRST, { y: gridUnits(3) });
      await refuseUndoOf(FIRST, { width: 4 });
      expect(sizes()).toEqual(['4x2', '2x4']);

      undo();
      expect(sizes()).toEqual(['4x2', '2x4']);
      leave();
    });

    it('puts back the height of the step too, and only that of its own bins', async () => {
      await open({ width: 17 }, [{ width: LONG }, { linkedDesignId: undefined, x: LONG }]);
      const size = { width: gridUnits(4), height: heightUnits(5) };
      update(FIRST, size);
      emitSyncEvent({
        type: 'bin-resized',
        binId: FIRST,
        linkedDesignId: id,
        newDimensions: { ...size, depth: 2 },
        previousDimensions: { width: 17, depth: 2, height: 3 },
      });
      const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
      expectOk(await updateDesignParams(id, { ...(await stored()), floorPattern }));

      undo();
      expect(await stored()).toMatchObject({ width: 4, height: 5 });
      const { bins } = useLayoutStore.getState().layout;
      expect(bins.map((b) => [b.width, b.height])).toEqual([
        [4, 5],
        [2, 3],
      ]);
      leave();
    });

    it('gives the kept size to a bin of it that had another one before', async () => {
      await open({ width: 17 }, [{ width: LONG }, { x: gridUnits(20), width: LONG }]);
      act(() => {
        const { layout } = useLayoutStore.getState();
        const [first, second] = layout.bins;
        useLayoutStore.setState({
          layout: { ...layout, bins: [first, { ...second, width: gridUnits(6) }] },
        });
      });
      await refuseUndoOf(FIRST, { width: 4 });
      expect(sizes()).toEqual(['4x2', '4x2']);
      leave();
    });

    it.each([
      ['turned bin', {}, ['4x2', '2x4']],
      ['handle rest', { pairRole: 'rest' as const }, ['4x2', '2x17', '4x2']],
    ])('keeps each bin of a variant as it stands, first a %s', async (_, first, after) => {
      await open({ width: 17 }, [{ width: LONG }, {}, {}]);
      const variant = expectOk(await createVariant(id, 'Pens, tall', {}));
      registerDesign(variant);
      act(() => {
        const { layout } = useLayoutStore.getState();
        const drawer = { ...layout.drawer, depth: gridUnits(20) };
        const [own, ...others] = layout.bins;
        const [one, two] = others.map((b) => ({ ...b, linkedDesignId: variant.id }));
        const across = { ...one, x: gridUnits(20), depth: LONG, ...first };
        const along = { ...two, x: gridUnits(30), width: LONG };
        const bins = [own, across, along].slice(0, after.length);
        useLayoutStore.setState({ layout: { ...layout, drawer, bins } });
      });
      await refuseUndoOf(FIRST, { width: 4 });
      await settleDesignSaves();
      expect(sizes()).toEqual(after);
      leave();
    });

    it('leaves a locked bin of it alone, also in the steps before', async () => {
      await open({ width: 17 }, [{ width: LONG }, { x: gridUnits(20), width: LONG }]);
      update(other, { locked: true });
      update(FIRST, { y: gridUnits(3) });
      await refuseUndoOf(FIRST, { width: 4 });
      expect(sizes()).toEqual(['4x2', '17x2']);

      undo();
      undo();
      expect(useLayoutStore.getState().layout.bins[1].locked).toBeFalsy();
      expect(sizes()).toEqual(['4x2', '17x2']);
      leave();
    });

    it('does not put the kept size over a bin that stood there in a step before', async () => {
      await open({ width: 17, depth: 1 }, [
        { width: LONG, depth: gridUnits(1) },
        { linkedDesignId: undefined, x: gridUnits(2), y: gridUnits(2) },
      ]);
      update(other, { x: gridUnits(30) });
      await refuseUndoOf(FIRST, { width: 4, depth: 5 });
      expect(sizes()).toEqual(['4x5', '2x2']);

      undo();
      expect(useLayoutStore.getState().layout.bins[1].x).toBe(2);
      expect(sizes()).toEqual(['17x1', '2x2']);
      leave();
    });
  });

  it('takes the design back on another undo when it could not be stored', async () => {
    await open({});
    resize(FIRST, { width: 3 });
    expect((await stored()).width).toBe(3);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    undo();
    await settleDesignSaves();
    put.mockRestore();
    expect((await stored()).width).toBe(3);

    redo();
    undo();
    expect((await stored()).width).toBe(2);
    expect(sizes()).toEqual(['2x2']);
    leave();
  });

  it('says nothing but the undo itself', async () => {
    await open({});
    resize(FIRST, { width: 3 });
    await stored();
    act(() => useToastStore.setState({ toasts: [] }));
    useDesignerStore.getState().loadDesign(expectOk(await loadDesign(id)));

    undo();
    expect((await stored()).width).toBe(2);
    expect(useDesignerStore.getState().params.width).toBe(2);
    expect(useToastStore.getState().toasts).toHaveLength(1);
    expect(useLinkingStore.getState().pendingDesignerUpdated).toBeNull();
    leave();
  });

  const lShape = (cols: number, rows: number): CellMask => {
    const cells = Array.from({ length: cols * rows }, (_, i) =>
      i % cols >= cols - 2 && i >= (cols * rows) / 2 ? 0 : 1
    );
    return { cols, rows, cells };
  };

  it('keeps the other bins in step for an edit made while the design is stored', async () => {
    await open({}, [{}, {}, { linkedDesignId: undefined }]);
    resize(FIRST, { width: 3 });
    expectOk(createCqrsMutations(commandBus).updateBin(binId('bin-2'), { label: 'Screws' }));
    await stored();
    await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2', '2x2']));

    undo();
    expect(sizes()).toEqual(['3x2', '3x2', '2x2']);
    undo();
    expect(sizes()).toEqual(['2x2', '2x2', '2x2']);
    expect((await stored()).width).toBe(2);
    redo();
    redo();
    expect((await stored()).width).toBe(3);
    expect(sizes()).toEqual(['3x2', '3x2', '2x2']);
    leave();
  });

  it('brings back the shape of the step, also when a later resize made the same size', async () => {
    await open({ width: 3, cellMask: lShape(6, 4) }, [{ width: gridUnits(3) }]);
    const before = await stored();
    expect(before.cellMask).toBeDefined();
    resize(FIRST, { width: 2 });
    await stored();
    resize(FIRST, { width: 3 });
    expect((await stored()).cellMask).toBeUndefined();

    undo();
    expect((await stored()).width).toBe(2);
    undo();
    expect(await stored()).toEqual(before);
    leave();
  });

  it('brings back the shape after an edit of another setting', async () => {
    await open({ width: 3, cellMask: lShape(6, 4) }, [{ width: gridUnits(3) }]);
    const { cellMask } = await stored();
    resize(FIRST, { width: 2 });
    expectOk(await updateDesignParams(id, { ...(await stored()), wallThickness: 2.4 }));

    undo();
    expect(await stored()).toMatchObject({ width: 3, wallThickness: 2.4, cellMask });
    leave();
  });

  it('brings the shape back into a designer that was edited while the undo was stored', async () => {
    await open({ width: 3, cellMask: lShape(6, 4) }, [{ width: gridUnits(3) }]);
    const { cellMask } = await stored();
    resize(FIRST, { width: 2 });
    await stored();
    const design = expectOk(await loadDesign(id));
    act(() => useDesignerStore.getState().loadDesign(design));

    undo();
    act(() => useDesignerStore.getState().setParams({ wallThickness: 2.4 }));
    await stored();
    expect(useDesignerStore.getState().params).toMatchObject({
      width: 3,
      wallThickness: 2.4,
      cellMask,
    });
    leave();
  });

  describe('of an imported model', () => {
    const openModel = (depth: number, bins: readonly Partial<Bin>[]): Promise<void> => {
      const envelope = createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors);
      return openWith(
        {
          kind: 'importedMesh',
          envelope: { ...envelope, width: 2, depth },
          structure: { ...importedMeshDescriptor.defaults(), heightUnits: 3 },
        },
        bins
      );
    };
    const footprint = async (): Promise<string> => {
      await settleDesignSaves();
      const { envelope } = expectOk(await loadDesign(id));
      return `${envelope?.width}x${envelope?.depth}`;
    };
    const upright = { width: gridUnits(2), depth: gridUnits(3) };
    const turned = { width: gridUnits(3), depth: gridUnits(2) };

    it.each([
      ['turned bin that became square', [turned, upright], { depth: 3 }, ['3x3', '3x3']],
      ['bin that was turned in one edit', [upright], { width: 3, depth: 2 }, ['3x2']],
    ])('gets its own size back with a %s', async (_, bins, to, after) => {
      await openModel(3, bins);
      const before = sizes();
      resize(FIRST, to);
      await waitFor(() => expect(sizes()).toEqual(after));
      const resized = await footprint();
      expect(resized).toBe(after[0]);

      undo();
      await waitFor(async () => expect(await footprint()).toBe('2x3'));
      expect(sizes()).toEqual(before);
      redo();
      await waitFor(async () => expect(await footprint()).toBe(resized));
      expect(sizes()).toEqual(after);
      leave();
    });

    it('gets its own size back when the resized bin had another one', async () => {
      await openModel(2, [{}, { x: gridUnits(20) }]);
      act(() => {
        const { layout } = useLayoutStore.getState();
        const [first, second] = layout.bins;
        useLayoutStore.setState({
          layout: { ...layout, bins: [{ ...first, width: gridUnits(4) }, second] },
        });
      });
      resize(FIRST, { depth: 3 });
      await waitFor(() => expect(sizes()).toEqual(['4x3', '4x3']));

      undo();
      await waitFor(async () => expect(await footprint()).toBe('2x2'));
      expect(sizes()).toEqual(['4x2', '2x2']);
      leave();
    });
  });

  it('leaves a bin of an imported model alone that had another size', async () => {
    const envelope = createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors);
    await openWith(
      {
        kind: 'importedMesh',
        envelope: { ...envelope, width: 2, depth: 2 },
        structure: { ...importedMeshDescriptor.defaults(), heightUnits: 3 },
      },
      [{}, {}]
    );
    // The page sizes each bin to its design when it opens, so this one changes after that.
    act(() => {
      const { layout } = useLayoutStore.getState();
      const [first, second] = layout.bins;
      useLayoutStore.setState({
        layout: { ...layout, bins: [first, { ...second, width: gridUnits(4) }] },
      });
    });
    const width = async (): Promise<number | undefined> =>
      expectOk(await loadDesign(id)).envelope?.width;
    resize(FIRST, { width: 3 });
    await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2']));

    undo();
    await waitFor(async () => expect(await width()).toBe(2));
    act(() => useToastStore.setState({ toasts: [] }));
    await new Promise((done) => setTimeout(done, 20));
    expect(sizes()).toEqual(['2x2', '4x2']);
    expect(useToastStore.getState().toasts).toHaveLength(0);
    leave();
  });

  it('leaves an imported model alone on redo when its resize was never stored', async () => {
    await openKind('imported model', [{}]);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    resize(FIRST, { width: 3 });
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    put.mockRestore();

    undo();
    redo();
    await new Promise((done) => setTimeout(done, 20));
    expect(await storedWidth()).toBe(2);
    leave();
  });

  it('goes back through each quick size of an imported model when the first one was not stored', async () => {
    await openKind('imported model', [{}, {}]);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    resize(FIRST, { width: 3 });
    resize(FIRST, { width: 4 });
    resize(FIRST, { width: 5 });
    await waitFor(async () => expect(await storedWidth()).toBe(5));
    await waitFor(() => expect(sizes()).toEqual(['5x2', '5x2']));
    expect(put.mock.results[0]?.type).toBe('throw');
    put.mockRestore();

    for (const width of [4, 3, 2]) {
      undo();
      expect(sizes()).toEqual([`${width}x2`, `${width}x2`]);
      await waitFor(async () => expect(await storedWidth()).toBe(width));
    }
    leave();
  });

  it.each(KINDS)('goes back through quick undos of different sides of a %s', async (kind) => {
    await openKind(kind, [{}]);
    for (const to of [{ depth: 3 }, { width: 3 }, { width: 4 }]) {
      resize(FIRST, to);
      await settleDesignSaves();
    }
    for (let i = 0; i < 3; i++) undo();

    expect(await storedWidth()).toBe(2);
    const { params, envelope } = expectOk(await loadDesign(id));
    expect(params?.depth ?? envelope?.depth).toBe(2);
    expect(sizes()).toEqual(['2x2']);
    leave();
  });

  describe('with an edit of an imported model from elsewhere', () => {
    const footprint = async (): Promise<string> => {
      await settleDesignSaves();
      const { envelope } = expectOk(await loadDesign(id));
      return `${envelope?.width}x${envelope?.depth}`;
    };

    it('keeps the depth that the designer got while the width was stored', async () => {
      await openKind('imported model', [{}]);
      useDesignerStore.getState().loadDesign(expectOk(await loadDesign(id)));
      resize(FIRST, { width: 3 });
      act(() => useDesignerStore.getState().updateEnvelope({ depth: 5 }));
      expect(await footprint()).toBe('3x2');
      expect(useDesignerStore.getState().envelope).toMatchObject({ width: 3, depth: 5 });
      leave();
    });

    const withDepth5: OnWrite = ({ envelope, ...design }) => ({
      ...design,
      ...(envelope ? { envelope: { ...envelope, depth: 5 } } : {}),
    });

    it('keeps the depth that was stored between a resize and its undo', async () => {
      await openKind('imported model', [{}]);
      const other = onDesignWrite(id, { 1: withDepth5 });
      resize(FIRST, { width: 3 });
      undo();
      expect(await footprint()).toBe('2x5');
      other.mockRestore();
      leave();
    });

    it('still keeps it when a redo comes while the undo is stored', async () => {
      await openKind('imported model', [{}]);
      const other = onDesignWrite(id, {
        1: withDepth5,
        2: (design) => {
          queueMicrotask(redo);
          return design;
        },
      });
      resize(FIRST, { width: 3 });
      undo();
      expect(await footprint()).toBe('3x5');
      expect(other.mock.calls.filter(([row]) => row.id === id)).toHaveLength(3);
      other.mockRestore();
      leave();
    });
  });

  it('keeps an edit of an imported model that another tab stores during a resize', async () => {
    await openKind('imported model', [{}]);
    const other = editAfterNextRead((design) => ({ ...design, name: 'Tray' }));
    resize(FIRST, { width: 3 });
    await settleDesignSaves();
    const design = expectOk(await loadDesign(id));
    expect(design.envelope?.width).toBe(3);
    expect(design.name).toBe('Tray');
    other.mockRestore();
    leave();
  });

  describe('with a depth of an imported model that was stored but did not reach its bins', () => {
    const storeDepth5 = async (): Promise<void> => {
      const design = expectOk(await loadDesign(id));
      if (!design.envelope) throw new Error('not an imported model');
      expectOk(await saveDesign({ ...design, envelope: { ...design.envelope, depth: 5 } }));
    };
    const footprint = async (): Promise<string> => {
      await settleDesignSaves();
      const { envelope } = expectOk(await loadDesign(id));
      return `${envelope?.width}x${envelope?.depth}`;
    };

    it('keeps it in a resize of the other side, and in its undo', async () => {
      await openKind('imported model', [{}]);
      await storeDepth5();
      resize(FIRST, { width: 3 });
      expect(await footprint()).toBe('3x5');
      expect(sizes()).toEqual(['3x5']);
      undo();
      expect(await footprint()).toBe('2x5');
      leave();
    });

    it('gives a turned bin the new side across, and keeps it too', async () => {
      const envelope = createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors);
      await openWith(
        {
          kind: 'importedMesh',
          envelope: { ...envelope, width: 2, depth: 3 },
          structure: { ...importedMeshDescriptor.defaults(), heightUnits: 3 },
        },
        [{ width: gridUnits(3), depth: gridUnits(2) }]
      );
      await storeDepth5();
      resize(FIRST, { depth: 4 });
      expect(await footprint()).toBe('4x5');
      expect(sizes()).toEqual(['5x4']);
      leave();
    });

    it('keeps two turned bins turned when each gets another side at once', async () => {
      const turned = { width: gridUnits(3), depth: gridUnits(2) };
      const envelope = createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors);
      await openWith(
        {
          kind: 'importedMesh',
          envelope: { ...envelope, width: 2, depth: 3 },
          structure: { ...importedMeshDescriptor.defaults(), heightUnits: 3 },
        },
        [turned, turned]
      );
      resize(FIRST, { width: 5 });
      resize(binId('bin-1'), { depth: 4 });
      expect(await footprint()).toBe('4x5');
      await waitFor(() => expect(sizes()).toEqual(['5x4', '5x4']));
      leave();
    });

    it('takes the depth of the resize when that one changed the depth', async () => {
      await openKind('imported model', [{}]);
      await storeDepth5();
      resize(FIRST, { depth: 4 });
      expect(await footprint()).toBe('2x4');
      leave();
    });

    it('keeps one that is stored between two quick resizes, also in the undo of each', async () => {
      await openKind('imported model', [{}]);
      const other = onDesignWrite(id, {
        1: ({ envelope, ...design }) => ({
          ...design,
          ...(envelope ? { envelope: { ...envelope, depth: 5 } } : {}),
        }),
      });
      resize(FIRST, { width: 3 });
      resize(FIRST, { width: 4 });
      expect(await footprint()).toBe('4x5');
      other.mockRestore();
      undo();
      expect(await footprint()).toBe('3x5');
      undo();
      expect(await footprint()).toBe('2x5');
      leave();
    });
  });

  it('makes the designer wait for the size of an imported model, also on undo', async () => {
    await openKind('imported model', [{}]);
    resize(FIRST, { width: 3 });
    expect(await storedWidth()).toBe(3);
    undo();
    expect(await storedWidth()).toBe(2);
    leave();
  });

  it('keeps a newer size when the one before it is refused', async () => {
    const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
    await open({ floorPattern }, [{}, { x: gridUnits(20) }]);
    resize(FIRST, { width: 17 });
    resize(FIRST, { width: 3 });
    expect((await stored()).width).toBe(3);
    await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2']));

    undo();
    expect(sizes()).toEqual(['2x2', '2x2']);
    await stored();
    expect(sizes()).toEqual(['2x2', '2x2']);
    leave();
  });

  // It can stand there because its bin was left out when the design last changed.
  it.each(KINDS)('leaves another bin of a %s alone that already had the new size', async (kind) => {
    await openKind(kind, [{}, {}]);
    act(() => {
      const { layout } = useLayoutStore.getState();
      const [first, second] = layout.bins;
      useLayoutStore.setState({
        layout: { ...layout, bins: [first, { ...second, width: gridUnits(3) }] },
      });
    });
    resize(FIRST, { width: 3 });
    await waitFor(async () => expect(await storedWidth()).toBe(3));

    undo();
    await waitFor(async () => expect(await storedWidth()).toBe(2));
    await new Promise((done) => setTimeout(done, 20));
    expect(sizes()).toEqual(['2x2', '3x2']);
    leave();
  });

  it.each([
    ['after', true],
    ['before', false],
  ])(
    'gives a variant its parent took along its old size back, %s both are saved',
    async (_when, saved) => {
      await open({}, [{}, {}]);
      const variant = expectOk(await createVariant(id, 'Pens, tall', {}));
      registerDesign(variant);
      act(() => {
        const { layout } = useLayoutStore.getState();
        const [first, second] = layout.bins;
        useLayoutStore.setState({
          layout: { ...layout, bins: [first, { ...second, linkedDesignId: variant.id }] },
        });
      });
      const variantWidth = async (): Promise<number | undefined> => {
        await settleDesignSaves();
        return expectOk(await loadDesign(variant.id)).params?.width;
      };
      const { layout } = useLayoutStore.getState();
      batch(() => {
        for (const bin of layout.bins) {
          expectOk(createCqrsMutations(commandBus).updateBin(bin.id, { width: gridUnits(3) }));
        }
      });
      for (const [bin, linkedDesignId] of [
        [FIRST, id],
        [binId('bin-1'), variant.id],
      ] as const) {
        emitSyncEvent({
          type: 'bin-resized',
          binId: bin,
          linkedDesignId,
          newDimensions: { width: 3, depth: 2, height: 3 },
          previousDimensions: { width: 2, depth: 2, height: 3 },
        });
      }
      if (saved) await waitFor(async () => expect(await variantWidth()).toBe(3));

      undo();
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(2);
      expect(sizes()).toEqual(['2x2', '2x2']);
      leave();
    }
  );

  it.each([
    ['its parent first', [0, 1], 4],
    ['the variant first', [1, 0], 3],
  ])(
    'gives a variant its old size back after another size than its parent, %s',
    async (_, order, taken) => {
      await open({}, [{}, {}]);
      const variant = expectOk(await createVariant(id, 'Pens, tall', {}));
      registerDesign(variant);
      act(() => {
        const { layout } = useLayoutStore.getState();
        const [first, second] = layout.bins;
        useLayoutStore.setState({
          layout: { ...layout, bins: [first, { ...second, linkedDesignId: variant.id }] },
        });
      });
      const variantWidth = async (): Promise<number | undefined> => {
        await settleDesignSaves();
        return expectOk(await loadDesign(variant.id)).params?.width;
      };
      const resizes = [
        { bin: FIRST, linkedDesignId: id, width: 3 },
        { bin: binId('bin-1'), linkedDesignId: variant.id, width: 4 },
      ];
      batch(() => {
        for (const { bin, width } of resizes) {
          expectOk(createCqrsMutations(commandBus).updateBin(bin, { width: gridUnits(width) }));
        }
      });
      for (const { bin, linkedDesignId, width } of order.map((i) => resizes[i])) {
        emitSyncEvent({
          type: 'bin-resized',
          binId: bin,
          linkedDesignId,
          newDimensions: { width, depth: 2, height: 3 },
          previousDimensions: { width: 2, depth: 2, height: 3 },
        });
      }
      await stored();
      expect(await variantWidth()).toBe(taken);

      undo();
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(2);
      expect(sizes()).toEqual(['2x2', '2x2']);
      redo();
      expect((await stored()).width).toBe(3);
      expect(await variantWidth()).toBe(taken);
      expect(sizes()).toEqual(['3x2', `${taken}x2`]);
      leave();
    }
  );

  it('gives a variant its own height back when it was resized together with its parent', async () => {
    await open({}, [{}, {}]);
    const variant = expectOk(await createVariant(id, 'Tall', { dimensions: { height: 6 } }));
    registerDesign(variant);
    act(() => {
      const { layout } = useLayoutStore.getState();
      const [first, second] = layout.bins;
      const tall = { ...second, linkedDesignId: variant.id, height: heightUnits(6) };
      useLayoutStore.setState({ layout: { ...layout, bins: [first, tall] } });
    });
    const { layout } = useLayoutStore.getState();
    batch(() => {
      for (const bin of layout.bins) {
        expectOk(createCqrsMutations(commandBus).updateBin(bin.id, { width: gridUnits(3) }));
      }
    });
    for (const { id: bin, linkedDesignId, height } of layout.bins) {
      if (!linkedDesignId) throw new Error('not linked');
      emitSyncEvent({
        type: 'bin-resized',
        binId: bin,
        linkedDesignId,
        newDimensions: { width: 3, depth: 2, height },
        previousDimensions: { width: 2, depth: 2, height },
      });
    }
    await stored();
    expect(expectOk(await loadDesign(variant.id)).params).toMatchObject({ width: 3, height: 6 });

    undo();
    await stored();
    expect(expectOk(await loadDesign(variant.id)).params).toMatchObject({ width: 2, height: 6 });
    leave();
  });

  it('takes the bins of a variant in the same step', async () => {
    await open({}, [{}, {}]);
    const variant = expectOk(await createVariant(id, 'Pens, tall', {}));
    registerDesign(variant);
    act(() => {
      const { layout } = useLayoutStore.getState();
      const [first, second] = layout.bins;
      useLayoutStore.setState({
        layout: { ...layout, bins: [first, { ...second, linkedDesignId: variant.id }] },
      });
    });
    resize(FIRST, { width: 3 });
    await stored();
    await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2']));
    expect(steps()).toBe(1);

    undo();
    expect(sizes()).toEqual(['2x2', '2x2']);
    expect((await stored()).width).toBe(2);
    expect(expectOk(await loadDesign(variant.id)).params?.width).toBe(2);
    expect(sizes()).toEqual(['2x2', '2x2']);
    expect(steps()).toBe(0);
    leave();
  });

  describe('with a bin of a variant', () => {
    let variantId: DesignId;
    const variantWidth = async (): Promise<number | undefined> => {
      await settleDesignSaves();
      return expectOk(await loadDesign(variantId)).params?.width;
    };

    beforeEach(async () => {
      await open({}, [{}, {}]);
      const variant = expectOk(await createVariant(id, 'Pens, tall', {}));
      variantId = variant.id;
      registerDesign(variant);
      act(() => {
        const { layout } = useLayoutStore.getState();
        const [first, second] = layout.bins;
        useLayoutStore.setState({
          layout: { ...layout, bins: [first, { ...second, linkedDesignId: variant.id }] },
        });
      });
    });

    it.each([
      ['its parent alone', false],
      ['its parent and itself', true],
    ])('shows the variant that the designer holds at the size from %s', async (_, both) => {
      useDesignerStore.getState().loadDesign(expectOk(await loadDesign(variantId)));
      const shown = (): number => useDesignerStore.getState().params.width;
      const edits = (): number => useDesignerStore.getState().history.past.length;
      const pens = id;
      batch(() => {
        resize(FIRST, { width: 3 });
        if (both) {
          id = variantId;
          resize(binId('bin-1'), { width: 3 });
          id = pens;
        }
      });
      await waitFor(async () => expect(await variantWidth()).toBe(3));
      expect(shown()).toBe(3);
      expect(edits()).toBe(1);

      undo();
      await waitFor(async () => expect(await variantWidth()).toBe(2));
      expect(shown()).toBe(2);
      expect(edits()).toBe(2);
      leave();
    });

    it('leaves that bin alone when the undo comes before the design is stored', async () => {
      resize(FIRST, { width: 3 });
      undo();
      expect((await stored()).width).toBe(2);
      await new Promise((done) => setTimeout(done, 20));
      expect(sizes()).toEqual(['2x2', '2x2']);
      expect(await variantWidth()).toBe(2);

      redo();
      expect((await stored()).width).toBe(3);
      expect(sizes()).toEqual(['3x2', '3x2']);
      expect(await variantWidth()).toBe(3);
      leave();
    });

    it('leaves that bin alone when another edit follows the undo before the design is stored', async () => {
      resize(FIRST, { width: 3 });
      undo();
      expectOk(createCqrsMutations(commandBus).updateBin(FIRST, { y: gridUnits(3) }));
      expect((await stored()).width).toBe(2);
      await new Promise((done) => setTimeout(done, 20));
      expect(sizes()).toEqual(['2x2', '2x2']);
      expect(await variantWidth()).toBe(2);
      expect(steps()).toBe(1);
      leave();
    });

    const giveVariantItsOwnWidth = async (): Promise<void> => {
      const second = binId('bin-1');
      expectOk(createCqrsMutations(commandBus).updateBin(second, { width: gridUnits(4) }));
      emitSyncEvent({
        type: 'bin-resized',
        binId: second,
        linkedDesignId: variantId,
        newDimensions: { width: 4, depth: 2, height: 3 },
        previousDimensions: { width: 2, depth: 2, height: 3 },
      });
      expect(await variantWidth()).toBe(4);
    };

    it('gives the variant its own size back when the undo comes before its parent is stored', async () => {
      await giveVariantItsOwnWidth();
      resize(FIRST, { width: 3 });
      undo();
      expect((await stored()).width).toBe(2);
      await waitFor(async () => expect(await variantWidth()).toBe(4));
      expect(sizes()).toEqual(['2x2', '4x2']);

      redo();
      expect((await stored()).width).toBe(3);
      expect(sizes()).toEqual(['3x2', '3x2']);
      expect(await variantWidth()).toBe(3);
      undo();
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(4);
      leave();
    });

    it('goes back to the size of the parent when the variant is resized before that is stored', async () => {
      resize(FIRST, { width: 3 });
      await giveVariantItsOwnWidth();
      expect((await stored()).width).toBe(3);
      expect(sizes()).toEqual(['3x2', '4x2']);

      undo();
      expect(await variantWidth()).toBe(3);
      expect(sizes()).toEqual(['3x2', '3x2']);
      undo();
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(2);
      expect(sizes()).toEqual(['2x2', '2x2']);

      redo();
      expect((await stored()).width).toBe(3);
      expect(await variantWidth()).toBe(3);
      expect(sizes()).toEqual(['3x2', '3x2']);
      redo();
      expect(await variantWidth()).toBe(4);
      expect(sizes()).toEqual(['3x2', '4x2']);
      leave();
    });

    it('keeps its own size in the steps when its parent is resized before and after it', async () => {
      resize(FIRST, { width: 3 });
      const pens = id;
      id = variantId;
      resize(binId('bin-1'), { width: 4 });
      id = pens;
      resize(FIRST, { width: 5 });
      await waitFor(() => expect(sizes()).toEqual(['5x2', '5x2']));
      expect(await variantWidth()).toBe(5);

      for (const [parent, own] of [
        [3, 4],
        [3, 3],
        [2, 2],
      ]) {
        undo();
        expect((await stored()).width).toBe(parent);
        expect(await variantWidth()).toBe(own);
        expect(sizes()).toEqual([`${parent}x2`, `${own}x2`]);
      }
      leave();
    });

    it('gives the variant its own size back when it was announced before its parent', async () => {
      await giveVariantItsOwnWidth();
      const { bins } = useLayoutStore.getState().layout;
      batch(() => {
        for (const bin of bins) {
          expectOk(createCqrsMutations(commandBus).updateBin(bin.id, { width: gridUnits(3) }));
        }
      });
      for (const { id: bin, linkedDesignId, width } of [...bins].reverse()) {
        if (!linkedDesignId) throw new Error('not linked');
        emitSyncEvent({
          type: 'bin-resized',
          binId: bin,
          linkedDesignId,
          newDimensions: { width: 3, depth: 2, height: 3 },
          previousDimensions: { width, depth: 2, height: 3 },
        });
      }
      expect((await stored()).width).toBe(3);
      expect(await variantWidth()).toBe(3);

      undo();
      expect(sizes()).toEqual(['2x2', '4x2']);
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(4);
      leave();
    });

    it('lets the variant follow a newer resize of its parent after a quick undo', async () => {
      await giveVariantItsOwnWidth();
      resize(FIRST, { width: 3 });
      undo();
      resize(FIRST, { width: 5 });
      expect((await stored()).width).toBe(5);
      await waitFor(() => expect(sizes()).toEqual(['5x2', '5x2']));
      expect(await variantWidth()).toBe(5);

      undo();
      expect(sizes()).toEqual(['2x2', '4x2']);
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(4);
      leave();
    });

    it('keeps a newer size of the variant after a quick undo of its parent', async () => {
      await giveVariantItsOwnWidth();
      resize(FIRST, { width: 3 });
      undo();
      const second = binId('bin-1');
      expectOk(createCqrsMutations(commandBus).updateBin(second, { width: gridUnits(5) }));
      emitSyncEvent({
        type: 'bin-resized',
        binId: second,
        linkedDesignId: variantId,
        newDimensions: { width: 5, depth: 2, height: 3 },
        previousDimensions: { width: 4, depth: 2, height: 3 },
      });
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(5);
      expect(sizes()).toEqual(['2x2', '5x2']);

      undo();
      expect(await variantWidth()).toBe(4);
      expect(sizes()).toEqual(['2x2', '4x2']);
      leave();
    });

    it('gives a variant without a bin here its own size back', async () => {
      await giveVariantItsOwnWidth();
      expectOk(createCqrsMutations(commandBus).deleteBin(binId('bin-1')));
      resize(FIRST, { width: 3 });
      expect((await stored()).width).toBe(3);
      expect(await variantWidth()).toBe(3);

      undo();
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(4);
      leave();
    });

    it('leaves a variant alone that had the new size of its parent already', async () => {
      await giveVariantItsOwnWidth();
      resize(FIRST, { width: 4 });
      expect((await stored()).width).toBe(4);
      expect(await variantWidth()).toBe(4);

      undo();
      expect((await stored()).width).toBe(2);
      expect(sizes()).toEqual(['2x2', '4x2']);
      expect(await variantWidth()).toBe(4);
      leave();
    });

    it('keeps a width that the variant claimed since the resize', async () => {
      resize(FIRST, { width: 3 });
      expect(await variantWidth()).toBe(3);
      expectOk(await updateVariantOverrides(variantId, { dimensions: { width: 5 } }));

      undo();
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(5);
      redo();
      expect((await stored()).width).toBe(3);
      expect(await variantWidth()).toBe(5);
      leave();
    });

    it('keeps a width that the variant claimed since, also the one that the resize gave it', async () => {
      resize(FIRST, { width: 3 });
      expect(await variantWidth()).toBe(3);
      expectOk(await updateVariantOverrides(variantId, { dimensions: { width: 3 } }));

      undo();
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(3);
      leave();
    });

    /** Another tab stores `edit` of the variant right after the `nth` read of it from here. */
    const editVariantAfterRead = (nth: number, edit: OnWrite) => {
      const { get } = IDBObjectStore.prototype;
      let reads = 0;
      return vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (
        this: IDBObjectStore,
        key: IDBValidKey | IDBKeyRange
      ) {
        const request = get.call(this, key);
        if (key !== variantId || (reads += 1) !== nth) return request;
        request.addEventListener('success', () => {
          const row = structuredClone(request.result as SavedDesign);
          const store = request.transaction?.db
            .transaction(this.name, 'readwrite')
            .objectStore(this.name);
          store?.put({ ...edit(row), updatedAt: new Date(Date.now() + 1000).toISOString() });
        });
        return request;
      });
    };
    const claims = (width: number): OnWrite => {
      return (row) => ({
        ...row,
        overrides: { dimensions: { width } },
        ...(row.params ? { params: { ...row.params, width } } : {}),
      });
    };

    it('keeps a width that another tab claims for it while its parent is stored', async () => {
      const other = editVariantAfterRead(1, claims(5));
      resize(FIRST, { width: 3 });
      expect((await stored()).width).toBe(3);
      expect(await variantWidth()).toBe(5);
      expect(expectOk(await loadDesign(variantId)).overrides).toEqual({ dimensions: { width: 5 } });
      other.mockRestore();
      leave();
    });

    it('keeps the width that another tab claims for it during the undo of its own resize', async () => {
      await giveVariantItsOwnWidth();
      const other = editVariantAfterRead(1, claims(4));
      undo();
      expect(await variantWidth()).toBe(4);
      expect(expectOk(await loadDesign(variantId)).overrides).toEqual({ dimensions: { width: 4 } });
      other.mockRestore();
      leave();
    });

    it('gives the variant a size back that its older claim does not name', async () => {
      expectOk(await updateVariantOverrides(variantId, { dimensions: { width: 2 } }));
      await giveVariantItsOwnWidth();
      resize(FIRST, { width: 3 });
      await stored();
      expect(await variantWidth()).toBe(2);

      undo();
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(4);
      expect(sizes()).toEqual(['2x2', '4x2']);
      leave();
    });

    it('says so when the variant cannot follow the undo of its parent', async () => {
      const failing = onDesignWrite(variantId, {
        2: () => {
          throw new DOMException('full', 'QuotaExceededError');
        },
      });
      resize(FIRST, { width: 3 });
      undo();
      expect((await stored()).width).toBe(2);
      expect(await variantWidth()).toBe(3);
      failing.mockRestore();

      const errors = useToastStore.getState().toasts.filter((toast) => toast.type === 'error');
      expect(errors.map((toast) => toast.message)).toEqual(['Failed to update linked design']);
      leave();
    });

    it.each([
      ['says so', 'before', ['Failed to update linked design'], 2],
      ['tries again by itself', 'after', [], 4],
    ])(
      '%s when the own size cannot be stored on an undo %s the parent is stored',
      async (_, when, messages, width) => {
        await giveVariantItsOwnWidth();
        const failing = onDesignWrite(variantId, {
          3: () => {
            throw new DOMException('full', 'QuotaExceededError');
          },
        });
        resize(FIRST, { width: 3 });
        if (when === 'after') await stored();
        act(() => useToastStore.setState({ toasts: [] }));
        undo();
        expect((await stored()).width).toBe(2);
        await settleDesignSaves();
        failing.mockRestore();

        const errors = useToastStore.getState().toasts.filter((toast) => toast.type === 'error');
        expect(errors.map((toast) => toast.message)).toEqual(messages);
        expect(await variantWidth()).toBe(width);
        leave();
      }
    );

    it('gives the variant back the size that it had before its parent was resized', async () => {
      await giveVariantItsOwnWidth();
      resize(FIRST, { width: 3 });
      await stored();
      await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2']));

      undo();
      expect((await stored()).width).toBe(2);
      expect(sizes()).toEqual(['2x2', '4x2']);
      expect(await variantWidth()).toBe(4);
      redo();
      expect((await stored()).width).toBe(3);
      expect(sizes()).toEqual(['3x2', '3x2']);
      expect(await variantWidth()).toBe(3);
      leave();
    });
  });

  it('takes the new shape of a variant in the same step', async () => {
    const cellMask = lShape(6, 4);
    await open({ width: 3, cellMask }, [
      { width: gridUnits(3), cellMask },
      { width: gridUnits(3), cellMask },
    ]);
    const variant = expectOk(await createVariant(id, 'Pens, tall', {}));
    act(() => registerDesign(variant));
    act(() => {
      const { layout } = useLayoutStore.getState();
      const [first, second] = layout.bins;
      useLayoutStore.setState({
        layout: { ...layout, bins: [first, { ...second, linkedDesignId: variant.id }] },
      });
    });
    const shapes = () => useLayoutStore.getState().layout.bins.map((bin) => bin.cellMask);
    resize(FIRST, { width: 4 });
    await stored();
    await waitFor(() => expect(sizes()).toEqual(['4x2', '4x2']));
    await waitFor(() => expect(shapes()[1]).toEqual(shapes()[0]));
    expect(shapes()[1]).not.toEqual(cellMask);
    expect(steps()).toBe(1);

    undo();
    expect(sizes()).toEqual(['3x2', '3x2']);
    expect(shapes()).toEqual([cellMask, cellMask]);
    leave();
  });

  it('brings the shape of a variant back into a designer that was edited meanwhile', async () => {
    const cellMask = lShape(6, 4);
    await open({ width: 3, cellMask }, [{ width: gridUnits(3), cellMask }]);
    const variant = expectOk(await createVariant(id, 'Pens, tall', {}));
    registerDesign(variant);
    resize(FIRST, { width: 2 });
    await stored();
    const shown = expectOk(await loadDesign(variant.id));
    expect(shown.params?.cellMask).toBeUndefined();
    act(() => useDesignerStore.getState().loadDesign(shown));

    undo();
    act(() => useDesignerStore.getState().setParams({ wallThickness: 2.4 }));
    await stored();
    expect(useDesignerStore.getState().params).toMatchObject({
      width: 3,
      wallThickness: 2.4,
      cellMask,
    });
    leave();
  });

  it('takes the new shape of a variant with a size of its own in the same step', async () => {
    const cellMask = lShape(6, 4);
    const wide = { width: gridUnits(3), cellMask };
    await open({ width: 3, cellMask }, [wide, wide]);
    const variant = expectOk(await createVariant(id, 'Pens, wide', { dimensions: { width: 3 } }));
    act(() => registerDesign(variant));
    act(() => {
      const { layout } = useLayoutStore.getState();
      const [first, second] = layout.bins;
      useLayoutStore.setState({
        layout: { ...layout, bins: [first, { ...second, linkedDesignId: variant.id }] },
      });
    });
    const shapes = () => useLayoutStore.getState().layout.bins.map((bin) => bin.cellMask);
    resize(FIRST, { width: 2 });
    await stored();
    await waitFor(() => expect(shapes()).toEqual([undefined, undefined]));
    expect(sizes()).toEqual(['2x2', '3x2']);
    expect(steps()).toBe(1);

    undo();
    await stored();
    expect(sizes()).toEqual(['3x2', '3x2']);
    expect(shapes()).toEqual([cellMask, cellMask]);
    expect(expectOk(await loadDesign(variant.id)).params?.cellMask).toEqual(cellMask);
    expect(steps()).toBe(0);
    leave();
  });

  it('gives the design its own size back when the first bin stands turned', async () => {
    await open({ depth: 3 }, [
      { width: gridUnits(3), depth: gridUnits(2) },
      { depth: gridUnits(3) },
    ]);
    resize(binId('bin-1'), { depth: 4 });
    expect(await stored()).toMatchObject({ width: 2, depth: 4 });
    await waitFor(() => expect(sizes()).toEqual(['4x2', '2x4']));

    undo();
    expect(await stored()).toMatchObject({ width: 2, depth: 3 });
    expect(sizes()).toEqual(['3x2', '2x3']);
    leave();
  });

  it('gives the design its own size back when the first bin had another one', async () => {
    await open({}, [{}, { x: gridUnits(20) }]);
    act(() => {
      const { layout } = useLayoutStore.getState();
      const [first, second] = layout.bins;
      useLayoutStore.setState({
        layout: { ...layout, bins: [{ ...first, width: gridUnits(4) }, second] },
      });
    });
    resize(binId('bin-1'), { width: 3 });
    await stored();
    await waitFor(() => expect(sizes()).toEqual(['3x2', '3x2']));

    undo();
    expect((await stored()).width).toBe(2);
    expect(sizes()).toEqual(['4x2', '2x2']);
    leave();
  });

  it('leaves the design alone when it takes back a bin that was matched to it', async () => {
    await open({}, [{ width: gridUnits(3) }]);
    expectOk(createCqrsMutations(commandBus).updateBin(FIRST, { width: gridUnits(2) }));

    undo();
    expect(sizes()).toEqual(['3x2']);
    expect((await stored()).width).toBe(2);
    redo();
    expect((await stored()).width).toBe(2);
    leave();
  });

  it('shows no notice of a resize that was undone before it', async () => {
    await open({});
    useDesignerStore.getState().loadDesign(expectOk(await loadDesign(id)));
    // The designer shows the new size just before the notice waits for the count of clipped cutouts.
    const undone = new Promise<void>((done) => {
      const off = useDesignerStore.subscribe(({ params }) => {
        if (params.width !== 3) return;
        off();
        queueMicrotask(() => {
          undo();
          act(() => useToastStore.setState({ toasts: [] }));
          done();
        });
      });
    });
    resize(FIRST, { width: 3 });
    await undone;
    expect((await stored()).width).toBe(2);
    await new Promise((done) => setTimeout(done, 20));
    expect(useLinkingStore.getState().pendingDesignerUpdated).toBeNull();
    expect(useToastStore.getState().toasts).toHaveLength(0);
    leave();
  });
});
