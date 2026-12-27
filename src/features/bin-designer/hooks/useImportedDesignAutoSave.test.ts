// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { err, ok, storageNotFound, storageUnavailable } from '@/core/result';
import { designId } from '@/core/types';
import type { ImportedMeshStructure, ItemEnvelope } from '@/shared/types/item';
import type { SavedDesign } from '../types';
import { useDesignerStore } from '../store';
import { loadRegistry } from '../store/customBinRegistry';

const loadDesignMock = vi.fn();
const saveDesignMock = vi.fn();
const updateDesignThumbnailMock = vi.fn();
vi.mock('@/features/bin-designer/storage/DesignerStorage', () => ({
  loadDesign: (...args: unknown[]) => loadDesignMock(...args),
  saveDesign: (...args: unknown[]) => saveDesignMock(...args),
  updateDesignThumbnail: (...args: unknown[]) => updateDesignThumbnailMock(...args),
}));

const captureThumbnailMock = vi.fn();
vi.mock('../utils/thumbnail', () => ({
  captureThumbnailAtPreset: (...args: unknown[]) => captureThumbnailMock(...args),
}));

import { settleDesignSaves } from './designSaveGate';
import { useImportedDesignAutoSave } from './useImportedDesignAutoSave';

const envelope = { width: 2, depth: 1, gridUnitMm: 42, heightUnitMm: 7 } as ItemEnvelope;
const structure: ImportedMeshStructure = {
  kind: 'importedMesh',
  heightUnits: 3,
  asset: {
    name: 'widget',
    data: 'AAAA',
    triangleCount: 4,
    sizeMm: { x: 83.5, y: 41.5, z: 21 },
    outlines: [],
  },
};

const savedRecord = {
  id: designId('d1'),
  name: 'widget',
  kind: 'importedMesh',
  envelope,
  structure,
  thumbnail: 'data:image/png;base64,existing',
  createdAt: '2026-07-01T00:00:00.000Z',
  updatedAt: '2026-07-01T00:00:00.000Z',
  exportFileNameConfig: null,
} as SavedDesign;

function setStoreState(overrides: Record<string, unknown> = {}): void {
  useDesignerStore.setState({
    itemKind: 'importedMesh',
    envelope,
    structure: { ...structure },
    currentDesignId: 'd1',
    generation: { ...useDesignerStore.getState().generation, status: 'idle' },
    ...overrides,
  } as never);
}

describe('useImportedDesignAutoSave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    loadDesignMock.mockResolvedValue(ok(savedRecord));
    saveDesignMock.mockResolvedValue(ok(savedRecord));
    updateDesignThumbnailMock.mockResolvedValue(ok(savedRecord));
    captureThumbnailMock.mockReturnValue('data:image/png;base64,captured');
    setStoreState();
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('does not save on mount or on design switch', async () => {
    const { rerender } = renderHook(() => useImportedDesignAutoSave());
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(saveDesignMock).not.toHaveBeenCalled();

    // Switching designs resets tracking without saving.
    act(() => setStoreState({ currentDesignId: 'd2' }));
    rerender();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(saveDesignMock).not.toHaveBeenCalled();
  });

  it('writes nothing for an edit that is undone before its turn', async () => {
    const { rerender } = renderHook(() => useImportedDesignAutoSave());
    const four = { ...structure, heightUnits: 4 };
    for (const [shown, waitMs] of [
      [four, 1000],
      [{ ...structure, heightUnits: 5 }, 500],
      [four, 2000],
    ] as const) {
      act(() => setStoreState({ structure: shown }));
      rerender();
      await act(() => vi.advanceTimersByTimeAsync(waitMs));
    }
    expect(saveDesignMock).toHaveBeenCalledTimes(1);
  });

  it('stores an undo to the size that was being saved when the edit after it queued up', async () => {
    let endFirst: () => void = () => {};
    saveDesignMock.mockImplementationOnce(
      () => new Promise((end) => (endFirst = () => end(ok(savedRecord))))
    );
    const { rerender } = renderHook(() => useImportedDesignAutoSave());
    const show = (shown: ImportedMeshStructure): void => {
      act(() => setStoreState({ structure: shown }));
      rerender();
    };
    const four = { ...structure, heightUnits: 4 };
    show(four);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    show({ ...structure, heightUnits: 5 });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    show(four);
    await act(async () => {
      endFirst();
      await vi.advanceTimersByTimeAsync(2000);
    });
    const heights = saveDesignMock.mock.calls.map(
      ([design]) => (design as { structure: ImportedMeshStructure }).structure.heightUnits
    );
    expect(heights).toEqual([4, 5, 4]);
  });

  it('lets the save gate write a waiting edit at once, and writes one on unmount', async () => {
    const { rerender, unmount } = renderHook(() => useImportedDesignAutoSave());
    act(() => setStoreState({ structure: { ...structure, heightUnits: 4 } }));
    rerender();
    let saved = false;
    await act(async () => {
      saved = await settleDesignSaves();
    });
    expect(saved).toBe(true);
    expect(saveDesignMock).toHaveBeenCalledTimes(1);
    expect(saveDesignMock.mock.calls[0]?.[0]).toMatchObject({ structure: { heightUnits: 4 } });

    act(() => setStoreState({ structure: { ...structure, heightUnits: 5 } }));
    rerender();
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(saveDesignMock).toHaveBeenCalledTimes(2);
    expect(saveDesignMock.mock.calls[1]?.[0]).toMatchObject({ structure: { heightUnits: 5 } });
  });

  it.each([
    [
      'holds the switch for a record that storage cannot read',
      storageUnavailable('indexedDB'),
      false,
    ],
    ['has nothing left to save once the design is deleted', storageNotFound('d1'), true],
  ])('%s', async (_case, error, settled) => {
    loadDesignMock.mockResolvedValue(err(error));
    const { rerender } = renderHook(() => useImportedDesignAutoSave());
    act(() => setStoreState({ structure: { ...structure, heightUnits: 4 } }));
    rerender();
    await act(async () => expect(await settleDesignSaves()).toBe(settled));
    expect(saveDesignMock).not.toHaveBeenCalled();
  });

  it('debounce-saves a footprint edit, merging over the loaded record', async () => {
    saveDesignMock.mockImplementationOnce(async (design: SavedDesign) => ok(design));
    const { rerender } = renderHook(() => useImportedDesignAutoSave());
    act(() => setStoreState({ structure: { ...structure, heightUnits: 4 } }));
    rerender();
    await act(() => vi.advanceTimersByTimeAsync(1500));

    expect(loadDesignMock).toHaveBeenCalledWith('d1');
    // Merge preserves the stored thumbnail/createdAt (spread of the loaded record).
    expect(saveDesignMock).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'importedMesh',
        thumbnail: 'data:image/png;base64,existing',
        structure: expect.objectContaining({ heightUnits: 4 }),
      })
    );
    expect(loadRegistry()).toMatchObject([{ id: 'd1', kind: 'importedMesh', height: 4 }]);
  });

  it('captures the thumbnail once after the first completed generation', async () => {
    const { rerender } = renderHook(() => useImportedDesignAutoSave());
    act(() =>
      setStoreState({
        generation: { ...useDesignerStore.getState().generation, status: 'complete' },
      })
    );
    rerender();
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(captureThumbnailMock).toHaveBeenCalledTimes(1);
    expect(updateDesignThumbnailMock).toHaveBeenCalledWith('d1', 'data:image/png;base64,captured');

    // A later re-completion for the same design does not re-capture.
    act(() =>
      setStoreState({
        generation: { ...useDesignerStore.getState().generation, status: 'complete' },
      })
    );
    rerender();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(captureThumbnailMock).toHaveBeenCalledTimes(1);
  });

  it('is inert for bin designs', async () => {
    act(() => setStoreState({ itemKind: 'bin' }));
    renderHook(() => useImportedDesignAutoSave());
    act(() => setStoreState({ itemKind: 'bin', envelope: { ...envelope, width: 3 } }));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(saveDesignMock).not.toHaveBeenCalled();
  });
});
