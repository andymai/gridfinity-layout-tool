import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { commandBus, createCqrsMutations } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore, useToastStore } from '@/core/store';
import { binId, gridUnits, heightUnits } from '@/core/types';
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
import { registerDesign, useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams } from '@/features/bin-designer/types';
import { emitSyncEvent } from '@/shared/events/syncEventBus';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import { importedMeshDescriptor } from '@/shared/items/importedMesh/descriptor';
import type { CellMask } from '@/shared/utils/cellMask';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { useLinkingStore } from '../store';
import { useBinResizedListener } from './useBinResizedListener';
import { useDesignSavedListener } from './useDesignSavedListener';
import { useRestoredSizes } from './useRestoredSizes';

const undo = () => act(() => useHistoryStore.getState().undo());
const redo = () => act(() => useHistoryStore.getState().redo());
const steps = () => useHistoryStore.getState().past.length;
const sizes = () => useLayoutStore.getState().layout.bins.map((b) => `${b.width}x${b.depth}`);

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

  beforeEach(() => {
    resetAllStores();
    _resetDesignSaveGate();
    useHistoryStore.getState().clear();
    useLinkingStore.setState({ pendingDesignerUpdated: null, pendingSync: null });
    useDesignerStore.setState({ currentDesignId: null });
  });

  function resize(bin: BinId, to: { width?: number; depth?: number }): void {
    const before = useLayoutStore.getState().layout.bins.find((b) => b.id === bin);
    if (!before) throw new Error('no such bin');
    const width = gridUnits(to.width ?? before.width);
    const depth = gridUnits(to.depth ?? before.depth);
    expectOk(createCqrsMutations(commandBus).updateBin(bin, { width, depth }));
    emitSyncEvent({
      type: 'bin-resized',
      binId: bin,
      linkedDesignId: id,
      newDimensions: { width, depth, height: before.height },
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

  it('keeps an edit of the design made since the resize', async () => {
    await open({});
    resize(FIRST, { width: 3 });
    const { updateDesignParams } = await import('@/features/bin-designer/storage/DesignerStorage');
    expectOk(await updateDesignParams(id, { ...(await stored()), wallThickness: 2.4 }));

    undo();
    expect(await stored()).toMatchObject({ width: 2, wallThickness: 2.4 });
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

  it('gives every bin the newest size when two bins are resized at once', async () => {
    await open({}, [{}, {}]);
    resize(FIRST, { width: 3 });
    resize(binId('bin-1'), { width: 4 });
    expect((await stored()).width).toBe(4);
    await waitFor(() => expect(sizes()).toEqual(['4x2', '4x2']));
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
});
