import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { err, ok, storageNotFound, storageUnavailable } from '@/core/result';
import type * as DesignerStorageModule from '../storage/DesignerStorage';
import { designId } from '@/core/types';
import { _resetSaversForTests, reloadAfter, saveEdits } from '@/shared/pwa/saveBeforeReload';

const saveDesignMock = vi.fn();
const loadDesignMock = vi.fn();
const updateDesignNameMock = vi.fn();

vi.mock('@/features/bin-designer/storage/DesignerStorage', async (importOriginal) => {
  const actual = await importOriginal<typeof DesignerStorageModule>();
  return {
    ...actual,
    saveDesign: (input: unknown) => saveDesignMock(input),
    loadDesign: (id: string) => loadDesignMock(id),
    updateDesignName: (id: string, name: string) => updateDesignNameMock(id, name),
  };
});

vi.mock('../utils/thumbnail', () => ({
  captureThumbnailAtPreset: () => null,
}));

import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { designItem, inDesignOrder, settleDesignSaves } from './designSaveGate';
import { useWorkshopAutoSave } from './useWorkshopAutoSave';

const savedRow = (id: string): Record<string, unknown> => ({
  id: designId(id),
  name: 'Untitled',
  kind: 'assembly',
  thumbnail: null,
  exportFileNameConfig: null,
  createdAt: '2026-08-22T00:00:00.000Z',
  updatedAt: '2026-08-22T00:00:00.000Z',
});

describe('useWorkshopAutoSave', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetSaversForTests();
    vi.useFakeTimers();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useDesignerStore.getState().newDesign('assembly');
  });

  it('creates the design on the first part placed and adopts the id', async () => {
    saveDesignMock.mockResolvedValueOnce(ok(savedRow('design_1_abcdef')));
    const { unmount } = renderHook(() => useWorkshopAutoSave());
    act(() => {
      useDesignerStore.getState().addAssemblyPart('post', null);
    });
    await act(async () => {
      vi.advanceTimersByTime(1100);
      await Promise.resolve();
    });
    expect(saveDesignMock).toHaveBeenCalledTimes(1);
    const created = saveDesignMock.mock.calls[0]?.[0] as { kind?: string; structure?: unknown };
    expect(created.kind).toBe('assembly');
    expect(useDesignerStore.getState().currentDesignId).toBe('design_1_abcdef');
    expect(updateDesignNameMock).not.toHaveBeenCalled();
    unmount();
    vi.useRealTimers();
  });

  it('lets the save gate create the record at once', async () => {
    saveDesignMock.mockResolvedValueOnce(ok(savedRow('design_1_abcdef')));
    const { unmount } = renderHook(() => useWorkshopAutoSave());
    act(() => {
      useDesignerStore.getState().addAssemblyPart('post', null);
    });
    let saved = false;
    await act(async () => {
      saved = await settleDesignSaves();
    });
    expect(saved).toBe(true);
    expect(saveDesignMock).toHaveBeenCalledTimes(1);
    expect(useDesignerStore.getState().currentDesignId).toBe('design_1_abcdef');
    unmount();
    vi.useRealTimers();
  });

  it('persists a rename made while the first save is in flight', async () => {
    let finishSave: (result: unknown) => void = () => {};
    saveDesignMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finishSave = resolve;
      })
    );
    updateDesignNameMock.mockResolvedValue(
      ok({ ...savedRow('design_1_abcdef'), name: 'Workbench' })
    );
    const { unmount } = renderHook(() => useWorkshopAutoSave());
    act(() => {
      useDesignerStore.getState().addAssemblyPart('post', null);
    });
    await act(async () => {
      vi.advanceTimersByTime(1100);
      await Promise.resolve();
    });
    expect(saveDesignMock).toHaveBeenCalledTimes(1);
    expect((saveDesignMock.mock.calls[0]?.[0] as { name?: string }).name).toBe('Untitled');

    act(() => {
      useDesignerStore.getState().setDesignName('Workbench');
    });
    await act(async () => {
      finishSave(ok(savedRow('design_1_abcdef')));
      await Promise.resolve();
    });

    expect(useDesignerStore.getState().currentDesignId).toBe('design_1_abcdef');
    expect(updateDesignNameMock).toHaveBeenCalledWith('design_1_abcdef', 'Workbench');
    unmount();
    vi.useRealTimers();
  });

  it('tells a reload about a rename that failed after the first save', async () => {
    let finishSave: (result: unknown) => void = () => {};
    saveDesignMock.mockReturnValueOnce(new Promise((resolve) => (finishSave = resolve)));
    updateDesignNameMock.mockResolvedValue(err(storageUnavailable('indexedDB')));
    const { unmount } = renderHook(() => useWorkshopAutoSave());
    act(() => useDesignerStore.getState().addAssemblyPart('post', null));
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    act(() => useDesignerStore.getState().setDesignName('Workbench'));
    await act(async () => finishSave(ok(savedRow('design_1_abcdef'))));
    unmount();
    vi.useRealTimers();
    expect(updateDesignNameMock).toHaveBeenCalledOnce();
    expect(await saveEdits()).toBe(false);
  });

  it.each([
    ['stored', ok(savedRow('design_1_abcdef')), true],
    ['not stored', err(storageUnavailable('indexedDB')), false],
  ])(
    'answers for a failed rename with the next edit of the build: %s',
    async (_name, answer, saved) => {
      saveDesignMock.mockResolvedValueOnce(ok(savedRow('design_1_abcdef')));
      saveDesignMock.mockResolvedValueOnce(answer);
      loadDesignMock.mockResolvedValue(ok(savedRow('design_1_abcdef')));
      const { unmount } = renderHook(() => useWorkshopAutoSave());
      act(() => useDesignerStore.getState().addAssemblyPart('post', null));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1100);
      });
      act(() => useDesignerStore.getState().setDesignName('Workbench'));
      reloadAfter('design-name:design_1_abcdef', Promise.resolve(false));
      act(() => useDesignerStore.getState().addAssemblyPart('post', null));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1100);
      });
      unmount();
      vi.useRealTimers();
      expect(saveDesignMock.mock.calls.at(-1)?.[0]).toMatchObject({ name: 'Workbench' });
      expect(await saveEdits()).toBe(saved);
    }
  );

  it('lets a reload pass after a rename of a build deleted during its first save', async () => {
    let finishSave: (result: unknown) => void = () => {};
    saveDesignMock.mockReturnValueOnce(new Promise((resolve) => (finishSave = resolve)));
    updateDesignNameMock.mockResolvedValue(err(storageNotFound('design_1_abcdef')));
    const { unmount } = renderHook(() => useWorkshopAutoSave());
    act(() => useDesignerStore.getState().addAssemblyPart('post', null));
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    act(() => useDesignerStore.getState().setDesignName('Workbench'));
    await act(async () => finishSave(ok(savedRow('design_1_abcdef'))));
    unmount();
    vi.useRealTimers();
    expect(updateDesignNameMock).toHaveBeenCalledOnce();
    expect(await saveEdits()).toBe(true);
  });

  it('still tells a reload about an unsaved build after another build was created', async () => {
    saveDesignMock
      .mockResolvedValueOnce(err(storageUnavailable('indexedDB')))
      .mockResolvedValueOnce(ok(savedRow('design_2_abcdef')));
    const { unmount } = renderHook(() => useWorkshopAutoSave());
    for (const start of [() => {}, () => useDesignerStore.getState().newDesign('assembly')]) {
      act(start);
      act(() => useDesignerStore.getState().addAssemblyPart('post', null));
      await act(async () => {
        vi.advanceTimersByTime(1100);
      });
      await act(async () => {});
    }
    unmount();
    vi.useRealTimers();
    expect(useDesignerStore.getState().currentDesignId).toBe('design_2_abcdef');
    expect(await saveEdits()).toBe(false);
  });

  it('persists a structure edit debounced, merging over the loaded record', async () => {
    saveDesignMock.mockResolvedValue(ok(savedRow('design_1_abcdef')));
    loadDesignMock.mockResolvedValue(ok(savedRow('design_1_abcdef')));
    const { unmount } = renderHook(() => useWorkshopAutoSave());
    act(() => {
      useDesignerStore.getState().addAssemblyPart('post', null);
    });
    await act(async () => {
      vi.advanceTimersByTime(1100);
      await Promise.resolve();
      await Promise.resolve();
    });
    const id = useDesignerStore.getState().ui.selectedAssemblyPartId;
    act(() => {
      if (id) useDesignerStore.getState().moveAssemblyPart(id, { x: 30 });
    });
    await act(async () => {
      vi.advanceTimersByTime(1100);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(loadDesignMock).toHaveBeenCalled();
    expect(saveDesignMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    unmount();
    vi.useRealTimers();
  });

  describe('while an earlier edit is being stored', () => {
    let endEdit: () => void;
    let unmount: () => void;
    const partCount = ([design]: unknown[]): number =>
      (design as { structure: { parts: readonly unknown[] } }).structure.parts.length;

    /** A stored build of one part, whose second part is being saved. */
    beforeEach(async () => {
      saveDesignMock.mockResolvedValue(ok(savedRow('design_1_abcdef')));
      loadDesignMock.mockResolvedValue(ok(savedRow('design_1_abcdef')));
      ({ unmount } = renderHook(() => useWorkshopAutoSave()));
      await addPart();
      saveDesignMock.mockImplementationOnce(
        () => new Promise((end) => (endEdit = () => end(ok(savedRow('design_1_abcdef')))))
      );
      await addPart();
    });

    afterEach(() => {
      unmount();
      vi.useRealTimers();
    });

    async function addPart(): Promise<void> {
      act(() => useDesignerStore.getState().addAssemblyPart('post', null));
      await act(() => vi.advanceTimersByTimeAsync(1100));
    }

    it('writes nothing for an edit that is undone before its turn', async () => {
      const { structure } = useDesignerStore.getState();
      act(() => useDesignerStore.getState().addAssemblyPart('post', null));
      act(() => useDesignerStore.setState({ structure }));
      await act(async () => {
        endEdit();
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(saveDesignMock.mock.calls.map(partCount)).toEqual([1, 2]);
    });

    it('stores an undo to that edit after the one that queued up', async () => {
      const { structure } = useDesignerStore.getState();
      await addPart();
      act(() => useDesignerStore.setState({ structure }));
      await act(async () => {
        endEdit();
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(saveDesignMock.mock.calls.map(partCount)).toEqual([1, 2, 3, 2]);
    });

    it('stores the name that a rename in the design list gave the build meanwhile', async () => {
      const renamed = inDesignOrder(designItem('design_1_abcdef'), async () => undefined).then(() =>
        useDesignerStore.getState().setDesignName('Desk tray')
      );
      await addPart();
      await act(async () => {
        endEdit();
        await renamed;
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(saveDesignMock.mock.calls.map(partCount)).toEqual([1, 2, 3]);
      expect(saveDesignMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ name: 'Desk tray' })
      );
    });

    it('stores the name that the build had, once another design is open', async () => {
      act(() => useDesignerStore.getState().setDesignName('Desk tray'));
      await addPart();
      act(() => useDesignerStore.getState().newDesign('assembly'));
      await act(async () => {
        endEdit();
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(saveDesignMock.mock.calls.map(partCount)).toEqual([1, 2, 3]);
      expect(saveDesignMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ name: 'Desk tray' })
      );
    });

    it('still tells a reload about a rename that failed after the queued one', async () => {
      await addPart();
      reloadAfter('design-name:design_1_abcdef', Promise.resolve(false));
      await act(async () => {
        endEdit();
        await vi.advanceTimersByTimeAsync(2000);
      });
      vi.useRealTimers();
      expect(await saveEdits()).toBe(false);
    });
  });

  it('does nothing for bins or empty builds', async () => {
    const { unmount } = renderHook(() => useWorkshopAutoSave());
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });
    expect(saveDesignMock).not.toHaveBeenCalled();
    unmount();
    vi.useRealTimers();
  });
});
