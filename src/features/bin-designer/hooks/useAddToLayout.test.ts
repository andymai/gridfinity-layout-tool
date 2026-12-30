// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type * as DesignerStorageModule from '../storage/DesignerStorage';
import type * as RoutingModule from '@/shared/hooks/useDesignerRouting';

const calls = vi.hoisted(() => ({
  order: [] as string[],
  switchOk: true,
  beforeLoad: null as (() => void) | null,
  beforeSave: null as (() => void) | null,
}));
const switchLayout = vi.hoisted(() => vi.fn());
const createNewLayout = vi.hoisted(() => vi.fn());
const navigateToPlaceInLayout = vi.hoisted(() => vi.fn());
const navigateToPlanner = vi.hoisted(() => vi.fn());

vi.mock('@/shared/hooks/useLayoutSwitcher', () => ({
  useLayoutSwitcher: () => ({ switchLayout, createNewLayout }),
}));
vi.mock('./usePlaceBinInLayout', () => ({ navigateToPlaceInLayout }));
vi.mock('@/shared/hooks/useDesignerRouting', async (importOriginal) => ({
  ...(await importOriginal<typeof RoutingModule>()),
  useDesignerRouting: () => ({ navigateToPlanner }),
}));
vi.mock('../storage/DesignerStorage', async (importOriginal) => {
  const actual = await importOriginal<typeof DesignerStorageModule>();
  return {
    ...actual,
    loadDesign: (...args: Parameters<typeof actual.loadDesign>) => {
      calls.beforeLoad?.();
      return actual.loadDesign(...args);
    },
    saveDesign: (...args: Parameters<typeof actual.saveDesign>) => {
      calls.beforeSave?.();
      return actual.saveDesign(...args);
    },
  };
});

import { STAGING_ID } from '@/core/constants';
import { err, ok, OK, storageUnavailable } from '@/core/result';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useSelectionStore } from '@/core/store/selection';
import { useToastStore } from '@/core/store/toast';
import { binId, heightUnits, layerId, layoutId } from '@/core/types';
import type { LayoutEntry } from '@/core/types';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import { createTestBin, createTestLayout, createTestLibrary, expectOk } from '@/test/testUtils';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { closeDesignerDb, loadDesign, saveDesign } from '../storage/DesignerStorage';
import { loadRegistry, registryEdgeFields, upsertRegistryEntry } from '../store/customBinRegistry';
import { useDesignerStore } from '../store/designer';
import { useDesignPreviewStore } from '../store/designPreview';
import type { SavedDesign } from '../types';
import { useAddToLayout } from './useAddToLayout';

const LAYER = layerId('layer1');
const OTHER = layerId('layer2');

async function resetDesignerDb(): Promise<void> {
  closeDesignerDb();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('gridfinity-designer-v1');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(new Error(req.error?.message ?? 'delete failed'));
  });
}

async function openDesign(name: string): Promise<SavedDesign> {
  const design = expectOk(
    await saveDesign({
      name,
      params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 1 },
      thumbnail: null,
      exportFileNameConfig: null,
    })
  );
  useDesignerStore.getState().loadDesign(design);
  return design;
}

function entry(id: string, modifiedAt: number): LayoutEntry {
  const [base] = createTestLibrary(layoutId(id)).entries;
  return { ...base, name: `Layout ${id}`, modifiedAt };
}

const sent = (): SavedDesign | undefined =>
  navigateToPlaceInLayout.mock.calls.at(-1)?.[0] as SavedDesign | undefined;

describe('useAddToLayout', () => {
  beforeEach(async () => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    localStorage.clear();
    await resetDesignerDb();
    calls.order = [];
    calls.beforeLoad = null;
    calls.beforeSave = null;
    switchLayout.mockReset().mockImplementation(async () => {
      calls.order.push('switch');
      return calls.switchOk ? OK : err(storageUnavailable('indexedDB'));
    });
    createNewLayout.mockReset().mockImplementation(async () => {
      calls.order.push('create');
      return ok('new-layout');
    });
    navigateToPlaceInLayout.mockReset().mockImplementation(() => calls.order.push('send'));
    navigateToPlanner.mockReset();
    calls.switchOk = true;
    useLayoutStore.setState({
      layout: createTestLayout({ name: 'Kitchen drawer' }),
      activeLayoutId: layoutId('open'),
    });
  });

  afterEach(() => useDesignPreviewStore.setState({ session: null }));

  it('sends a named design to the open layout', async () => {
    const design = await openDesign('Pen cup');
    const { result } = renderHook(() => useAddToLayout());
    expect(result.current.needsName).toBe(false);
    await act(() => result.current.add({ kind: 'open' }));
    expect(sent()?.id).toBe(design.id);
    expect(calls.order).toEqual(['send']);
  });

  it('names a design that still has its default name, then sends it', async () => {
    const design = await openDesign('Untitled Bin');
    upsertRegistryEntry({
      id: design.id,
      name: design.name,
      width: 2,
      depth: 1,
      height: 3,
      ...registryEdgeFields({}),
      updatedAt: design.updatedAt,
    });
    const { result } = renderHook(() => useAddToLayout());
    expect(result.current.needsName).toBe(true);
    expect(result.current.suggestedName).toBe('2×1 bin');
    await act(() => result.current.add({ kind: 'open' }, 'Pen cup'));
    expect(sent()?.name).toBe('Pen cup');
    expect(expectOk(await loadDesign(design.id)).name).toBe('Pen cup');
    expect(useDesignerStore.getState().designName).toBe('Pen cup');
    expect(loadRegistry().find((r) => r.id === design.id)?.name).toBe('Pen cup');
  });

  it('saves no bin record for another kind of design that has none yet', async () => {
    useDesignerStore.setState({ itemKind: 'importedMesh', designName: 'Untitled' });
    const { result } = renderHook(() => useAddToLayout());
    expect(result.current.needsName).toBe(true);
    await act(() => result.current.add({ kind: 'open' }, 'Scanned pliers'));
    expect(useDesignerStore.getState().currentDesignId).toBeNull();
    expect(navigateToPlaceInLayout).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe(
      'This design could not go into a layout.'
    );
  });

  it('saves a bin with no record under the name it gets, and sends nothing without one', async () => {
    expect(useDesignerStore.getState().currentDesignId).toBeNull();
    const { result } = renderHook(() => useAddToLayout());
    expect(result.current.needsName).toBe(true);
    await act(() => result.current.add({ kind: 'open' }));
    expect(navigateToPlaceInLayout).not.toHaveBeenCalled();

    await act(() => result.current.add({ kind: 'open' }, 'Bit tray'));
    const id = useDesignerStore.getState().currentDesignId;
    expect(id).not.toBeNull();
    expect(sent()).toMatchObject({ id, name: 'Bit tray' });
  });

  it('leaves a design that opens during the first save as it is', async () => {
    const other = expectOk(
      await saveDesign({
        name: 'Deep tray',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    calls.beforeSave = () => {
      calls.beforeSave = null;
      useDesignerStore.getState().loadDesign(other);
    };
    const { result } = renderHook(() => useAddToLayout());
    await act(() => result.current.add({ kind: 'open' }, 'Bit tray'));
    expect(useDesignerStore.getState()).toMatchObject({
      currentDesignId: other.id,
      designName: 'Deep tray',
    });
    expect(navigateToPlaceInLayout).not.toHaveBeenCalled();
  });

  it('switches to another layout before it sends, and stops when the switch fails', async () => {
    await openDesign('Pen cup');
    const { result } = renderHook(() => useAddToLayout());
    await act(() => result.current.add({ kind: 'layout', id: layoutId('garage') }));
    expect(switchLayout).toHaveBeenCalledWith('garage');
    expect(calls.order).toEqual(['switch', 'send']);

    calls.switchOk = false;
    calls.order = [];
    await act(() => result.current.add({ kind: 'layout', id: layoutId('garage') }));
    expect(calls.order).toEqual(['switch']);
  });

  it('makes a new layout before it sends', async () => {
    await openDesign('Pen cup');
    const { result } = renderHook(() => useAddToLayout());
    await act(() => result.current.add({ kind: 'new' }));
    expect(calls.order).toEqual(['create', 'send']);
  });

  it('sends nothing while a design preview shows', async () => {
    await openDesign('Pen cup');
    useDesignPreviewStore.setState({
      session: {
        id: 1,
        phase: 'open',
        error: null,
        params: DEFAULT_BIN_PARAMS,
        proposal: DEFAULT_BIN_PARAMS,
        generation: { status: 'complete', mesh: null, isDraft: false },
        splitPieceMeshes: [],
      },
    });
    const { result } = renderHook(() => useAddToLayout());
    await act(() => result.current.add({ kind: 'open' }));
    expect(navigateToPlaceInLayout).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe(
      'Apply or discard the preview first'
    );
  });

  it('drops the send when another design opens while this one loads', async () => {
    await openDesign('Pen cup');
    const other = expectOk(
      await saveDesign({
        name: 'Deep tray',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    calls.beforeLoad = () => useDesignerStore.getState().loadDesign(other);
    const { result } = renderHook(() => useAddToLayout());
    await act(() => result.current.add({ kind: 'open' }));
    expect(navigateToPlaceInLayout).not.toHaveBeenCalled();
  });

  it('drops the send when another design opens during the layout switch', async () => {
    await openDesign('Pen cup');
    const other = expectOk(
      await saveDesign({
        name: 'Deep tray',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    switchLayout.mockImplementationOnce(async () => {
      calls.order.push('switch');
      useDesignerStore.getState().loadDesign(other);
      return OK;
    });
    const { result } = renderHook(() => useAddToLayout());
    await act(() => result.current.add({ kind: 'layout', id: layoutId('garage') }));
    expect(calls.order).toEqual(['switch']);
  });

  it('suggests a name from the size of an imported mesh, not of the last bin', () => {
    useDesignerStore.setState({
      itemKind: 'importedMesh',
      designName: 'Untitled',
      params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 1 },
      envelope: { ...createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors), width: 3, depth: 4 },
    });
    const { result } = renderHook(() => useAddToLayout());
    expect(result.current.suggestedName).toBe('3×4 bin');
  });

  it('lists a found layout by its creation', () => {
    const others = Array.from({ length: 8 }, (_, i) => entry(`l${i}`, 1000 + i));
    const entries = [entry('open', 5000), ...others, { ...entry('found', 1), createdAt: 3000 }];
    useLibraryStore.setState({ library: { ...createTestLibrary(layoutId('open')), entries } });

    const { result } = renderHook(() => useAddToLayout());
    expect(result.current.otherLayouts[0].id).toBe('found');
  });

  it('counts the bins on the grid, lists the newest other layouts, and shows the bins', async () => {
    const design = await openDesign('Pen cup');
    const linked = { linkedDesignId: design.id };
    useLayoutStore.setState({
      layout: createTestLayout({
        name: 'Kitchen drawer',
        layers: [
          { id: LAYER, name: 'Layer 1', height: heightUnits(3) },
          { id: OTHER, name: 'Layer 2', height: heightUnits(3) },
        ],
        bins: [
          createTestBin({ id: binId('a'), layerId: LAYER, ...linked }),
          createTestBin({ id: binId('b'), layerId: OTHER, ...linked }),
          createTestBin({ id: binId('c'), layerId: OTHER, ...linked }),
          createTestBin({ id: binId('stashed'), layerId: STAGING_ID, ...linked }),
          createTestBin({ id: binId('plain'), layerId: OTHER }),
        ],
      }),
    });
    const others = Array.from({ length: 10 }, (_, i) => entry(`l${i}`, 1000 + i));
    const entries = [entry('open', 5000), ...others];
    useLibraryStore.setState({ library: { ...createTestLibrary(layoutId('open')), entries } });
    useSelectionStore.getState().setActiveLayer(OTHER);

    const { result } = renderHook(() => useAddToLayout());
    expect(result.current.inLayout).toBe(3);
    expect(result.current.layoutName).toBe('Kitchen drawer');
    expect(result.current.otherLayouts.map((e) => e.id)).toEqual([
      'l9',
      'l8',
      'l7',
      'l6',
      'l5',
      'l4',
      'l3',
      'l2',
    ]);

    act(() => result.current.show());
    expect(useSelectionStore.getState().activeLayerId).toBe(OTHER);
    expect(useSelectionStore.getState().selectedBinIds).toEqual(['b', 'c']);
    expect(navigateToPlanner).toHaveBeenCalledOnce();
  });

  it('offers nothing for a tool rack', () => {
    useDesignerStore.setState({ itemKind: 'toolRack' });
    const { result } = renderHook(() => useAddToLayout());
    expect(result.current.placeable).toBe(false);
  });
});
