import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useDesignerInit } from './useDesignerInit';
import { useDesignerStore } from '../store/designer';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { ok, err, storageUnavailable } from '@/core/result';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { SavedDesign } from '../types';
import { designId } from '@/core/types';

vi.mock('@/features/bin-designer/storage/DesignerStorage');
vi.mock('@/shared/hooks/useDesignerRouting', () => ({
  useDesignerRouting: () => ({
    designIdFromUrl: null,
    syncUrlToDesign: vi.fn(),
  }),
}));

describe('useDesignerInit', () => {
  const mockDesign: SavedDesign = {
    id: designId('init-design-123'),
    name: 'Untitled Bin',
    params: { ...DEFAULT_BIN_PARAMS },
    thumbnail: null,
    exportFileNameConfig: null,
    createdAt: '2026-01-27T00:00:00.000Z',
    updatedAt: '2026-01-27T00:00:00.000Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();

    // Reset store to clean state
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      currentDesignId: null,
      designName: 'Untitled Bin',
      saveStatus: 'idle',
      history: { past: [], future: [] },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should create a new design on first load when no design exists', async () => {
    vi.mocked(DesignerStorage.initializeDesigner).mockResolvedValue(ok(mockDesign));
    vi.mocked(DesignerStorage.setActiveDesignId).mockImplementation(() => {});

    renderHook(() => useDesignerInit());

    await waitFor(() => {
      expect(DesignerStorage.initializeDesigner).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(useDesignerStore.getState().currentDesignId).toBe('init-design-123');
    });

    expect(DesignerStorage.setActiveDesignId).toHaveBeenCalledWith('init-design-123');
  });

  it('should not initialize when currentDesignId is already set', async () => {
    useDesignerStore.setState({ currentDesignId: 'existing-design' });

    renderHook(() => useDesignerInit());

    // Flush microtasks to ensure hook effects complete
    await act(() => Promise.resolve());

    expect(DesignerStorage.initializeDesigner).not.toHaveBeenCalled();
  });

  it('should create a new design after newDesign() is called', async () => {
    useDesignerStore.setState({ currentDesignId: 'existing-design' });

    vi.mocked(DesignerStorage.createNewDesign).mockResolvedValue(ok(mockDesign));
    vi.mocked(DesignerStorage.setActiveDesignId).mockImplementation(() => {});

    const { rerender } = renderHook(() => useDesignerInit());

    // Simulate user clicking "New design" which sets currentDesignId to null
    act(() => {
      useDesignerStore.getState().newDesign();
    });

    rerender();

    await waitFor(() => {
      expect(DesignerStorage.createNewDesign).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(useDesignerStore.getState().currentDesignId).toBe('init-design-123');
    });
  });

  it('should handle initialization error gracefully', async () => {
    vi.mocked(DesignerStorage.initializeDesigner).mockResolvedValue(
      err(storageUnavailable('indexedDB', new Error('storage error')))
    );

    renderHook(() => useDesignerInit());

    await waitFor(() => {
      expect(DesignerStorage.initializeDesigner).toHaveBeenCalled();
    });

    // Should not crash, currentDesignId stays null
    expect(useDesignerStore.getState().currentDesignId).toBeNull();
  });

  it('reports no restore failure when there was no remembered design to open', async () => {
    vi.mocked(DesignerStorage.initializeDesigner).mockResolvedValue(
      err(storageUnavailable('indexedDB', new Error('storage error')))
    );
    vi.mocked(DesignerStorage.getActiveDesignId).mockReturnValue(null);

    const { result } = renderHook(() => useDesignerInit());

    await waitFor(() => expect(DesignerStorage.initializeDesigner).toHaveBeenCalled());
    await act(() => Promise.resolve());
    expect(result.current.restoreFailed).toBe(false);
  });

  it('keeps a design that the user opens while Retry runs', async () => {
    vi.mocked(DesignerStorage.getActiveDesignId).mockReturnValue(mockDesign.id);
    vi.mocked(DesignerStorage.initializeDesigner).mockResolvedValueOnce(
      err(storageUnavailable('indexedDB', new Error('storage error')))
    );
    const { result } = renderHook(() => useDesignerInit());
    await waitFor(() => expect(result.current.restoreFailed).toBe(true));

    let finishRetry: (
      value: Awaited<ReturnType<typeof DesignerStorage.initializeDesigner>>
    ) => void = () => undefined;
    vi.mocked(DesignerStorage.initializeDesigner).mockReturnValueOnce(
      new Promise((resolve) => {
        finishRetry = resolve;
      })
    );
    act(() => result.current.retry());
    const picked: SavedDesign = { ...mockDesign, id: designId('picked-design'), name: 'Picked' };
    act(() => useDesignerStore.getState().loadDesign(picked));
    await act(async () => finishRetry(ok(mockDesign)));

    expect(useDesignerStore.getState().currentDesignId).toBe('picked-design');
    expect(result.current.restoreFailed).toBe(false);
    expect(result.current.retrying).toBe(false);
  });
});
