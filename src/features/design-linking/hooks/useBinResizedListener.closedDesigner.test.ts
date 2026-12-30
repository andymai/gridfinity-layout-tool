import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { commandBus, createCqrsMutations } from '@/core/cqrs';
import { useLayoutStore, useToastStore } from '@/core/store';
import { binId, gridUnits, heightUnits } from '@/core/types';
import type { Bin, DesignId } from '@/core/types';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_FLOOR_PATTERN_CONFIG,
} from '@/features/bin-designer/constants';
import {
  _resetDesignSaveGate,
  holdUnsavedEdit,
  settleDesignSaves,
  takeUnsavedEdit,
  trackDesignWrite,
} from '@/features/bin-designer/hooks/designSaveGate';
import { loadDesign, saveDesign } from '@/features/bin-designer/storage';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { registerDesign, useDesignerStore } from '@/features/bin-designer/store';
import { err, storageUnavailable } from '@/core/result';
import * as MutationsContext from '@/shared/contexts/MutationsContext';
import { emitSyncEvent } from '@/shared/events/syncEventBus';
import { _resetSaversForTests, saveEdits } from '@/shared/pwa/saveBeforeReload';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import type { Cutout } from '@/shared/types/bin';
import type { CellMask } from '@/shared/utils/cellMask';
import type { SavedDesign } from '@/features/bin-designer/types';
import { validateDesignerShare } from '../../../../api/_lib/designerValidation.js';
import { useLinkingStore } from '../store';
import { useBinLinking } from './useBinLinking';
import { useBinResizedListener } from './useBinResizedListener';
import { useDesignSavedListener } from './useDesignSavedListener';

vi.mock('@/shared/contexts/MutationsContext', () => ({ useMutations: vi.fn() }));

/** The layout page: leaving it for the designer unmounts both listeners. */
function openLayoutPage(): () => void {
  return renderHook(() => {
    useDesignSavedListener();
    useBinResizedListener();
  }).unmount;
}

const SIZE = { width: 2, depth: 2, height: 3 };
const WIDER = { ...SIZE, width: 3 };

describe('a resize of a bin whose design the closed designer still holds', () => {
  let id: DesignId;

  beforeEach(async () => {
    resetAllStores();
    _resetDesignSaveGate();
    _resetSaversForTests();
    useLinkingStore.setState({
      pendingDesignerUpdated: null,
      pendingSync: null,
    });
    vi.mocked(MutationsContext.useMutations).mockReturnValue(createCqrsMutations(commandBus));
    const design = expectOk(
      await saveDesign({
        name: '2×2×3 Bin',
        params: { ...DEFAULT_BIN_PARAMS, ...SIZE },
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    id = design.id;
    registerDesign(design);
    useDesignerStore.getState().loadDesign(design);
    const linked = (name: string, x: number) =>
      createTestBin({
        id: binId(name),
        x: gridUnits(x),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        linkedDesignId: id,
      });
    useLayoutStore.setState({
      layout: createTestLayout({ bins: [linked('a', 0), linked('b', 4)] }),
    });
  });

  function resize(newDimensions: typeof SIZE, previousDimensions = SIZE): void {
    createCqrsMutations(commandBus).updateBin(binId('a'), {
      width: gridUnits(newDimensions.width),
    });
    emitSyncEvent({
      type: 'bin-resized',
      binId: binId('a'),
      linkedDesignId: id,
      newDimensions,
      previousDimensions,
    });
  }

  const widths = () => useLayoutStore.getState().layout.bins.map((bin) => bin.width);
  const storedWidth = async () => expectOk(await loadDesign(id)).params?.width;

  it('keeps the new size when the person goes to the designer and comes back', async () => {
    const leave = openLayoutPage();
    resize(WIDER);
    leave();
    await settleDesignSaves();

    const close = openLayoutPage();

    expect(await storedWidth()).toBe(3);
    expect(widths()).toEqual([3, 3]);
    close();
  });

  it('resizes the other bins of the design at once', async () => {
    const leave = openLayoutPage();
    resize(WIDER);
    await waitFor(() => expect(widths()).toEqual([3, 3]));
    leave();
  });

  it.each([
    { kind: 'a normal design', spacer: false, designHeight: 3, height: 2 },
    { kind: 'a spacer of 1u', spacer: true, designHeight: 1, height: 1 },
  ])(
    'stores a height of $height when a 1u bin of $kind gets wider',
    async ({ spacer, designHeight, height }) => {
      const base = { ...DEFAULT_BIN_PARAMS.base, spacer };
      const params = { ...DEFAULT_BIN_PARAMS, ...SIZE, height: designHeight, base };
      registerDesign(expectOk(await DesignerStorage.updateDesignParams(id, params)));
      useLayoutStore.setState(({ layout }) => ({
        layout: { ...layout, bins: layout.bins.map((bin) => ({ ...bin, height: heightUnits(1) })) },
      }));
      const leave = openLayoutPage();
      resize({ ...WIDER, height: 1 }, { ...SIZE, height: 1 });
      await settleDesignSaves();
      await waitFor(() => expect(widths()).toEqual([3, 3]));

      const stored = expectOk(await loadDesign(id)).params;
      expect(stored).toMatchObject({ ...WIDER, height });
      const design = { type: 'designer', version: 1, params: stored };
      expect(validateDesignerShare(design, 2000)).toMatchObject({ valid: true });
      const { bins } = useLayoutStore.getState().layout;
      expect(bins.map((bin) => bin.height)).toEqual([height, height]);
      leave();
    }
  );

  it('stores the last of several quick resizes', async () => {
    const leave = openLayoutPage();
    resize(WIDER);
    resize({ ...SIZE, width: 4 }, WIDER);
    await waitFor(() => expect(widths()).toEqual([4, 4]));
    expect(await storedWidth()).toBe(4);
    await waitFor(() => expect(useDesignerStore.getState().designName).toBe('4×2×3 Bin'));
    leave();
  });

  it.each([
    { edit: 'a new height', to: { width: 1, depth: 3, height: 6 }, design: [3, 1, 6] },
    { edit: 'a new depth', to: { width: 1, depth: 4, height: 3 }, design: [4, 1, 3] },
  ])('keeps the design in its own axes when a turned bin gets $edit', async ({ to, design }) => {
    const turned = { width: 1, depth: 3, height: 3 };
    const params = { ...DEFAULT_BIN_PARAMS, width: 3, depth: 1, height: 3 };
    expectOk(await DesignerStorage.updateDesignParams(id, params));
    registerDesign(expectOk(await loadDesign(id)));
    const asPlaced = ({ width, depth, height }: typeof turned) => ({
      width: gridUnits(width),
      depth: gridUnits(depth),
      height: heightUnits(height),
    });
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        bins: state.layout.bins.map((bin) => ({ ...bin, ...asPlaced(turned) })),
      },
    }));
    const leave = openLayoutPage();
    createCqrsMutations(commandBus).updateBin(binId('a'), asPlaced(to));
    emitSyncEvent({
      type: 'bin-resized',
      binId: binId('a'),
      linkedDesignId: id,
      newDimensions: to,
      previousDimensions: turned,
    });
    await settleDesignSaves();
    leave();

    const stored = expectOk(await loadDesign(id)).params;
    expect([stored?.width, stored?.depth, stored?.height]).toEqual(design);
    const { bins } = useLayoutStore.getState().layout;
    expect(bins.map(({ width, depth, height }) => ({ width, depth, height }))).toEqual([to, to]);
  });

  it.each([
    { name: 'a height', first: 'a', edit: { height: 6 }, size: [4, 1, 6] },
    { name: 'the same side', first: 'a', edit: { depth: 5 }, size: [5, 1, 3] },
    { name: 'the other side', first: 'a', edit: { width: 2 }, size: [4, 2, 3] },
    { name: 'the next step', first: 'b', edit: { depth: 5 }, size: [5, 1, 3] },
  ])('puts $name of a turned bin on top of a resize that is still saving', async (second) => {
    const size = { width: 3, depth: 1, height: 3 };
    expectOk(await DesignerStorage.updateDesignParams(id, { ...DEFAULT_BIN_PARAMS, ...size }));
    registerDesign(expectOk(await loadDesign(id)));
    const placed = (name: string, y: number, width: number, depth: number) =>
      createTestBin({
        id: binId(name),
        y: gridUnits(y),
        width: gridUnits(width),
        depth: gridUnits(depth),
        height: heightUnits(3),
        linkedDesignId: id,
      });
    useLayoutStore.setState({
      layout: createTestLayout({
        drawer: { width: gridUnits(8), depth: gridUnits(8), height: heightUnits(20) },
        bins: [placed('a', 0, 3, 1), placed('b', 2, 1, 3)],
      }),
    });
    const leave = openLayoutPage();
    const change = (name: string, from: typeof size, to: Partial<typeof size>): void => {
      const next = { ...from, ...to };
      createCqrsMutations(commandBus).updateBin(binId(name), {
        width: gridUnits(next.width),
        depth: gridUnits(next.depth),
        height: heightUnits(next.height),
      });
      emitSyncEvent({
        type: 'bin-resized',
        binId: binId(name),
        linkedDesignId: id,
        newDimensions: next,
        previousDimensions: from,
      });
    };

    const turned = { width: 1, depth: 3, height: 3 };
    if (second.first === 'a') change('a', size, { width: 4 });
    else change('b', turned, { depth: 4 });
    change('b', second.first === 'a' ? turned : { ...turned, depth: 4 }, second.edit);
    await settleDesignSaves();
    leave();

    const [width, depth, height] = second.size;
    expect(expectOk(await loadDesign(id)).params).toMatchObject({ width, depth, height });
    expect(useLayoutStore.getState().layout.bins).toMatchObject([
      { width, depth, height },
      { width: depth, depth: width, height },
    ]);
  });

  describe('a turned bin that missed a size of its design', () => {
    const placed = (name: string, x: number, y: number, width: number, depth: number) =>
      createTestBin({
        id: binId(name),
        x: gridUnits(x),
        y: gridUnits(y),
        width: gridUnits(width),
        depth: gridUnits(depth),
        height: heightUnits(3),
        linkedDesignId: id,
      });
    const lay = (drawer: { width: number; depth: number }, bins: Bin[]): void =>
      useLayoutStore.setState({
        layout: createTestLayout({
          drawer: {
            width: gridUnits(drawer.width),
            depth: gridUnits(drawer.depth),
            height: heightUnits(20),
          },
          bins,
        }),
      });
    const change = (name: string, from: typeof SIZE, to: Partial<typeof SIZE>): void => {
      const next = { ...from, ...to };
      const { updateBin } = createCqrsMutations(commandBus);
      const { width, depth, height } = next;
      const size = { width: gridUnits(width), depth: gridUnits(depth) };
      expectOk(updateBin(binId(name), { ...size, height: heightUnits(height) }));
      emitSyncEvent({
        type: 'bin-resized',
        binId: binId(name),
        linkedDesignId: id,
        newDimensions: next,
        previousDimensions: from,
      });
    };
    const footprints = () =>
      useLayoutStore.getState().layout.bins.map((bin) => `${bin.width}x${bin.depth}`);
    const prompt = () => useLinkingStore.getState().pendingSync;
    const wide = { width: 3, depth: 1, height: 3 };

    beforeEach(async () => {
      expectOk(await DesignerStorage.updateDesignParams(id, { ...DEFAULT_BIN_PARAMS, ...wide }));
      registerDesign(expectOk(await loadDesign(id)));
      useDesignerStore.setState({ currentDesignId: null });
    });

    it('asks about it when it has no room for its own new height and the new side', async () => {
      lay({ width: 8, depth: 3 }, [placed('a', 0, 0, 3, 1), placed('b', 6, 0, 1, 3)]);
      const leave = openLayoutPage();

      change('a', wide, { width: 4 });
      change('b', { width: 1, depth: 3, height: 3 }, { height: 6 });
      await settleDesignSaves();
      await waitFor(() => expect(prompt()).not.toBeNull());

      expect(expectOk(await loadDesign(id)).params).toMatchObject({ width: 4, height: 6 });
      expect(prompt()?.eligibility).toEqual([
        { binId: 'a', canSync: true },
        { binId: 'b', canSync: false, blockReason: 'out_of_bounds' },
      ]);
      leave();
    });

    it('asks about it, still turned, when its own new side leaves no room for the other', async () => {
      lay({ width: 8, depth: 3 }, [placed('a', 0, 0, 3, 1), placed('b', 4, 0, 1, 3)]);
      const leave = openLayoutPage();

      change('a', wide, { width: 4 });
      change('b', { width: 1, depth: 3, height: 3 }, { width: 2 });
      await settleDesignSaves();
      await waitFor(() => expect(prompt()).not.toBeNull());

      expect(expectOk(await loadDesign(id)).params).toMatchObject({ width: 4, depth: 2 });
      expect(footprints()).toEqual(['4x1', '2x3']);
      expect(prompt()?.eligibility).toEqual([
        { binId: 'a', canSync: true },
        { binId: 'b', canSync: false, blockReason: 'out_of_bounds' },
      ]);

      lay({ width: 8, depth: 4 }, useLayoutStore.getState().layout.bins);
      const linking = renderHook(() => useBinLinking());
      await act(() => linking.result.current.executeSyncFromDesign([binId('a'), binId('b')], id));
      expect(footprints()).toEqual(['4x2', '2x4']);
      linking.unmount();
      leave();
    });

    it('keeps its turn when a second resize comes before the prompt has an answer', async () => {
      lay({ width: 8, depth: 6 }, [
        placed('a', 0, 0, 3, 1),
        placed('turned', 7, 0, 1, 3),
        placed('edge', 4, 5, 3, 1),
      ]);
      const leave = openLayoutPage();

      change('a', wide, { width: 4 });
      createCqrsMutations(commandBus).updateBin(binId('edge'), { x: gridUnits(5) });
      await waitFor(() => expect(prompt()?.comparison.design.width).toBe(4));
      change('a', { ...wide, width: 4 }, { width: 5 });
      await waitFor(() => expect(prompt()?.comparison.design.width).toBe(5));

      expect(prompt()?.eligibility).toMatchObject([
        { binId: 'turned', canSync: true },
        { binId: 'edge', canSync: false },
      ]);
      const linking = renderHook(() => useBinLinking());
      await act(() => linking.result.current.executeSyncFromDesign([binId('turned')], id));
      expect(footprints()).toEqual(['5x1', '1x5', '3x1']);
      linking.unmount();
      leave();
    });

    it('keeps its turn when the design gets another side in the designer', async () => {
      lay({ width: 8, depth: 8 }, [placed('upright', 0, 0, 3, 1), placed('turned', 7, 0, 1, 3)]);
      openLayoutPage()();

      const params = { ...DEFAULT_BIN_PARAMS, ...wide, width: 4 };
      expectOk(await DesignerStorage.updateDesignParams(id, params));
      registerDesign(expectOk(await loadDesign(id)));
      const leave = openLayoutPage();

      expect(footprints()).toEqual(['4x1', '1x4']);
      leave();
    });

    it('does not turn an upright bin when both sides of the design change', async () => {
      lay({ width: 8, depth: 8 }, [placed('upright', 0, 0, 3, 1)]);
      const params = { ...DEFAULT_BIN_PARAMS, ...wide, width: 1, depth: 4 };
      expectOk(await DesignerStorage.updateDesignParams(id, params));
      registerDesign(expectOk(await loadDesign(id)));

      const leave = openLayoutPage();

      expect(footprints()).toEqual(['1x4']);
      leave();
    });
  });

  it('shows the name in the designer that the new size gave the design', async () => {
    const leave = openLayoutPage();
    resize(WIDER);
    await settleDesignSaves();
    await waitFor(() => expect(useDesignerStore.getState().designName).toBe('3×2×3 Bin'));
    expect(expectOk(await loadDesign(id)).name).toBe('3×2×3 Bin');
    leave();
  });

  it('keeps a newer save of another tab or device, and gives it the new size', async () => {
    const newer = { ...DEFAULT_BIN_PARAMS, ...SIZE, depth: 4, wallThickness: 2.4 };
    expectOk(await DesignerStorage.updateDesignParams(id, newer));
    const leave = openLayoutPage();
    resize(WIDER);
    await settleDesignSaves();
    expect(expectOk(await loadDesign(id)).params).toMatchObject({ ...WIDER, wallThickness: 2.4 });
    expect(useDesignerStore.getState().params).toMatchObject({ ...WIDER, wallThickness: 2.4 });
    expect(expectOk(await loadDesign(id)).name).toBe('3×2×3 Bin');
    expect(useDesignerStore.getState().designName).toBe('3×2×3 Bin');
    leave();
  });

  const cutout: Cutout = {
    id: 'pocket',
    shape: 'rectangle',
    x: 60,
    y: 10,
    width: 15,
    depth: 15,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    groupId: null,
    label: '',
  };

  const cut = { ...DEFAULT_BIN_PARAMS, ...SIZE, cutouts: [cutout] };
  const NARROW = { ...SIZE, width: 1 };

  async function storeCut(): Promise<SavedDesign> {
    return expectOk(await DesignerStorage.updateDesignParams(id, cut));
  }

  it('keeps the new size of a design with a cutout after a visit to the designer', async () => {
    useDesignerStore.getState().loadDesign(await storeCut());
    const leave = openLayoutPage();
    resize(WIDER);
    leave();
    await settleDesignSaves();
    const close = openLayoutPage();
    expect(expectOk(await loadDesign(id)).params).toMatchObject({ ...WIDER, cutouts: [cutout] });
    expect(widths()).toEqual([3, 3]);
    close();
  });

  it('says in the notice how many cutouts a smaller size clips, and keeps them as drawn', async () => {
    useDesignerStore.getState().loadDesign(await storeCut());
    const leave = openLayoutPage();
    resize(NARROW);
    await waitFor(() =>
      expect(useLinkingStore.getState().pendingDesignerUpdated?.clippedCutouts).toBe(1)
    );
    await settleDesignSaves();
    expect(expectOk(await loadDesign(id)).params).toMatchObject({ ...NARROW, cutouts: [cutout] });
    leave();
  });

  it('gives a newer save with a cutout the new size too', async () => {
    await storeCut();
    const leave = openLayoutPage();
    resize(WIDER);
    await settleDesignSaves();
    expect(expectOk(await loadDesign(id)).params).toMatchObject({ ...WIDER, cutouts: [cutout] });
    leave();
  });

  describe('when the designer holds another design', () => {
    beforeEach(() => {
      useDesignerStore.setState({ currentDesignId: null });
    });

    const toasts = () => useToastStore.getState().toasts;

    it.each([
      ['the designer holds', true],
      ['the designer does not hold', false],
    ])('says when compartments get too small in a design that %s', async (_what, held) => {
      const cells = Array.from({ length: 8 }, (_, i) => i);
      const compartments = { ...DEFAULT_BIN_PARAMS.compartments, cols: 8, rows: 1, cells };
      const params = { ...DEFAULT_BIN_PARAMS, ...SIZE, compartments };
      expectOk(await DesignerStorage.updateDesignParams(id, params));
      if (held) useDesignerStore.setState({ currentDesignId: id });
      const leave = openLayoutPage();
      resize(NARROW);
      const notice = () => useLinkingStore.getState().pendingDesignerUpdated;
      await waitFor(() =>
        held
          ? expect(notice()?.compartmentsTooSmall).toBe(true)
          : expect(toasts()[0]?.message).toContain('The compartments are too small')
      );
      expect(await storedWidth()).toBe(1);
      leave();
    });

    it('resizes a design with compartments and a cutout', async () => {
      const compartments = { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] };
      expectOk(await DesignerStorage.updateDesignParams(id, { ...cut, compartments }));
      const leave = openLayoutPage();
      resize(WIDER);
      await waitFor(() => expect(widths()).toEqual([3, 3]));
      expect(expectOk(await loadDesign(id)).params).toMatchObject({
        ...WIDER,
        cutouts: [cutout],
        compartments: { cells: [0, 1] },
      });
      expect(toasts()).toMatchObject([{ type: 'success' }]);
      expect(toasts()[0].action).toBeUndefined();
      leave();
    });

    it('grows a custom shape with the bin, in the design and in the layout', async () => {
      const cells: CellMask['cells'] = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0];
      const cellMask: CellMask = { cols: 4, rows: 4, cells };
      const shaped = { ...DEFAULT_BIN_PARAMS, ...SIZE, cellMask };
      registerDesign(expectOk(await DesignerStorage.updateDesignParams(id, shaped)));
      const leave = openLayoutPage();
      resize(WIDER);
      const shapes = () => useLayoutStore.getState().layout.bins.map((bin) => bin.cellMask?.cols);
      await waitFor(() => expect(shapes()).toEqual([6, 6]));
      expect(expectOk(await loadDesign(id)).params?.cellMask?.cols).toBe(6);
      leave();
    });

    it('says when a smaller size clips a cutout, and opens the design from there', async () => {
      await storeCut();
      const leave = openLayoutPage();
      resize(NARROW);
      await waitFor(() => expect(toasts()).toHaveLength(1));
      expect(await storedWidth()).toBe(1);
      expect(toasts()[0].message).toBe('Updated design and 1 linked bin. 1 cutout will be clipped');
      expect(toasts()[0].action?.label).toBe('Edit design');
      void toasts()[0].action?.onClick();
      expect(window.location.search).toContain(id);
      window.history.replaceState(null, '', '/');
      leave();
    });
  });

  it('keeps an edit that the designer could not store before', async () => {
    useDesignerStore.getState().setParams({ wallThickness: 2.4 });
    const { params, exportFileNameConfig } = useDesignerStore.getState();
    holdUnsavedEdit({ designId: id, params, config: exportFileNameConfig });
    const leave = openLayoutPage();
    resize(WIDER);
    await settleDesignSaves();
    expect(expectOk(await loadDesign(id)).params).toMatchObject({ ...WIDER, wallThickness: 2.4 });
    leave();
  });

  it('lets a reload pass once it stored the edit that the closing designer could not', async () => {
    useDesignerStore.getState().setParams({ wallThickness: 2.4 });
    const { params, exportFileNameConfig } = useDesignerStore.getState();
    trackDesignWrite(Promise.resolve(false), `design:${id}`);
    holdUnsavedEdit({ designId: id, params, config: exportFileNameConfig });
    expect(await saveEdits()).toBe(false);
    const leave = openLayoutPage();
    resize(WIDER);
    await settleDesignSaves();
    expect(await saveEdits()).toBe(true);
    leave();
  });

  it('says so when the design cannot be stored, and leaves nothing unsaved', async () => {
    const write = vi
      .spyOn(DesignerStorage, 'writeDesignParams')
      .mockResolvedValue(err(storageUnavailable('indexedDB', new Error('closed'))));
    const leave = openLayoutPage();
    resize(WIDER);
    await waitFor(() =>
      expect(useToastStore.getState().toasts.map((toast) => toast.type)).toEqual(['error'])
    );
    write.mockRestore();
    expect(useDesignerStore.getState().params).toMatchObject(SIZE);
    expect(useLinkingStore.getState().pendingDesignerUpdated).toBeNull();
    expect(takeUnsavedEdit()).toBeNull();
    expect(await settleDesignSaves()).toBe(true);
    leave();
  });

  it('waits for the save of a designer that just closed, and keeps its edit when that failed', async () => {
    useDesignerStore.getState().setParams({ wallThickness: 2.4 });
    const { params, exportFileNameConfig: config } = useDesignerStore.getState();
    let fail = (): void => undefined;
    const closing = new Promise<void>((resolve) => {
      fail = resolve;
    }).then(() => {
      holdUnsavedEdit({ designId: id, params, config });
      return false;
    });
    trackDesignWrite(closing);
    const leave = openLayoutPage();
    resize(WIDER);
    fail();
    await waitFor(async () => expect(await storedWidth()).toBe(3));
    expect(expectOk(await loadDesign(id)).params?.wallThickness).toBe(2.4);
    leave();
  });

  it('keeps an unsaved edit of another design for the designer', async () => {
    const { params, exportFileNameConfig: config } = useDesignerStore.getState();
    holdUnsavedEdit({ designId: 'other', params, config });
    const leave = openLayoutPage();
    resize(WIDER);
    await waitFor(async () => expect(await storedWidth()).toBe(3));
    expect(takeUnsavedEdit()?.designId).toBe('other');
    leave();
  });

  it('holds the new size to the limit of a pattern that another tab turned on', async () => {
    const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
    const patterned = { ...DEFAULT_BIN_PARAMS, ...SIZE, floorPattern };
    expectOk(await DesignerStorage.updateDesignParams(id, patterned));
    const leave = openLayoutPage();
    resize({ ...SIZE, width: 17 });
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    expect(await storedWidth()).toBe(2);
    expect(widths()).toEqual([2, 2]);
    leave();
  });

  it('lets the person go on when the design is gone', async () => {
    expectOk(await DesignerStorage.deleteDesign(id));
    const leave = openLayoutPage();
    resize(WIDER);
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    expect(await settleDesignSaves()).toBe(true);
    leave();
  });

  it('drops an unsaved edit of a design that is gone', async () => {
    const { params, exportFileNameConfig: config } = useDesignerStore.getState();
    holdUnsavedEdit({ designId: id, params, config });
    expectOk(await DesignerStorage.deleteDesign(id));
    const leave = openLayoutPage();
    resize(WIDER);
    expect(await settleDesignSaves()).toBe(true);
    expect(takeUnsavedEdit()).toBeNull();
    leave();
  });

  it('gives an edit made while the size was stored the new size too', async () => {
    const leave = openLayoutPage();
    resize(WIDER);
    useDesignerStore.getState().setParams({ wallThickness: 2.4 });
    await settleDesignSaves();
    expect(useDesignerStore.getState().params).toMatchObject({ ...WIDER, wallThickness: 2.4 });
    leave();
  });
});
