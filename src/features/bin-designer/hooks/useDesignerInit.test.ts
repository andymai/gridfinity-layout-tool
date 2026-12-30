import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useDesignerInit } from './useDesignerInit';
import { designerStartupOver, onDesignerStartupEnd } from '../utils/designerStartup';
import { useDesignerStore } from '../store/designer';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { ok, err, storageUnavailable } from '@/core/result';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { SavedDesign } from '../types';
import { designId } from '@/core/types';
import { DEFAULT_ASSEMBLY_STRUCTURE } from '@/shared/items/assembly/descriptor';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';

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

  it('opens a remembered design with a wrong setting only when the person asks for it', async () => {
    const label = { ...DEFAULT_BIN_PARAMS.label, edges: 'x' };
    const wrong = { ...mockDesign, params: { ...DEFAULT_BIN_PARAMS, label } as never };
    vi.mocked(DesignerStorage.initializeDesigner).mockResolvedValue(ok(wrong));
    vi.mocked(DesignerStorage.getActiveDesignId).mockReturnValue(wrong.id);

    const { result } = renderHook(() => useDesignerInit());
    await waitFor(() => expect(result.current.restoreFailed).toBe(true));

    expect(useDesignerStore.getState().currentDesignId).toBeNull();
    expect(DesignerStorage.createNewDesign).not.toHaveBeenCalled();
    expect(DesignerStorage.setActiveDesignId).not.toHaveBeenCalled();

    act(() => result.current.retry());
    await waitFor(() => expect(useDesignerStore.getState().currentDesignId).toBe(wrong.id));
  });

  it('opens a remembered design with a setting missing, with that part complete', async () => {
    const label = { ...DEFAULT_BIN_PARAMS.label, textStyle: { offset: { x: 2 } } };
    const partial = { ...mockDesign, params: { ...DEFAULT_BIN_PARAMS, label } as never };
    vi.mocked(DesignerStorage.initializeDesigner).mockResolvedValue(ok(partial));

    const { result } = renderHook(() => useDesignerInit());
    await waitFor(() => expect(useDesignerStore.getState().currentDesignId).toBe(partial.id));

    expect(result.current.restoreFailed).toBe(false);
    const { params, saveStatus, history } = useDesignerStore.getState();
    expect(params.label.textStyle?.offset).toEqual({ x: 2, y: 0 });
    expect({ saveStatus, history }).toEqual({
      saveStatus: 'saved',
      history: { past: [], future: [] },
    });
  });

  it('opens a remembered design with the full overhang that the padding gave it', async () => {
    const overhang = { left: 60, right: 0, front: 0, back: 0 };
    const wide = { ...mockDesign, params: { ...DEFAULT_BIN_PARAMS, overhang } };
    vi.mocked(DesignerStorage.initializeDesigner).mockResolvedValue(ok(wide));

    renderHook(() => useDesignerInit());
    await waitFor(() => expect(useDesignerStore.getState().currentDesignId).toBe(wide.id));

    expect(useDesignerStore.getState().params.overhang).toEqual(overhang);
  });

  it('opens a remembered assembly, which has no bin settings', async () => {
    const { params: _none, ...rest } = mockDesign;
    const envelope = createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors);
    const structure = DEFAULT_ASSEMBLY_STRUCTURE;
    const holder = { ...rest, kind: 'assembly', envelope, structure };
    vi.mocked(DesignerStorage.initializeDesigner).mockResolvedValue(ok(holder as never));

    renderHook(() => useDesignerInit());
    await waitFor(() => expect(useDesignerStore.getState().itemKind).toBe('assembly'));
    expect(useDesignerStore.getState().currentDesignId).toBe(mockDesign.id);
  });

  it('keeps a design that opens while the first load is slow', async () => {
    let finishLoad: (
      value: Awaited<ReturnType<typeof DesignerStorage.initializeDesigner>>
    ) => void = () => undefined;
    vi.mocked(DesignerStorage.initializeDesigner).mockReturnValue(
      new Promise((resolve) => {
        finishLoad = resolve;
      })
    );
    renderHook(() => useDesignerInit());
    await waitFor(() => expect(DesignerStorage.initializeDesigner).toHaveBeenCalled());

    const linked: SavedDesign = { ...mockDesign, id: designId('linked-design'), name: 'Linked' };
    act(() => useDesignerStore.getState().loadDesign(linked));
    await act(async () => finishLoad(ok(mockDesign)));

    expect(useDesignerStore.getState().currentDesignId).toBe('linked-design');
    expect(DesignerStorage.setActiveDesignId).not.toHaveBeenCalledWith('init-design-123');
    expect(DesignerStorage.setActiveDesignId).toHaveBeenLastCalledWith('linked-design');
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

  it('signals no end for a load that ends after the designer closed', async () => {
    const ended = vi.fn();
    const stop = onDesignerStartupEnd(ended);
    vi.mocked(DesignerStorage.getActiveDesignId).mockReturnValue(mockDesign.id);
    let finish: (
      value: Awaited<ReturnType<typeof DesignerStorage.initializeDesigner>>
    ) => void = () => {};
    vi.mocked(DesignerStorage.initializeDesigner).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const closed = renderHook(() => useDesignerInit());
    await waitFor(() => expect(DesignerStorage.initializeDesigner).toHaveBeenCalled());
    closed.unmount();
    await act(async () => {
      finish(err(storageUnavailable('indexedDB', new Error('storage error'))));
      await Promise.resolve();
      await Promise.resolve();
    });
    // The next designer has its own load, and a wait for it must not end on this one.
    expect(ended).not.toHaveBeenCalled();
    expect(designerStartupOver()).toBe(false);
    stop();
  });

  it('signals the end of the startup load, with a design open and with none', async () => {
    const ended = vi.fn(() => useDesignerStore.getState().currentDesignId);
    const stop = onDesignerStartupEnd(ended);
    vi.mocked(DesignerStorage.setActiveDesignId).mockImplementation(() => {});

    let finish: (
      value: Awaited<ReturnType<typeof DesignerStorage.initializeDesigner>>
    ) => void = () => {};
    vi.mocked(DesignerStorage.initializeDesigner).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const first = renderHook(() => useDesignerInit());
    await waitFor(() => expect(DesignerStorage.initializeDesigner).toHaveBeenCalled());
    // A load that waits is not an end.
    expect(ended).not.toHaveBeenCalled();
    expect(designerStartupOver()).toBe(false);
    await act(async () => {
      finish(ok(mockDesign));
      await Promise.resolve();
    });
    await waitFor(() => expect(ended).toHaveReturnedWith('init-design-123'));
    first.unmount();

    useDesignerStore.setState({ currentDesignId: null });
    ended.mockClear();
    vi.mocked(DesignerStorage.getActiveDesignId).mockReturnValue(mockDesign.id);
    vi.mocked(DesignerStorage.initializeDesigner).mockResolvedValueOnce(
      err(storageUnavailable('indexedDB', new Error('storage error')))
    );
    const second = renderHook(() => useDesignerInit());
    await waitFor(() => expect(ended).toHaveReturnedWith(null));
    // A caller that asks after the load still learns that it ended, while the designer is open.
    expect(designerStartupOver()).toBe(true);
    second.unmount();
    expect(designerStartupOver()).toBe(false);

    stop();
    ended.mockClear();
    useDesignerStore.setState({ currentDesignId: null });
    vi.mocked(DesignerStorage.initializeDesigner).mockResolvedValueOnce(ok(mockDesign));
    renderHook(() => useDesignerInit());
    await waitFor(() => expect(useDesignerStore.getState().currentDesignId).not.toBeNull());
    expect(ended).not.toHaveBeenCalled();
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

  describe('a user action while Retry runs wins over the Retry', () => {
    const remembered: SavedDesign = {
      ...mockDesign,
      id: designId('remembered-design'),
      name: 'Remembered',
    };

    async function startRetry(): Promise<{
      result: { current: ReturnType<typeof useDesignerInit> };
      finishRetry: () => Promise<void>;
    }> {
      vi.mocked(DesignerStorage.getActiveDesignId).mockReturnValue(remembered.id);
      vi.mocked(DesignerStorage.initializeDesigner).mockResolvedValueOnce(
        err(storageUnavailable('indexedDB', new Error('storage error')))
      );
      const { result } = renderHook(() => useDesignerInit());
      await waitFor(() => expect(result.current.restoreFailed).toBe(true));

      let resolveRetry: (
        value: Awaited<ReturnType<typeof DesignerStorage.initializeDesigner>>
      ) => void = () => undefined;
      vi.mocked(DesignerStorage.initializeDesigner).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveRetry = resolve;
        })
      );
      act(() => result.current.retry());
      return {
        result,
        finishRetry: () => act(async () => resolveRetry(ok(remembered))),
      };
    }

    it('keeps a design that the user opens', async () => {
      const { result, finishRetry } = await startRetry();
      const picked: SavedDesign = { ...mockDesign, id: designId('picked-design'), name: 'Picked' };
      act(() => useDesignerStore.getState().loadDesign(picked));
      await finishRetry();

      expect(useDesignerStore.getState().currentDesignId).toBe('picked-design');
      expect(result.current.restoreFailed).toBe(false);
      expect(result.current.retrying).toBe(false);
    });

    it('keeps a new design that the user starts, before it has an ID', async () => {
      vi.mocked(DesignerStorage.createNewDesign).mockReturnValue(new Promise(() => undefined));
      const { result, finishRetry } = await startRetry();
      act(() => useDesignerStore.getState().newDesign());
      await waitFor(() => expect(DesignerStorage.createNewDesign).toHaveBeenCalled());
      await finishRetry();

      expect(useDesignerStore.getState().currentDesignId).toBeNull();
      expect(useDesignerStore.getState().designName).toBe('Untitled Bin');
      expect(result.current.restoreFailed).toBe(false);
    });

    it('keeps the blank bin that the user saves by naming it', async () => {
      const { result, finishRetry } = await startRetry();
      act(() => {
        useDesignerStore.getState().setDesignName('Named');
        useDesignerStore.getState().setCurrentDesignId('named-design');
      });
      await finishRetry();

      expect(useDesignerStore.getState().currentDesignId).toBe('named-design');
      expect(useDesignerStore.getState().designName).toBe('Named');
      expect(result.current.restoreFailed).toBe(false);
    });
  });
});
