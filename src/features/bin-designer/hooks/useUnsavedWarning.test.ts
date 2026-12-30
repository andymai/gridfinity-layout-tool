import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useUnsavedWarning } from './useUnsavedWarning';
import { useAutoSave } from '@/features/bin-designer/hooks/useAutoSave';
import { _resetDesignSaveGate } from '@/features/bin-designer/hooks/designSaveGate';
import { useDesignerStore } from '../store/designer';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_GENERATION_STATE,
} from '@/features/bin-designer/constants/defaults';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { ok, err, storageUnavailable } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { designId } from '@/core/types';
import { _resetSaversForTests } from '@/shared/pwa/saveBeforeReload';
import { resetAllStores } from '@/test/testUtils';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';

vi.mock('@/features/bin-designer/storage/DesignerStorage');
vi.mock('@/features/bin-designer/utils/thumbnail', () => ({
  captureThumbnailAtPreset: () => null,
}));

describe('useUnsavedWarning', () => {
  let addSpy: ReturnType<typeof vi.spyOn>;
  let removeSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    addSpy = vi.spyOn(window, 'addEventListener');
    removeSpy = vi.spyOn(window, 'removeEventListener');
    vi.mocked(DesignerStorage.loadDesign).mockResolvedValue(
      err(storageUnavailable('indexedDB', new Error('closed')))
    );

    // Reset to clean state
    useDesignerStore.setState({
      currentDesignId: null,
      params: { ...DEFAULT_BIN_PARAMS },
      history: { past: [], future: [] },
    });
  });

  it('should not register listener when no unsaved changes', () => {
    renderHook(() => useUnsavedWarning());

    const beforeunloadCalls = addSpy.mock.calls.filter(
      ([event]: [string, ...unknown[]]) => event === 'beforeunload'
    );
    expect(beforeunloadCalls).toHaveLength(0);
  });

  it('should not register listener when design is saved (has ID)', () => {
    useDesignerStore.setState({
      currentDesignId: 'saved-id',
      history: { past: [{ params: DEFAULT_BIN_PARAMS, mesh: null }], future: [] },
    });

    renderHook(() => useUnsavedWarning());

    const beforeunloadCalls = addSpy.mock.calls.filter(
      ([event]: [string, ...unknown[]]) => event === 'beforeunload'
    );
    expect(beforeunloadCalls).toHaveLength(0);
  });

  it('should register listener when untitled design has history', () => {
    useDesignerStore.setState({
      currentDesignId: null,
      history: { past: [{ params: DEFAULT_BIN_PARAMS, mesh: null }], future: [] },
    });

    renderHook(() => useUnsavedWarning());

    const beforeunloadCalls = addSpy.mock.calls.filter(
      ([event]: [string, ...unknown[]]) => event === 'beforeunload'
    );
    expect(beforeunloadCalls).toHaveLength(1);
  });

  it('should remove listener on unmount', () => {
    useDesignerStore.setState({
      currentDesignId: null,
      history: { past: [{ params: DEFAULT_BIN_PARAMS, mesh: null }], future: [] },
    });

    const { unmount } = renderHook(() => useUnsavedWarning());
    unmount();

    const removeCalls = removeSpy.mock.calls.filter(
      ([event]: [string, ...unknown[]]) => event === 'beforeunload'
    );
    expect(removeCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('should call preventDefault on beforeunload event', () => {
    useDesignerStore.setState({
      currentDesignId: null,
      history: { past: [{ params: DEFAULT_BIN_PARAMS, mesh: null }], future: [] },
    });

    renderHook(() => useUnsavedWarning());

    const handler = addSpy.mock.calls.find(
      ([event]: [string, ...unknown[]]) => event === 'beforeunload'
    )?.[1] as EventListener;

    const event = new Event('beforeunload');
    const preventSpy = vi.spyOn(event, 'preventDefault');

    handler(event);

    expect(preventSpy).toHaveBeenCalled();
  });

  describe('a saved design', () => {
    beforeEach(() => {
      resetAllStores();
      vi.useFakeTimers();
      vi.mocked(DesignerStorage.updateDesignParams).mockReset();
      _resetDesignSaveGate();
      _resetSaversForTests();
      useDesignerStore.setState({
        currentDesignId: 'saved-id',
        itemKind: 'bin',
        saveStatus: 'idle',
        generation: { ...DEFAULT_GENERATION_STATE, status: 'complete' },
      });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const storeWith = (result: Result<SavedDesign, StorageError>): void => {
      vi.mocked(DesignerStorage.updateDesignParams).mockResolvedValue(result);
    };

    const savedDesign = (params: BinParams): SavedDesign => ({
      id: designId('saved-id'),
      name: 'Saved Bin',
      params,
      thumbnail: null,
      exportFileNameConfig: null,
      createdAt: '2026-01-22T00:00:00.000Z',
      updatedAt: '2026-01-22T00:01:00.000Z',
    });

    const renderDesigner = () =>
      renderHook(() => {
        useAutoSave();
        useUnsavedWarning();
      });

    const leave = (): boolean => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    const runAutosave = async (): Promise<void> => {
      await act(async () => {
        vi.advanceTimersByTime(1100);
      });
      await act(async () => {
        vi.advanceTimersByTime(200);
      });
      await act(async () => {});
    };

    it('asks before a reload while a change is not stored', () => {
      const { unmount } = renderDesigner();
      act(() => useDesignerStore.getState().setParam('width', 4));

      expect(leave()).toBe(true);
      unmount();
    });

    it('lets the page go once the autosave stored the change', async () => {
      storeWith(ok(savedDesign({ ...DEFAULT_BIN_PARAMS, width: 4 })));
      const { unmount } = renderDesigner();
      act(() => useDesignerStore.getState().setParam('width', 4));
      await runAutosave();

      expect(DesignerStorage.updateDesignParams).toHaveBeenCalled();
      expect(leave()).toBe(false);
      unmount();
    });

    it('keeps asking after a write that failed', async () => {
      storeWith(err(storageUnavailable('indexedDB')));
      const { unmount } = renderDesigner();
      act(() => useDesignerStore.getState().setParam('width', 4));
      await runAutosave();

      expect(DesignerStorage.updateDesignParams).toHaveBeenCalled();
      expect(leave()).toBe(true);
      unmount();
    });

    it('has no beforeunload listener when opened and not changed', () => {
      const { unmount } = renderDesigner();

      const beforeunloadCalls = addSpy.mock.calls.filter(
        ([event]: [string, ...unknown[]]) => event === 'beforeunload'
      );
      expect(beforeunloadCalls).toHaveLength(0);
      expect(leave()).toBe(false);
      unmount();
    });
  });
});
