import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { SHARED_PREVIEW_ID, STAGING_ID } from '@/core/constants';
import { useHalfGridModeStore, useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { binId, gridUnits, heightUnits, layoutId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import type { PreparedCall } from '@/agent/client/session';
import { useProposedBins } from '@/features/grid-editor/store/proposedBins';
import { loadDesignRenamer, loadMergeCheck } from '@/features/ask-ai/adapter';
import type * as EventsErrors from '@/shared/analytics/posthog/eventsErrors';
import { designRenamer } from './designRename';
import { mergeCheck } from '@/shell/AskAi/adapters/mergeCheck';
import { useAskAiAdapter } from './index';

const captured = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/eventsErrors', async (importOriginal) => ({
  ...(await importOriginal<typeof EventsErrors>()),
  captureException: captured,
}));

beforeEach(() => {
  resetAllStores();
  captured.mockClear();
});

describe('the layout situation', () => {
  it('names an empty layout, bins in the stash, and a layout that has no checks', () => {
    const { situation } = renderHook(() => useAskAiAdapter('layout')).result.current;
    const heard = vi.fn();
    const stop = situation?.subscribe(heard);
    const show = (bins: ReturnType<typeof createTestBin>[], id = layoutId('desk')): void =>
      useLayoutStore.setState({ activeLayoutId: id, layout: createTestLayout({ bins }) });
    show([]);
    expect(heard).toHaveBeenCalled();
    expect(situation?.get()).toBe('empty');
    show([createTestBin()]);
    expect(situation?.get()).toBe('default');
    show([createTestBin(), createTestBin({ id: binId('b'), layerId: STAGING_ID })]);
    expect(situation?.get()).toBe('stash');
    show([createTestBin()], SHARED_PREVIEW_ID);
    expect(situation?.get()).toBe('other');
    stop?.();
    heard.mockClear();
    show([]);
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('the layout starters that fit', () => {
  it('offers to fill the drawer only while a cell of the lowest layer is free', () => {
    const { situation } = renderHook(() => useAskAiAdapter('layout')).result.current;
    const drawer = { width: gridUnits(2), depth: gridUnits(1), height: heightUnits(12) };
    const show = (bins: ReturnType<typeof createTestBin>[]): void =>
      useLayoutStore.setState({ layout: createTestLayout({ drawer, bins }) });
    const cell = { width: gridUnits(1), depth: gridUnits(1), y: gridUnits(0) };
    show([createTestBin({ ...cell, x: gridUnits(0) })]);
    expect(situation?.fits?.('fillRest')).toBe(true);
    const before = situation?.subject?.();
    show([
      createTestBin({ ...cell, x: gridUnits(0) }),
      createTestBin({ ...cell, x: gridUnits(1), id: binId('b') }),
    ]);
    expect(situation?.fits?.('fillRest')).toBe(false);
    expect(situation?.fits?.('add')).toBe(false);
    expect(situation?.subject?.()).not.toBe(before);
    const gap = [createTestBin({ ...cell, x: gridUnits(0), width: gridUnits(1.5) })];
    show(gap);
    expect(situation?.fits?.('fillRest')).toBe(false);
    // The app turns the mode on for a bin of a half unit, and a fill then takes half cells too.
    useHalfGridModeStore.setState({ halfGridMode: true });
    expect(situation?.fits?.('fillRest')).toBe(true);
    useHalfGridModeStore.setState({ halfGridMode: false });
  });

  it('offers neither a fill nor a new bin on a full layout, until a bin goes', () => {
    const { situation } = renderHook(() => useAskAiAdapter('layout')).result.current;
    const drawer = { width: gridUnits(2), depth: gridUnits(1), height: heightUnits(12) };
    const cell = { width: gridUnits(1), depth: gridUnits(1), y: gridUnits(0) };
    const left = createTestBin({ ...cell, x: gridUnits(0) });
    const right = createTestBin({ ...cell, x: gridUnits(1), id: binId('b') });
    const show = (bins: ReturnType<typeof createTestBin>[]): void =>
      useLayoutStore.setState({ layout: createTestLayout({ drawer, bins }) });
    show([left, right]);
    expect(situation?.fits?.('add')).toBe(false);
    expect(situation?.fits?.('fillRest')).toBe(false);
    for (const id of ['fix', 'stash', 'plan'] as const) {
      expect(situation?.fits?.(id)).toBe(true);
    }
    show([left]);
    expect(situation?.fits?.('add')).toBe(true);
    show([]);
    expect(situation?.fits?.('add')).toBe(true);
  });
});

describe('the room for a fill', () => {
  const cell = { y: gridUnits(0), width: gridUnits(1), depth: gridUnits(1) };
  const roomIn = (
    width: number,
    depth: number,
    bins: ReturnType<typeof createTestBin>[]
  ): boolean | undefined => {
    const { situation } = renderHook(() => useAskAiAdapter('layout')).result.current;
    const drawer = { width: gridUnits(width), depth: gridUnits(depth), height: heightUnits(12) };
    useLayoutStore.setState({ layout: createTestLayout({ drawer, bins }) });
    return situation?.fits?.('fillRest');
  };

  it('finds the room beside a bin that stands on a half cell', () => {
    expect(roomIn(2.5, 1, [createTestBin({ ...cell, x: gridUnits(0.5) })])).toBe(true);
    const half = { ...cell, width: gridUnits(0.5) };
    const full = [
      createTestBin({ ...half, x: gridUnits(0) }),
      createTestBin({ ...cell, x: gridUnits(0.5), id: binId('b') }),
    ];
    expect(roomIn(1.5, 1, full)).toBe(false);
  });

  it('counts no cell that the end support of a slanted bin holds', () => {
    const slanted = createTestBin({
      ...cell,
      x: gridUnits(0),
      width: gridUnits(4),
      height: heightUnits(6),
      slant: { side: 'back', angleDeg: 45, endSupport: true },
    });
    const { slant: _slant, ...upright } = slanted;
    expect(roomIn(4, 2, [upright])).toBe(true);
    expect(roomIn(4, 2, [slanted])).toBe(false);
  });

  it('tells a new chat when half-grid mode makes room', () => {
    expect(roomIn(2.5, 1, [createTestBin({ ...cell, x: gridUnits(0), width: gridUnits(2) })])).toBe(
      false
    );
    const { situation } = renderHook(() => useAskAiAdapter('layout')).result.current;
    const heard = vi.fn();
    const stop = situation?.subscribe(heard);
    useHalfGridModeStore.setState({ halfGridMode: true });
    expect(heard).toHaveBeenCalled();
    expect(situation?.fits?.('fillRest')).toBe(true);
    stop?.();
    heard.mockClear();
    useHalfGridModeStore.setState({ halfGridMode: false });
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('useAskAiAdapter', () => {
  it('gives the layout and baseplate adapters at once, and loads the designer one', async () => {
    const { result, rerender } = renderHook(
      ({ mode }: { mode: 'layout' | 'designer' | 'baseplate' }) => useAskAiAdapter(mode),
      { initialProps: { mode: 'layout' } }
    );
    expect(result.current?.place()).toBe('app/layout');
    useSelectionStore.setState({ selectedBinIds: [binId('a')] });
    expect(result.current?.place()).toBe('app/layout/bin');
    rerender({ mode: 'baseplate' });
    expect(result.current?.place()).toBe('app/baseplate');
    expect(result.current?.openDesign()).toBeNull();
    rerender({ mode: 'designer' });
    // The designer's store loads with its adapter, which takes a while in a full run.
    await result.current.ready?.();
    await waitFor(() => expect(result.current.place()).toMatch(/^app\/designer\//), {
      timeout: 15_000,
    });
  });
});

describe('the layout preview', () => {
  const addBin: PreparedCall = {
    id: 'toolu_add',
    kind: 'change',
    title: 'Add a bin',
    preview: null,
    data: {
      input: {
        summary: 'Add a bin',
        ops: [{ op: 'addBin', layer: { id: 'layer1' }, x: 0, y: 0, width: 1, depth: 1, height: 3 }],
      },
      layoutId: 'desk',
    },
    unavailable: false,
  };
  const shown = (): unknown => useProposedBins.getState().proposal;

  it('loads on the first preview, shows the set on the grid, and clears it', async () => {
    useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
    const adapter = renderHook(() => useAskAiAdapter('layout')).result.current;
    adapter.clearPreview?.();
    adapter.preview?.(addBin);
    await waitFor(() => expect(shown()).not.toBeNull(), { timeout: 15_000 });
    adapter.clearPreview?.();
    await waitFor(() => expect(shown()).toBeNull());
  });

  it('ends a shown preview inside the call, so the write of Apply finds no ghost to run again', async () => {
    useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
    const adapter = renderHook(() => useAskAiAdapter('layout')).result.current;
    adapter.preview?.(addBin);
    await waitFor(() => expect(shown()).not.toBeNull(), { timeout: 15_000 });

    adapter.clearPreview?.();
    expect(shown()).toBeNull();
    const layout = useLayoutStore.getState().layout;
    useLayoutStore.setState({ layout: { ...layout, bins: [...layout.bins] } });
    expect(shown()).toBeNull();

    adapter.preview?.(addBin);
    expect(shown()).not.toBeNull();
    adapter.clearPreview?.();
    expect(shown()).toBeNull();
  });

  it('runs a preview and its clear in the order called', async () => {
    useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
    const adapter = renderHook(() => useAskAiAdapter('layout')).result.current;
    adapter.preview?.(addBin);
    adapter.clearPreview?.();
    adapter.preview?.(addBin);
    adapter.clearPreview?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await Promise.resolve();
    expect(shown()).toBeNull();
    adapter.clearPreview?.();
    adapter.preview?.(addBin);
    await waitFor(() => expect(shown()).not.toBeNull(), { timeout: 15_000 });
    adapter.clearPreview?.();
    await waitFor(() => expect(shown()).toBeNull());
  });
});

describe('the design renamer', () => {
  it('loads the app rename of a saved design on first use', async () => {
    const renamer = await loadDesignRenamer();
    expect(renamer).toBe(designRenamer);
  });
});

describe('the merge check', () => {
  it('loads the check of the merge window on first use', async () => {
    expect(await loadMergeCheck()).toBe(mergeCheck);
  });
});

describe('the layout editor hint', () => {
  it('gives no hint before the checks load, then the warnings that the layout shows', async () => {
    // A fresh adapter module, so no earlier test has loaded its checks.
    vi.resetModules();
    const { adapterOf } = await import('./index');
    const { useLayoutStore: store } = await import('@/core/store');
    const stashed = createTestBin({ label: 'Case', layerId: STAGING_ID });
    store.setState({
      activeLayoutId: layoutId('desk'),
      layout: createTestLayout({ bins: [stashed] }),
    });
    const layout = adapterOf('layout');
    expect(layout.onScreen?.()).toBeUndefined();
    expect(layout.layoutScreen?.()).toBeNull();

    await layout.ready?.();
    expect(layout.onScreen?.()).toBe('warnings');
    expect(layout.layoutScreen?.()).toEqual({
      findings: [expect.objectContaining({ code: 'binsInStash', names: ['Case'] })],
    });
    store.setState({ layout: createTestLayout({ bins: [] }) });
    expect(layout.onScreen?.()).toBeUndefined();
    expect(layout.layoutScreen?.()).toEqual({ findings: [] });
  });
});

describe('the layout checks that do not load', () => {
  afterEach(() => {
    vi.doUnmock('./layoutCheck');
    vi.resetModules();
  });

  it('are reported once, by the adapter, and a card of a layout change says that they failed', async () => {
    // A fresh adapter module, so no earlier test has loaded its checks.
    vi.resetModules();
    vi.doMock('./layoutCheck', () => {
      throw new Error('Failed to fetch dynamically imported module');
    });
    const { adapterOf } = await import('./index');
    const { useLayoutStore: store } = await import('@/core/store');
    const { prepareCalls } = await import('@/features/ask-ai/utils/browserCalls');
    store.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
    const layout = adapterOf('layout');

    await layout.ready?.();
    const ops = [
      { op: 'addBin', layer: { id: 'layer1' }, x: 0, y: 0, width: 1, depth: 1, height: 3 },
    ];
    const [card] = await prepareCalls(
      [{ id: 'c', name: 'propose_changes', input: { summary: 'Add a bin', ops } }],
      (key) => key,
      { loadLayoutCheck: layout.loadLayoutCheck }
    );
    await expect(layout.check?.()).rejects.toThrow();

    expect(card).toMatchObject({ unavailable: false, data: { checksFailed: true } });
    expect(card).not.toHaveProperty('settled');
    expect(captured.mock.calls).toEqual([
      [expect.any(Error), { source: 'ask_ai_load_tool', tool: 'app/layout' }],
    ]);
  });
});
