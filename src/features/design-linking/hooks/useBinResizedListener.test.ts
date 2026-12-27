import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useBinResizedListener } from './useBinResizedListener';
import { useLinkingStore } from '../store';
import { useDesignerStore } from '@/features/bin-designer/store';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_FLOOR_PATTERN_CONFIG,
} from '@/features/bin-designer/constants';
import { emitSyncEvent, onSyncEvent } from '@/shared/events/syncEventBus';
import type { DesignSavedEvent } from '@/shared/events/syncEventBus';
import * as MutationsContext from '@/shared/contexts/MutationsContext';
import * as UseCustomBins from '@/features/bin-designer/hooks/useCustomBins';
import { binId, designId, gridUnits, heightUnits } from '@/core/types';
import { ok, storageNotFound, storageUnavailable } from '@/core/result';
import { _resetSaversForTests, saveEdits } from '@/shared/pwa/saveBeforeReload';
import { designItem, inDesignOrder } from '@/features/bin-designer/hooks/designSaveGate';
import { useLayoutStore, useToastStore } from '@/core/store';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { loadDesign, saveDesign, writeDesignParams } from '@/features/bin-designer/storage';
import { err } from '@/core/result';
import { loadRegistry, upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
import type * as StorageModule from '@/features/bin-designer/storage';
import type { BinParams } from '@/features/bin-designer';
import { commandBus, createCqrsMutations } from '@/core/cqrs';
import { STAGING_ID } from '@/core/constants';
import type { LinkedSlantFacts } from '@/shared/utils/placedSlant';

vi.mock('@/shared/contexts/MutationsContext', () => ({
  useMutations: vi.fn(),
}));

vi.mock('@/features/bin-designer/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof StorageModule>()),
  loadDesign: vi.fn(),
  saveDesign: vi.fn(),
  writeDesignParams: vi.fn(),
}));

vi.mock('@/features/bin-designer/hooks/useCustomBins', () => ({
  useCustomBins: vi.fn(),
}));

const DESIGN = designId('design-1');

describe('useBinResizedListener', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(MutationsContext.useMutations).mockReturnValue({ updateBin: vi.fn() } as never);
    vi.mocked(UseCustomBins.useCustomBins).mockReturnValue([
      { id: DESIGN, name: 'Drawer Bin', width: 2, depth: 2, height: 4, updatedAt: '' },
    ]);
    useLinkingStore.setState({ pendingDesignerUpdated: null });
    useDesignerStore.setState({ currentDesignId: DESIGN, params: { ...DEFAULT_BIN_PARAMS } });
  });

  it('keeps the resized bin with the notice, so Edit Design opens on that placement', async () => {
    const saved = { id: DESIGN, name: 'Drawer Bin', updatedAt: '', params: DEFAULT_BIN_PARAMS };
    vi.mocked(loadDesign).mockResolvedValue(ok(saved) as never);
    vi.mocked(writeDesignParams).mockResolvedValue(ok({ saved, variants: [] }) as never);
    const { unmount } = renderHook(() => useBinResizedListener());

    emitSyncEvent({
      type: 'bin-resized',
      binId: binId('bin-7'),
      linkedDesignId: DESIGN,
      newDimensions: { width: 3, depth: 2, height: 4 },
      previousDimensions: { width: 2, depth: 2, height: 4 },
    });

    await vi.waitFor(() =>
      expect(useLinkingStore.getState().pendingDesignerUpdated).toEqual({
        binId: 'bin-7',
        designId: DESIGN,
        designName: 'Drawer Bin',
        clippedCutouts: 0,
        compartmentsTooSmall: false,
      })
    );
    unmount();
  });

  it.each([
    ['in storage', null],
    ['open in the designer', DESIGN],
  ])(
    "refuses the resize of a design %s when a sibling's support would not fit",
    async (_where, open) => {
      const setParams = vi.fn();
      useToastStore.setState({ toasts: [] });
      useDesignerStore.setState({ currentDesignId: open, setParams });
      vi.mocked(loadDesign).mockResolvedValue(
        ok({ id: DESIGN, name: 'Pens', params: { ...DEFAULT_BIN_PARAMS } }) as never
      );
      registerLinkedSlantResolver(() => ({
        config: { angleDeg: 45, side: 'back', endSupport: true },
        width: 2,
        depth: 1,
        height: 6,
      }));
      const linked = (id: string, x: number, height: number) =>
        createTestBin({
          id: binId(id),
          x: gridUnits(x),
          width: gridUnits(2),
          height: heightUnits(height),
          linkedDesignId: DESIGN,
        });
      useLayoutStore.setState({
        layout: createTestLayout({
          bins: [
            linked('bin-7', 0, 12),
            linked('sibling', 3, 6),
            createTestBin({
              id: binId('behind'),
              x: gridUnits(3),
              y: gridUnits(2),
              width: gridUnits(2),
            }),
          ],
        }),
      });
      const { unmount } = renderHook(() => useBinResizedListener());

      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-7'),
        linkedDesignId: DESIGN,
        newDimensions: { width: 2, depth: 1, height: 12 },
        previousDimensions: { width: 2, depth: 2, height: 4 },
      });

      await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
      expect(writeDesignParams).not.toHaveBeenCalled();
      expect(setParams).not.toHaveBeenCalled();
      registerLinkedSlantResolver(null);
      unmount();
    }
  );

  it.each<[string, string, typeof DESIGN | null, BinParams, number]>([
    ['in storage', 'size', null, DEFAULT_BIN_PARAMS, 33],
    ['open in the designer', 'size', DESIGN, DEFAULT_BIN_PARAMS, 33],
    [
      'in storage',
      'pattern',
      null,
      {
        ...DEFAULT_BIN_PARAMS,
        floorPattern: { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true },
      },
      17,
    ],
  ])(
    'puts the bin back when a design %s would pass the %s limit',
    async (_where, _limit, open, params, width) => {
      const setParams = vi.fn();
      const updateBin = vi.fn(() => ok(undefined));
      vi.mocked(MutationsContext.useMutations).mockReturnValue({ updateBin } as never);
      useToastStore.setState({ toasts: [] });
      useDesignerStore.setState({ currentDesignId: open, setParams, params });
      vi.mocked(loadDesign).mockResolvedValue(ok({ id: DESIGN, name: 'Long', params }) as never);
      useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });
      const { unmount } = renderHook(() => useBinResizedListener());

      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-7'),
        linkedDesignId: DESIGN,
        newDimensions: { width, depth: 32, height: 4 },
        previousDimensions: { width: 16, depth: 16, height: 4 },
      });

      await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
      expect(updateBin).toHaveBeenCalledWith('bin-7', { width: 16, depth: 16 });
      expect(writeDesignParams).not.toHaveBeenCalled();
      expect(setParams).not.toHaveBeenCalled();
      unmount();
    }
  );

  it('puts back every bin of the design that a multi-select resize took past the limit', async () => {
    const updateBin = vi.fn(() => ok(undefined));
    vi.mocked(MutationsContext.useMutations).mockReturnValue({ updateBin } as never);
    useToastStore.setState({ toasts: [] });
    useDesignerStore.setState({ currentDesignId: null });
    vi.mocked(loadDesign).mockResolvedValue(
      ok({ id: DESIGN, name: 'Long', params: { ...DEFAULT_BIN_PARAMS } }) as never
    );
    const bin = (id: string, width: number, linkedDesignId?: typeof DESIGN) =>
      createTestBin({
        id: binId(id),
        width: gridUnits(width),
        depth: gridUnits(32),
        linkedDesignId,
      });
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [
          bin('bin-7', 33, DESIGN),
          bin('bin-8', 33, DESIGN),
          bin('kept-size', 16, DESIGN),
          bin('unlinked', 33),
        ],
      }),
    });
    const { unmount } = renderHook(() => useBinResizedListener());

    emitSyncEvent({
      type: 'bin-resized',
      binId: binId('bin-7'),
      linkedDesignId: DESIGN,
      newDimensions: { width: 33, depth: 32, height: 4 },
      previousDimensions: { width: 16, depth: 16, height: 4 },
    });

    await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    const restore = { width: 16, depth: 16 };
    expect(updateBin.mock.calls).toEqual([
      ['bin-7', restore],
      ['bin-8', restore],
    ]);
    unmount();
  });

  it('keeps the height of each bin that a refused multi-select resize puts back', async () => {
    useToastStore.setState({ toasts: [] });
    useDesignerStore.setState({ currentDesignId: null });
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      floorPattern: { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true },
    };
    vi.mocked(loadDesign).mockResolvedValue(ok({ id: DESIGN, name: 'Long', params }) as never);
    const bin = (id: string, y: number, height: number) =>
      createTestBin({
        id: binId(id),
        y: gridUnits(y),
        width: gridUnits(17),
        depth: gridUnits(2),
        height: heightUnits(height),
        linkedDesignId: DESIGN,
      });
    useLayoutStore.setState({
      layout: createTestLayout({
        drawer: { width: gridUnits(20), depth: gridUnits(8), height: heightUnits(20) },
        bins: [bin('short', 0, 4), bin('tall', 3, 8)],
      }),
    });
    vi.mocked(MutationsContext.useMutations).mockReturnValue(createCqrsMutations(commandBus));
    const { unmount } = renderHook(() => useBinResizedListener());

    emitSyncEvent({
      type: 'bin-resized',
      binId: binId('short'),
      linkedDesignId: DESIGN,
      newDimensions: { width: 17, depth: 2, height: 4 },
      previousDimensions: { width: 16, depth: 2, height: 4 },
    });

    await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    const sizes = useLayoutStore
      .getState()
      .layout.bins.map((b) => [b.id, b.width, b.depth, b.height]);
    expect(sizes).toEqual([
      ['short', 16, 2, 4],
      ['tall', 16, 2, 8],
    ]);
    unmount();
  });

  it('saves a resize to 50 × 20 that fits the size limit', async () => {
    useDesignerStore.setState({ currentDesignId: null });
    useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });
    vi.mocked(loadDesign).mockResolvedValue(
      ok({ id: DESIGN, name: 'Long', params: { ...DEFAULT_BIN_PARAMS } }) as never
    );
    const variant = {
      id: 'variant',
      name: 'Long short',
      updatedAt: '',
      params: DEFAULT_BIN_PARAMS,
    };
    vi.mocked(writeDesignParams).mockResolvedValue(
      ok({
        saved: { id: DESIGN, name: 'Long', updatedAt: '' },
        variantsBefore: new Map(),
        variants: [variant],
      }) as never
    );
    const seen: DesignSavedEvent[] = [];
    const off = onSyncEvent<DesignSavedEvent>('design-saved', (event) => seen.push(event));
    const { unmount } = renderHook(() => useBinResizedListener());

    emitSyncEvent({
      type: 'bin-resized',
      binId: binId('bin-7'),
      linkedDesignId: DESIGN,
      newDimensions: { width: 50, depth: 20, height: 4 },
      previousDimensions: { width: 16, depth: 16, height: 4 },
    });

    await vi.waitFor(() => expect(writeDesignParams).toHaveBeenCalled());
    expect(vi.mocked(writeDesignParams).mock.calls[0][1]).toMatchObject({ width: 50, depth: 20 });
    await vi.waitFor(() => expect(seen.map((event) => event.designId)).toContain('variant'));
    off();
    unmount();
  });

  it.each([
    ['puts the design back', true],
    ['registers the stored size when putting it back fails', false],
  ])(
    'checks again once the design has saved, and %s if a bin took the cells meanwhile',
    async (_what, restores) => {
      useDesignerStore.setState({ currentDesignId: null });
      useToastStore.setState({ toasts: [] });
      localStorage.clear();
      upsertRegistryEntry({
        id: DESIGN,
        name: 'Pens',
        width: 2,
        depth: 1,
        height: 6,
        updatedAt: 'then',
      });
      registerLinkedSlantResolver(() => ({
        config: { angleDeg: 45, side: 'back', endSupport: true },
        width: 2,
        depth: 1,
        height: 6,
      }));
      const params = { ...DEFAULT_BIN_PARAMS };
      vi.mocked(loadDesign).mockResolvedValue(
        ok({ id: DESIGN, name: 'Pens', updatedAt: 'then', params }) as never
      );
      let finishSave: (result: unknown) => void = () => undefined;
      vi.mocked(writeDesignParams)
        .mockReturnValueOnce(
          new Promise((resolve) => {
            finishSave = resolve;
          }) as never
        )
        .mockResolvedValue(
          (restores
            ? ok({ saved: { id: DESIGN, name: 'Pens', updatedAt: 'now' }, variants: [] })
            : err({ code: 'STORAGE_WRITE_FAILED', message: 'full' })) as never
        );
      const resizedBin = createTestBin({
        id: binId('bin-7'),
        width: gridUnits(2),
        height: heightUnits(12),
        linkedDesignId: DESIGN,
      });
      useLayoutStore.setState({ layout: createTestLayout({ bins: [resizedBin] }) });
      const { unmount } = renderHook(() => useBinResizedListener());

      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-7'),
        linkedDesignId: DESIGN,
        newDimensions: { width: 2, depth: 1, height: 12 },
        previousDimensions: { width: 2, depth: 2, height: 4 },
      });

      await vi.waitFor(() => expect(writeDesignParams).toHaveBeenCalledTimes(1));
      const late = createTestBin({ id: binId('late'), y: gridUnits(2), width: gridUnits(2) });
      useLayoutStore.setState({ layout: createTestLayout({ bins: [resizedBin, late] }) });
      const seen: DesignSavedEvent[] = [];
      const off = onSyncEvent<DesignSavedEvent>('design-saved', (event) => seen.push(event));
      const tall = { ...params, height: 12 };
      vi.mocked(loadDesign).mockResolvedValue(
        ok({ id: DESIGN, name: 'Pens', updatedAt: 'now', params: tall }) as never
      );
      finishSave(
        ok({
          saved: { id: DESIGN, name: 'Pens', updatedAt: 'now', params: tall },
          variantsBefore: new Map(),
          variants: [{ id: 'variant', name: 'Pens short', updatedAt: 'now', params: tall }],
        })
      );

      await vi.waitFor(() => expect(writeDesignParams).toHaveBeenCalledTimes(2));
      expect(vi.mocked(writeDesignParams).mock.calls[1][1]).toBe(params);
      await vi.waitFor(() =>
        expect(loadRegistry()[0]).toMatchObject(
          restores ? { height: 6, updatedAt: 'then' } : { height: 12, updatedAt: 'now' }
        )
      );
      await vi.waitFor(() =>
        expect(useToastStore.getState().toasts).toHaveLength(restores ? 1 : 2)
      );
      off();
      expect(seen.map((event) => event.designId)).toEqual(restores ? [] : ['variant']);
      registerLinkedSlantResolver(null);
      unmount();
    }
  );

  describe('the cascade to siblings', () => {
    const BACK = { angleDeg: 45, side: 'back' as const, endSupport: true };
    let facts: LinkedSlantFacts = {};
    const linked = (id: string, x: number, y: number, width: number, depth: number) =>
      createTestBin({
        id: binId(id),
        x: gridUnits(x),
        y: gridUnits(y),
        width: gridUnits(width),
        depth: gridUnits(depth),
        height: heightUnits(6),
        linkedDesignId: DESIGN,
      });
    const bin = (id: string) => useLayoutStore.getState().layout.bins.find((b) => b.id === id);

    // Made 1x3, `ahead` would stand its support on the cell `behind` covers
    // until `behind` has narrowed too; the layout lists `ahead` first.
    beforeEach(() => {
      useDesignerStore.setState({ currentDesignId: null });
      useToastStore.setState({ toasts: [] });
      localStorage.clear();
      facts = { config: BACK, width: 2, depth: 1, height: 6 };
      registerLinkedSlantResolver(() => facts);
      vi.mocked(loadDesign).mockResolvedValue(
        ok({
          id: DESIGN,
          name: 'Pens',
          updatedAt: 'then',
          params: { ...DEFAULT_BIN_PARAMS },
        }) as never
      );
      vi.mocked(writeDesignParams).mockImplementation(async () => {
        facts = { config: BACK, width: 1, depth: 3, height: 6 };
        return ok({ saved: { id: DESIGN, name: 'Pens', updatedAt: 'now' }, variants: [] }) as never;
      });
      useLayoutStore.setState({
        layout: createTestLayout({
          drawer: { width: gridUnits(8), depth: gridUnits(8), height: heightUnits(20) },
          bins: [
            linked('resized', 6, 0, 1, 3),
            linked('ahead', 1, 0, 2, 1),
            linked('behind', 0, 3, 2, 1),
            // Placement ignores the stash, so ordering must too.
            { ...linked('stashed', 0, 2, 2, 1), layerId: STAGING_ID },
          ],
        }),
      });
    });

    const resize = (): void =>
      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('resized'),
        linkedDesignId: DESIGN,
        newDimensions: { width: 1, depth: 3, height: 6 },
        previousDimensions: { width: 2, depth: 2, height: 4 },
      });

    it('resizes every sibling, in an order where none waits on another', async () => {
      vi.mocked(MutationsContext.useMutations).mockReturnValue(createCqrsMutations(commandBus));
      const { unmount } = renderHook(() => useBinResizedListener());

      resize();

      await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
      expect(useToastStore.getState().toasts[0].type).toBe('success');
      for (const id of ['ahead', 'behind', 'stashed'])
        expect(bin(id)).toMatchObject({ width: 1, depth: 3 });
      registerLinkedSlantResolver(null);
      unmount();
    });

    it('asks about a sibling that cannot fit under the name that the resize gave the design', async () => {
      vi.mocked(writeDesignParams).mockResolvedValue(
        ok({ saved: { id: DESIGN, name: '1×3×6 Bin', updatedAt: 'now' }, variants: [] }) as never
      );
      useLayoutStore.setState((state) => ({
        layout: {
          ...state.layout,
          bins: [linked('resized', 6, 0, 1, 3), linked('top', 0, 7, 2, 1)],
        },
      }));
      const { unmount } = renderHook(() => useBinResizedListener());

      resize();

      await vi.waitFor(() =>
        expect(useLinkingStore.getState().pendingSync).toMatchObject({ designName: '1×3×6 Bin' })
      );
      registerLinkedSlantResolver(null);
      unmount();
    });

    it('says which siblings kept their size instead of reporting success', async () => {
      const updateBin = vi.fn((id: string) =>
        id === 'ahead'
          ? err({ code: 'VALIDATION_COLLISION', message: 'taken' } as never)
          : ok(undefined)
      );
      vi.mocked(MutationsContext.useMutations).mockReturnValue({ updateBin } as never);
      const { unmount } = renderHook(() => useBinResizedListener());

      resize();

      await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
      const [toast] = useToastStore.getState().toasts;
      expect(toast.type).toBe('info');
      expect(toast.message).toBe(
        'Updated design and 2 linked bins. 1 bin kept its old size because there was no room'
      );
      const order = updateBin.mock.calls.map(([id]) => id);
      expect(order.indexOf('behind')).toBeLessThan(order.indexOf('ahead'));
      registerLinkedSlantResolver(null);
      unmount();
    });
  });

  describe('an imported model', () => {
    const IMPORTED = designId('imported-1');
    const envelope = { width: 2, depth: 2, gridUnitMm: 42 };
    const structure = { kind: 'importedMesh' as const, heightUnits: 4 };

    beforeEach(() => {
      useDesignerStore.setState({ currentDesignId: null });
      useToastStore.setState({ toasts: [] });
      localStorage.clear();
      vi.mocked(UseCustomBins.useCustomBins).mockReturnValue([
        {
          id: IMPORTED,
          name: 'Scanned tray',
          width: 2,
          depth: 2,
          height: 4,
          kind: 'importedMesh',
          updatedAt: '',
        },
      ]);
      vi.mocked(loadDesign).mockResolvedValue(
        ok({
          id: IMPORTED,
          name: 'Scanned tray',
          updatedAt: 'then',
          kind: 'importedMesh',
          envelope,
          structure,
        }) as never
      );
      vi.mocked(saveDesign).mockImplementation(
        async (design) => ok({ ...design, updatedAt: 'now' }) as never
      );
    });

    const widen = (): void =>
      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-1'),
        linkedDesignId: IMPORTED,
        newDimensions: { width: 3, depth: 2, height: 4 },
        previousDimensions: { width: 2, depth: 2, height: 4 },
      });

    it.each([
      ['is stored', true],
      ['is refused', false],
    ])('makes a reload wait until the new footprint %s', async (_how, isStored) => {
      _resetSaversForTests();
      let answer: () => void = () => {};
      vi.mocked(saveDesign).mockImplementationOnce(
        (design) =>
          new Promise((resolve) => {
            answer = () =>
              resolve(isStored ? (ok(design) as never) : err(storageUnavailable('indexedDB')));
          })
      );
      const { unmount } = renderHook(() => useBinResizedListener());
      widen();
      const reloads = vi.fn();
      const saved = saveEdits().then(reloads);
      await vi.waitFor(() => expect(saveDesign).toHaveBeenCalledOnce());
      expect(reloads).not.toHaveBeenCalled();
      answer();
      await saved;
      expect(reloads).toHaveBeenCalledWith(isStored);
      unmount();
      _resetSaversForTests();
    });

    it('lets a reload pass after a resize of a model that is gone', async () => {
      _resetSaversForTests();
      vi.mocked(loadDesign).mockResolvedValue(err(storageNotFound(IMPORTED)));
      const { unmount } = renderHook(() => useBinResizedListener());
      widen();
      expect(await saveEdits()).toBe(true);
      unmount();
    });

    it("stores the new footprint after the designer's save of the same model", async () => {
      let endSave: () => void = () => {};
      void inDesignOrder(designItem(IMPORTED), () => new Promise<void>((end) => (endSave = end)));
      const { unmount } = renderHook(() => useBinResizedListener());
      widen();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(loadDesign).not.toHaveBeenCalled();
      endSave();
      await vi.waitFor(() => expect(saveDesign).toHaveBeenCalledOnce());
      unmount();
    });

    it('keeps the new size as the design footprint, so the layout does not size it back', async () => {
      const saved: DesignSavedEvent[] = [];
      const off = onSyncEvent<DesignSavedEvent>('design-saved', (e) => saved.push(e));
      const { unmount } = renderHook(() => useBinResizedListener());

      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-1'),
        linkedDesignId: IMPORTED,
        newDimensions: { width: 3, depth: 2, height: 5 },
        previousDimensions: { width: 2, depth: 2, height: 4 },
      });

      await vi.waitFor(() => expect(saved).toHaveLength(1));
      expect(vi.mocked(saveDesign).mock.calls[0][0]).toMatchObject({
        envelope: { ...envelope, width: 3, depth: 2 },
        structure: { ...structure, heightUnits: 5 },
      });
      expect(writeDesignParams).not.toHaveBeenCalled();
      expect(loadRegistry().find((r) => r.id === IMPORTED)).toMatchObject({
        width: 3,
        depth: 2,
        height: 5,
        kind: 'importedMesh',
      });
      expect(saved[0]).toMatchObject({
        designId: IMPORTED,
        dimensions: { width: 3, depth: 2, height: 5 },
      });
      off();
      unmount();
    });

    const savedEvents = (): { events: DesignSavedEvent[]; off: () => void } => {
      const events: DesignSavedEvent[] = [];
      const off = onSyncEvent<DesignSavedEvent>('design-saved', (e) => events.push(e));
      return { events, off };
    };

    it('keeps a quarter-turned placement turned, in the design axes', async () => {
      vi.mocked(loadDesign).mockResolvedValue(
        ok({
          id: IMPORTED,
          name: 'Scanned tray',
          updatedAt: 'then',
          kind: 'importedMesh',
          envelope: { ...envelope, width: 2, depth: 3 },
          structure,
        }) as never
      );
      const { events, off } = savedEvents();
      const { unmount } = renderHook(() => useBinResizedListener());

      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-1'),
        linkedDesignId: IMPORTED,
        newDimensions: { width: 3, depth: 2, height: 6 },
        previousDimensions: { width: 3, depth: 2, height: 4 },
      });

      await vi.waitFor(() => expect(events).toHaveLength(1));
      expect(vi.mocked(saveDesign).mock.calls[0][0]).toMatchObject({
        envelope: { width: 2, depth: 3 },
        structure: { heightUnits: 6 },
      });
      expect(events[0].dimensions).toEqual({ width: 2, depth: 3, height: 6 });
      off();
      unmount();
    });

    it('keeps the footprint within the limits that sync accepts', async () => {
      const { events, off } = savedEvents();
      const { unmount } = renderHook(() => useBinResizedListener());

      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-1'),
        linkedDesignId: IMPORTED,
        newDimensions: { width: 50, depth: 40, height: 4 },
        previousDimensions: { width: 2, depth: 2, height: 4 },
      });

      await vi.waitFor(() => expect(events).toHaveLength(1));
      // Sync holds an imported model's envelope to 24 units a side.
      expect(events[0].dimensions).toEqual({ width: 24, depth: 24, height: 4 });
      off();
      unmount();
    });

    it('saves a resize that lands during a save, and announces only the newest', async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      vi.mocked(saveDesign).mockImplementationOnce(async (design) => {
        await gate;
        return ok({ ...design, updatedAt: 'now' }) as never;
      });
      const { events, off } = savedEvents();
      const { unmount } = renderHook(() => useBinResizedListener());
      const resize = (width: number, from: number): void =>
        emitSyncEvent({
          type: 'bin-resized',
          binId: binId('bin-1'),
          linkedDesignId: IMPORTED,
          newDimensions: { width, depth: 2, height: 4 },
          previousDimensions: { width: from, depth: 2, height: 4 },
        });

      resize(3, 2);
      await vi.waitFor(() => expect(saveDesign).toHaveBeenCalledTimes(1));
      resize(4, 3);
      release();

      await vi.waitFor(() => expect(events).toHaveLength(1));
      expect(saveDesign).toHaveBeenCalledTimes(2);
      expect(events[0].dimensions).toEqual({ width: 4, depth: 2, height: 4 });
      expect(loadRegistry().find((r) => r.id === IMPORTED)?.width).toBe(4);
      off();
      unmount();
    });

    it('keeps a turned placement turned across resizes that wait for a save', async () => {
      // Storage that remembers each write, so every load sees the one before.
      let stored = {
        id: IMPORTED,
        name: 'Scanned tray',
        updatedAt: 'then',
        kind: 'importedMesh',
        envelope: { ...envelope, width: 2, depth: 3 },
        structure,
      };
      vi.mocked(loadDesign).mockImplementation(async () => ok(stored) as never);
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let first = true;
      vi.mocked(saveDesign).mockImplementation(async (design) => {
        if (first) {
          first = false;
          await gate;
        }
        stored = { ...(design as unknown as typeof stored), updatedAt: 'now' };
        return ok(stored) as never;
      });
      const { events, off } = savedEvents();
      const { unmount } = renderHook(() => useBinResizedListener());
      const resize = (width: number, from: number): void =>
        emitSyncEvent({
          type: 'bin-resized',
          binId: binId('bin-1'),
          linkedDesignId: IMPORTED,
          newDimensions: { width, depth: 2, height: 4 },
          previousDimensions: { width: from, depth: 2, height: 4 },
        });

      resize(4, 3);
      await vi.waitFor(() => expect(saveDesign).toHaveBeenCalledTimes(1));
      resize(5, 4);
      resize(6, 5);
      release();

      await vi.waitFor(() => expect(events).toHaveLength(1));
      expect(stored.envelope).toMatchObject({ width: 2, depth: 6 });
      expect(events[0].dimensions).toEqual({ width: 2, depth: 6, height: 4 });
      off();
      unmount();
    });

    it('decides the turn for each bin when two placements wait for one save', async () => {
      let stored = {
        id: IMPORTED,
        name: 'Scanned tray',
        updatedAt: 'then',
        kind: 'importedMesh',
        envelope: { ...envelope, width: 2, depth: 3 },
        structure,
      };
      vi.mocked(loadDesign).mockImplementation(async () => ok(stored) as never);
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let first = true;
      vi.mocked(saveDesign).mockImplementation(async (design) => {
        if (first) {
          first = false;
          await gate;
        }
        stored = { ...(design as unknown as typeof stored), updatedAt: 'now' };
        return ok(stored) as never;
      });
      const { events, off } = savedEvents();
      const { unmount } = renderHook(() => useBinResizedListener());

      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-upright'),
        linkedDesignId: IMPORTED,
        newDimensions: { width: 2, depth: 3, height: 5 },
        previousDimensions: { width: 2, depth: 3, height: 4 },
      });
      await vi.waitFor(() => expect(saveDesign).toHaveBeenCalledTimes(1));
      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-turned'),
        linkedDesignId: IMPORTED,
        newDimensions: { width: 3, depth: 2, height: 6 },
        previousDimensions: { width: 3, depth: 2, height: 4 },
      });
      release();

      await vi.waitFor(() => expect(events).toHaveLength(1));
      expect(stored.envelope).toMatchObject({ width: 2, depth: 3 });
      expect(events[0].dimensions).toEqual({ width: 2, depth: 3, height: 6 });
      off();
      unmount();
    });

    it("decides a waiting sibling's turn against the design as the run found it", async () => {
      let stored = {
        id: IMPORTED,
        name: 'Scanned tray',
        updatedAt: 'then',
        kind: 'importedMesh',
        envelope: { ...envelope, width: 2, depth: 3 },
        structure,
      };
      vi.mocked(loadDesign).mockImplementation(async () => ok(stored) as never);
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const envelopes: { width: number; depth: number }[] = [];
      let first = true;
      vi.mocked(saveDesign).mockImplementation(async (design) => {
        if (first) {
          first = false;
          await gate;
        }
        stored = { ...(design as unknown as typeof stored), updatedAt: 'now' };
        envelopes.push({ width: stored.envelope.width, depth: stored.envelope.depth });
        return ok(stored) as never;
      });
      const { events, off } = savedEvents();
      const { unmount } = renderHook(() => useBinResizedListener());

      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-upright'),
        linkedDesignId: IMPORTED,
        newDimensions: { width: 4, depth: 3, height: 4 },
        previousDimensions: { width: 2, depth: 3, height: 4 },
      });
      await vi.waitFor(() => expect(saveDesign).toHaveBeenCalledTimes(1));
      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-turned'),
        linkedDesignId: IMPORTED,
        newDimensions: { width: 3, depth: 2, height: 6 },
        previousDimensions: { width: 3, depth: 2, height: 4 },
      });
      release();

      await vi.waitFor(() => expect(events).toHaveLength(1));
      expect(envelopes).toEqual([
        { width: 4, depth: 3 },
        // The width of the first bin stays: this one changed its height only.
        { width: 4, depth: 3 },
      ]);
      off();
      unmount();
    });

    it('updates the footprint in the designer too, when the designer holds that model', async () => {
      useDesignerStore.setState({
        currentDesignId: IMPORTED,
        itemKind: 'importedMesh',
        envelope: { ...envelope } as never,
        structure: { ...structure } as never,
      });
      const { unmount } = renderHook(() => useBinResizedListener());

      emitSyncEvent({
        type: 'bin-resized',
        binId: binId('bin-1'),
        linkedDesignId: IMPORTED,
        newDimensions: { width: 3, depth: 3, height: 6 },
        previousDimensions: { width: 2, depth: 2, height: 4 },
      });

      await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
      const designer = useDesignerStore.getState();
      expect(designer.envelope).toMatchObject({ width: 3, depth: 3 });
      expect(designer.structure).toMatchObject({ heightUnits: 6 });
      expect(useLinkingStore.getState().pendingDesignerUpdated).toBeNull();
      useDesignerStore.setState({ itemKind: 'bin', envelope: null, structure: null });
      unmount();
    });
  });
});
