import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { commandBus, createCqrsMutations } from '@/core/cqrs';
import { useLayoutStore, useToastStore } from '@/core/store';
import { binId, gridUnits, heightUnits } from '@/core/types';
import type { DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import {
  _resetDesignSaveGate,
  holdUnsavedEdit,
  settleDesignSaves,
  takeUnsavedEdit,
} from '@/features/bin-designer/hooks/designSaveGate';
import { loadDesign, saveDesign } from '@/features/bin-designer/storage';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { registerDesign, useDesignerStore } from '@/features/bin-designer/store';
import { err, storageUnavailable } from '@/core/result';
import * as MutationsContext from '@/shared/contexts/MutationsContext';
import { emitSyncEvent } from '@/shared/events/syncEventBus';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import type { Cutout } from '@/shared/types/bin';
import { useLinkingStore } from '../store';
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
    useLinkingStore.setState({
      pendingDesignerUpdated: null,
      pendingBlockedResize: null,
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

  it('stores the last of several quick resizes', async () => {
    const leave = openLayoutPage();
    resize(WIDER);
    resize({ ...SIZE, width: 4 }, WIDER);
    await waitFor(() => expect(widths()).toEqual([4, 4]));
    expect(await storedWidth()).toBe(4);
    leave();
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

  it('leaves a design with a cutout as it is, and says why', async () => {
    const cut = { ...DEFAULT_BIN_PARAMS, ...SIZE, cutouts: [cutout] };
    useDesignerStore
      .getState()
      .loadDesign(expectOk(await DesignerStorage.updateDesignParams(id, cut)));
    const { params } = useDesignerStore.getState();
    const leave = openLayoutPage();
    resize({ ...SIZE, width: 1 });
    await settleDesignSaves();
    expect(useLinkingStore.getState().pendingBlockedResize).toMatchObject({
      designId: id,
      reasons: ['cutouts'],
    });
    expect(useLinkingStore.getState().pendingDesignerUpdated).toBeNull();
    expect(useDesignerStore.getState().params).toBe(params);
    expect(await storedWidth()).toBe(2);
    leave();
  });

  it('puts no new size on a newer save that has a cutout', async () => {
    const newer = { ...DEFAULT_BIN_PARAMS, ...SIZE, cutouts: [cutout] };
    expectOk(await DesignerStorage.updateDesignParams(id, newer));
    const leave = openLayoutPage();
    resize({ ...SIZE, width: 1 });
    await waitFor(() =>
      expect(useToastStore.getState().toasts.map((toast) => toast.type)).toEqual(['error'])
    );
    expect(await storedWidth()).toBe(2);
    expect(useDesignerStore.getState().params).toMatchObject({ ...SIZE, cutouts: [cutout] });
    leave();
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

  it('says so when the design cannot be stored, and leaves the edit for the designer', async () => {
    const write = vi
      .spyOn(DesignerStorage, 'replaceDesignParams')
      .mockResolvedValue(err(storageUnavailable('indexedDB', new Error('closed'))));
    const leave = openLayoutPage();
    resize(WIDER);
    await waitFor(() =>
      expect(useToastStore.getState().toasts.map((toast) => toast.type)).toEqual(['error'])
    );
    write.mockRestore();
    expect(takeUnsavedEdit()).toMatchObject({ designId: id, params: WIDER });
    leave();
  });
});
