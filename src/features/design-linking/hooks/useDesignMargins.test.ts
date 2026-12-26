import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

vi.mock('@/shared/analytics/posthog', () => ({
  trackDesignCreated: () => {},
  trackEvent: () => {},
}));
import { commandBus, createCommand } from '@/core/cqrs';
import { useLayoutStore, useLibraryStore, useToastStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import type { Bin, DesignId, Layout } from '@/core/types';
import { listDesigns, loadDesign, registerDesign, saveDesign } from '@/features/bin-designer';
import type { SavedDesign } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { closeDesignerDb } from '@/features/bin-designer/storage/designerDb';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { asAutomatic } from '../domain/automaticEdit';
import { useDesignMargins } from './useDesignMargins';

const HERE = layoutId('here');
const SETTLE_MS = 250;
const settle = (): Promise<void> =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, SETTLE_MS)));

const bin = (id: string, x: number, design: DesignId, over: Partial<Bin> = {}): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(1),
    width: gridUnits(2),
    depth: gridUnits(2),
    height: heightUnits(3),
    linkedDesignId: design,
    ...over,
  });

const layoutOf = (bins: Bin[]): Layout =>
  createTestLayout({
    drawer: { width: gridUnits(8), depth: gridUnits(4), height: heightUnits(12) },
    baseplateParams: {
      magnetHoles: false,
      magnetDiameter: mm(6),
      magnetDepth: mm(2),
      paddingLeft: mm(8),
      paddingRight: mm(0),
      paddingFront: mm(0),
      paddingBack: mm(0),
    },
    bins,
  });

async function design(name: string): Promise<SavedDesign> {
  const saved = expectOk(
    await saveDesign({
      name,
      params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 3 },
      thumbnail: null,
      exportFileNameConfig: null,
    })
  );
  registerDesign(saved);
  return saved;
}

const leftOf = async (id: DesignId): Promise<number | undefined> =>
  expectOk(await loadDesign(id)).params?.overhang?.left;
const open = (bins: Bin[], source: 'init' | 'remote' = 'init', id = HERE): void =>
  act(() => useLayoutStore.getState().importLayout(layoutOf(bins), id, source));
const extend = (id: string): void =>
  act(() => {
    commandBus.dispatch(
      createCommand('bin.update', { id: binId(id), updates: { extendToMargin: true } })
    );
  });
const toasts = (): string[] => useToastStore.getState().toasts.map((toast) => toast.message);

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
  registerLinkedSlantResolver(() => ({ width: 2, depth: 2, height: 3 }));
});
afterEach(() => registerLinkedSlantResolver(null));

describe('useDesignMargins', () => {
  it('writes the margin into the design of a bin that extends', async () => {
    const tray = await design('Tray');
    open([bin('a', 0, tray.id)]);
    renderHook(() => useDesignMargins());
    extend('a');
    await waitFor(async () => expect(await leftOf(tray.id)).toBe(8));
    expect(toasts()).toEqual([]);
  });

  it('follows a design that is linked after edits without one', async () => {
    const tray = await design('Tray');
    open([bin('a', 0, tray.id, { linkedDesignId: undefined })]);
    renderHook(() => useDesignMargins());
    extend('a');
    await settle();
    act(() => {
      commandBus.dispatch(
        createCommand('bin.update', { id: binId('a'), updates: { linkedDesignId: tray.id } })
      );
    });
    await waitFor(async () => expect(await leftOf(tray.id)).toBe(8));
  });

  it('says so when the extended bin moves to a copy', async () => {
    const tray = await design('Tray');
    open([bin('a', 0, tray.id), bin('c', 3, tray.id)]);
    renderHook(() => useDesignMargins());
    extend('a');
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]).toContain('own copy of "Tray"');
    expect(await leftOf(tray.id)).toBe(0);
  });

  it('says so when a design cannot hold the margin', async () => {
    const tray = await design('Tray');
    open([bin('a', 0, tray.id)]);
    renderHook(() => useDesignMargins());
    act(() => {
      const { baseplateParams } = useLayoutStore.getState().layout;
      if (!baseplateParams) throw new Error('no baseplate');
      commandBus.dispatch(
        createCommand('layout.setBaseplateParams', {
          params: { ...baseplateParams, paddingLeft: mm(50) },
        })
      );
    });
    extend('a');
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]).toContain('wider than 42 mm');
    expect(await leftOf(tray.id)).toBe(0);
  });

  it('gives the overhang back when the design goes to a layout where nothing extends', async () => {
    const tray = await design('Tray');
    open([bin('a', 0, tray.id)]);
    renderHook(() => useDesignMargins());
    extend('a');
    await waitFor(async () => expect(await leftOf(tray.id)).toBe(8));
    open([bin('m', 3, tray.id, { linkedDesignId: undefined })], 'init', layoutId('next'));
    act(() => {
      commandBus.dispatch(
        createCommand('bin.update', { id: binId('m'), updates: { linkedDesignId: tray.id } })
      );
    });
    await waitFor(async () => expect(await leftOf(tray.id)).toBe(0));
  });

  it('changes no design when a layout opens, or arrives from another tab or device', async () => {
    const tray = await design('Tray');
    open([bin('a', 0, tray.id)]);
    renderHook(() => useDesignMargins());
    open([bin('a', 0, tray.id, { extendToMargin: true })], 'remote');
    open([bin('a', 0, tray.id, { extendToMargin: true })], 'init', layoutId('next'));
    await settle();
    expect(await leftOf(tray.id)).toBe(0);
  });

  it('changes no design when a newer plate loads with the layout', async () => {
    const tray = await design('Tray');
    open([bin('a', 0, tray.id, { extendToMargin: true })]);
    renderHook(() => useDesignMargins());
    const plate = (left: number) => {
      const { baseplateParams } = useLayoutStore.getState().layout;
      if (!baseplateParams) throw new Error('no baseplate');
      return { ...baseplateParams, paddingLeft: mm(left) };
    };
    const load = (left: number): void =>
      act(() => useLayoutStore.getState().setActiveBaseplateLocal(null, plate(left)));
    load(11);
    await settle();
    expect(await leftOf(tray.id)).toBe(0);
    act(() => {
      commandBus.dispatch(createCommand('layout.setBaseplateParams', { params: plate(12) }));
    });
    await waitFor(async () => expect(await leftOf(tray.id)).toBe(12));
    load(15);
    await settle();
    expect(await leftOf(tray.id)).toBe(12);
  });

  it('changes no design when the app itself edits a bin, before and after an edit of the person', async () => {
    const tray = await design('Tray');
    const other = await design('Other');
    open([bin('a', 0, tray.id), bin('c', 0, other.id, { y: gridUnits(3), depth: gridUnits(1) })]);
    renderHook(() => useDesignMargins());
    asAutomatic(() => extend('a'));
    await settle();
    expect(await leftOf(tray.id)).toBe(0);
    extend('c');
    await waitFor(async () => expect(await leftOf(other.id)).toBe(8));
    expect(await leftOf(tray.id)).toBe(0);
  });

  it('changes no design in a shared room', async () => {
    const tray = await design('Tray');
    open([bin('a', 0, tray.id), bin('c', 3, tray.id)]);
    const { library } = useLibraryStore.getState();
    useLibraryStore.setState({
      library: {
        ...library,
        activeLayoutId: HERE,
        entries: [
          { id: HERE, name: 'Here', cloudShare: { id: 'room', permission: 'edit' } } as never,
        ],
      },
    });
    renderHook(() => useDesignMargins());
    extend('a');
    await settle();
    expect(expectOk(await listDesigns())).toHaveLength(1);
    expect(await leftOf(tray.id)).toBe(0);
  });

  it('tries again once the open design has stored its edit', async () => {
    const tray = await design('Tray');
    const edited = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 3, wallThickness: 1.6 };
    useDesignerStore.setState({ currentDesignId: tray.id, params: edited });
    open([bin('a', 0, tray.id)]);
    renderHook(() => useDesignMargins());
    extend('a');
    await settle();
    expect(await leftOf(tray.id)).toBe(0);
    expectOk(await saveDesign({ ...tray, params: edited }));
    await waitFor(async () => expect(await leftOf(tray.id)).toBe(8), { timeout: 3000 });
    expect(useDesignerStore.getState().params.overhang?.left).toBe(8);
  });
});
