import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutoSave } from '@/shared/hooks';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useToastStore } from '@/core/store/toast';
import { notePulledCopy } from '@/core/store/openLayoutSaves';
import { createTestLayout, resetAllStores, setupFakeTimers } from '@/test/testUtils';
import * as storage from '@/core/storage';
import type { SaveResult } from '@/core/storage';
import {
  err,
  isErr,
  ok,
  storageNotFound,
  storageQuotaExceeded,
  storageUnavailable,
} from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { gridUnits, heightUnits, layoutId } from '@/core/types';
import type { Layout, LayoutLibrary, LayoutPreview } from '@/core/types';
import { captureException, trackLayoutSaveFailure } from '@/shared/analytics/posthog';
import { layoutCommands } from '@/test/layoutCommands';
import { saveEdits } from '@/shared/pwa/saveBeforeReload';

vi.mock('@/shared/analytics/posthog', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  trackLayoutSaveFailure: vi.fn(),
  captureException: vi.fn(),
}));

// Mock the storage module with atomic API functions
// Note: vi.mock is hoisted, so we must define the factory inline
vi.mock('@/core/storage', () => {
  const mockPreview = {
    drawerWidth: 10,
    drawerDepth: 8,
    drawerHeight: 12,
    binCount: 0,
    layerCount: 1,
    binMap: [],
  };

  return {
    // Storage functions
    saveLayoutSync: vi.fn(),
    saveLayoutAsync: vi.fn().mockResolvedValue(undefined),
    loadLayoutSync: vi.fn(),
    loadLayoutAsync: vi.fn(),
    deleteLayoutSync: vi.fn(),
    saveLibrary: vi.fn(),
    computeLayoutPreview: vi.fn(() => mockPreview),
    getLayoutStorageKey: vi.fn((id: string) => `gridfinity-layout-${id}`),
    saveLibraryResult: vi.fn(() => ({ ok: true, value: undefined })),
    saveLayout: vi.fn(),
    loadLayout: vi.fn(),
    clearStorage: vi.fn(),
    exportLayout: vi.fn(),
    importLayout: vi.fn(),
    downloadLayoutAsFile: vi.fn(),

    // Atomic functions used by useAutoSave
    saveLayoutWithMetadata: vi
      .fn()
      .mockImplementation(
        (layoutId: string, _layout: unknown, library: { entries: Array<{ id: string }> }) => {
          const entry = library.entries.find((e: { id: string }) => e.id === layoutId);
          if (!entry) {
            return Promise.resolve({ ok: false, error: { code: 'STORAGE_NOT_FOUND' } });
          }
          return Promise.resolve({
            ok: true,
            value: {
              layoutId,
              entry: { ...entry, modifiedAt: Date.now(), preview: mockPreview },
              library,
            },
          });
        }
      ),
    createLayoutEntry: vi.fn().mockResolvedValue({ ok: true, value: {} }),
    deleteLayoutWithEntry: vi.fn().mockResolvedValue({ ok: true, value: {} }),
    duplicateLayoutEntry: vi.fn().mockResolvedValue({ ok: true, value: {} }),
    switchActiveLayout: vi.fn().mockResolvedValue({ ok: true, value: {} }),
    renameLayoutEntry: vi.fn(() => ({ ok: true, value: { library: {}, renamed: true } })),
    computePreview: vi.fn(() => mockPreview),
  };
});

// Mock the idle utility to execute callbacks immediately (synchronously)
// This simplifies testing since we only need to test debounce behavior
vi.mock('@/shared/utils/idle', () => ({
  scheduleIdleCallback: vi.fn((callback) => {
    // Execute immediately for testing purposes
    callback({ didTimeout: false, timeRemaining: () => 50 });
    return 0;
  }),
  cancelIdleCallback: vi.fn(),
}));

const SAVE_DEBOUNCE_MS = 1000;
const TEST_LAYOUT_ID = layoutId('test-layout-id');

const MOCK_PREVIEW: LayoutPreview = {
  drawerWidth: gridUnits(10),
  drawerDepth: gridUnits(8),
  drawerHeight: heightUnits(12),
  binCount: 0,
  layerCount: 1,
  binMap: [],
};

/** Mirrors saveLayoutWithMetadata: a missing entry is an error, not a null entry. */
function saveResultFor(id: string, library: LayoutLibrary): Result<SaveResult, StorageError> {
  const entry = library.entries.find((e) => e.id === id);
  if (!entry) return err(storageNotFound(`gridfinity-layout-${id}`));
  return ok({
    layoutId: id,
    entry: { ...entry, modifiedAt: Date.now(), preview: MOCK_PREVIEW },
    library,
  });
}

describe('useAutoSave', () => {
  let timerUtils: ReturnType<typeof setupFakeTimers>;

  beforeEach(() => {
    // Setup fake timers with Date.now() coordination
    timerUtils = setupFakeTimers();
    vi.clearAllMocks();

    // Reset all stores for isolation
    resetAllStores();

    // Set active layout ID for auto-save tests
    useLayoutStore.setState({ activeLayoutId: TEST_LAYOUT_ID });
    useLibraryStore.setState({ isLoaded: true });

    localStorage.clear();
  });

  afterEach(() => {
    timerUtils.cleanup(); // Restore real timers
    vi.restoreAllMocks();
  });

  describe('debounced save', () => {
    it('saves layout after debounce delay', async () => {
      renderHook(() => useAutoSave());

      // Immediately after mount, save should not have been called
      expect(storage.saveLayoutWithMetadata).not.toHaveBeenCalled();

      // Advance time past debounce
      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // Now save should have been called
      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledTimes(1);
      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledWith(
        TEST_LAYOUT_ID,
        useLayoutStore.getState().layout,
        useLibraryStore.getState().library
      );
    });

    it('does not save before debounce delay completes', () => {
      renderHook(() => useAutoSave());

      // Advance time to just before debounce
      act(() => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS - 100);
      });

      expect(storage.saveLayoutWithMetadata).not.toHaveBeenCalled();
    });

    it('resets debounce timer on layout change', async () => {
      renderHook(() => useAutoSave());

      // Advance halfway
      act(() => {
        timerUtils.advanceTime(500);
      });

      // Change layout
      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(12), depth: gridUnits(10) });
      });

      // Advance another 500ms (would be 1000ms total from original)
      act(() => {
        timerUtils.advanceTime(500);
      });

      // Save should NOT have been called (timer was reset)
      expect(storage.saveLayoutWithMetadata).not.toHaveBeenCalled();

      // Advance to complete the new debounce
      await act(async () => {
        timerUtils.advanceTime(500);
        await Promise.resolve();
      });

      // Now save should be called
      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledTimes(1);
    });

    it('saves with latest layout data after multiple rapid changes', async () => {
      renderHook(() => useAutoSave());

      // Make multiple rapid changes
      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(12), depth: gridUnits(10) });
      });
      act(() => {
        timerUtils.advanceTime(200);
        layoutCommands.updateDrawer({ width: gridUnits(14), depth: gridUnits(12) });
      });
      act(() => {
        timerUtils.advanceTime(200);
        layoutCommands.updateDrawer({ width: gridUnits(16), depth: gridUnits(14) });
      });

      // Advance past debounce from last change
      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // Should only save once with final values
      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledTimes(1);
      const savedLayout = (storage.saveLayoutWithMetadata as ReturnType<typeof vi.fn>).mock
        .calls[0][1];
      expect(savedLayout.drawer.width).toBe(16);
      expect(savedLayout.drawer.depth).toBe(14);
    });
  });

  describe('save cancels on unmount', () => {
    it('cancels pending save when unmounted', async () => {
      const { unmount } = renderHook(() => useAutoSave());

      // Advance halfway
      act(() => {
        timerUtils.advanceTime(500);
      });

      // Unmount before save
      unmount();

      // Advance past debounce
      await act(async () => {
        timerUtils.advanceTime(1000);
        await Promise.resolve();
      });

      expect(storage.saveLayoutWithMetadata).not.toHaveBeenCalled();
    });

    it('does not throw when unmounted after save completed', async () => {
      const { unmount } = renderHook(() => useAutoSave());

      // Let save complete
      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledTimes(1);

      expect(() => unmount()).not.toThrow();
    });
  });

  describe('localStorage integration', () => {
    it('calls saveLayoutWithMetadata with current layout and library', async () => {
      const layout = useLayoutStore.getState().layout;
      const library = useLibraryStore.getState().library;
      renderHook(() => useAutoSave());

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledWith(TEST_LAYOUT_ID, layout, library);
    });

    it('saves updated layout after modification', async () => {
      renderHook(() => useAutoSave());

      // Modify layout
      act(() => {
        const { layout } = useLayoutStore.getState();
        const { addBin } = layoutCommands;
        addBin({
          layerId: layout.layers[0].id,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: layout.categories[0].id,
          label: 'Test',
          notes: '',
        });
      });

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      const savedLayout = (storage.saveLayoutWithMetadata as ReturnType<typeof vi.fn>).mock
        .calls[0][1];
      expect(savedLayout.bins.length).toBeGreaterThan(0);
      expect(savedLayout.bins[0].label).toBe('Test');
    });

    it('does not save when activeLayoutId is null', async () => {
      useLayoutStore.setState({ activeLayoutId: null });

      renderHook(() => useAutoSave());

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      expect(storage.saveLayoutWithMetadata).not.toHaveBeenCalled();
    });

    it('does not save when activeLayoutId is __shared_preview__', async () => {
      // Set activeLayoutId to shared preview (temporary layout)
      useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID });

      renderHook(() => useAutoSave());

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // Should not have called save for temporary shared preview
      expect(storage.saveLayoutWithMetadata).not.toHaveBeenCalled();
    });
  });

  describe('error handling', () => {
    it('shows error toast when save fails with quota exceeded', async () => {
      // Return an Err result with quota exceeded error
      vi.mocked(storage.saveLayoutWithMetadata).mockResolvedValue(err(storageQuotaExceeded()));

      renderHook(() => useAutoSave());

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0].type).toBe('error');
      // The message comes from getUserMessage which reads from ERROR_CATALOG
      expect(toasts[0].message).toContain('Storage');
    });

    it('shows error toast when save fails with storage unavailable', async () => {
      vi.mocked(storage.saveLayoutWithMetadata).mockResolvedValue(
        err(storageUnavailable('indexedDB'))
      );

      renderHook(() => useAutoSave());

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0].type).toBe('error');
    });

    it('only shows error toast once per failure session', async () => {
      vi.mocked(storage.saveLayoutWithMetadata).mockResolvedValue(err(storageQuotaExceeded()));

      renderHook(() => useAutoSave());

      // First save attempt
      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      expect(useToastStore.getState().toasts).toHaveLength(1);

      // Trigger another save by changing layout
      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(12), depth: gridUnits(10) });
      });

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // Should still only have one toast (not spamming)
      expect(useToastStore.getState().toasts).toHaveLength(1);
    });

    it('shows persistent toast after 3 consecutive failures', async () => {
      vi.mocked(storage.saveLayoutWithMetadata).mockResolvedValue(err(storageQuotaExceeded()));

      renderHook(() => useAutoSave());

      // First failure
      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });
      expect(useToastStore.getState().toasts).toHaveLength(1);

      // Clear toasts to track new ones
      useToastStore.setState({ toasts: [] });

      // Second failure
      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(12), depth: gridUnits(10) });
      });
      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });
      // Second failure doesn't show new toast due to hasShownErrorRef
      expect(useToastStore.getState().toasts).toHaveLength(0);

      // Third failure - should show persistent (non-auto-dismiss) toast
      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(14), depth: gridUnits(12) });
      });
      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // After 3 failures, we show a persistent toast
      const toasts = useToastStore.getState().toasts;
      expect(toasts.length).toBeGreaterThanOrEqual(1);
      // The most recent toast should be the persistent one
      const lastToast = toasts[toasts.length - 1];
      expect(lastToast.type).toBe('error');
    });

    it('resets error flag after successful save', async () => {
      const saveLayoutWithMetadataMock = vi.mocked(storage.saveLayoutWithMetadata);

      // First call fails
      saveLayoutWithMetadataMock.mockResolvedValueOnce(err(storageQuotaExceeded()));

      renderHook(() => useAutoSave());

      // First save fails
      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      expect(useToastStore.getState().toasts).toHaveLength(1);

      // Clear toasts for clean test
      useToastStore.setState({ toasts: [] });

      // Next save succeeds - return proper structure
      saveLayoutWithMetadataMock.mockImplementation((id, _layout, library) =>
        Promise.resolve(saveResultFor(id, library))
      );

      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(12), depth: gridUnits(10) });
      });

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // No new error toast
      expect(useToastStore.getState().toasts).toHaveLength(0);

      // Make it fail again
      saveLayoutWithMetadataMock.mockResolvedValue(err(storageQuotaExceeded()));

      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(14), depth: gridUnits(12) });
      });

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // Should show error toast again (flag was reset)
      expect(useToastStore.getState().toasts).toHaveLength(1);
    });
  });

  describe('multiple hook instances', () => {
    it('each instance manages its own debounce', async () => {
      const { unmount: unmount1 } = renderHook(() => useAutoSave());
      const { unmount: unmount2 } = renderHook(() => useAutoSave());

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // Both instances should trigger save
      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledTimes(2);

      unmount1();
      unmount2();
    });
  });

  describe('library entry updates', () => {
    it('updates library entry modifiedAt on save', async () => {
      // Get initial modifiedAt
      const initialEntry = useLibraryStore.getState().library.entries[0];
      const initialModifiedAt = initialEntry.modifiedAt;

      renderHook(() => useAutoSave());

      // Trigger a layout change
      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(12), depth: gridUnits(10) });
      });

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // Check that modifiedAt was updated
      const updatedEntry = useLibraryStore.getState().library.entries[0];
      expect(updatedEntry.modifiedAt).toBeGreaterThanOrEqual(initialModifiedAt);
    });
  });

  describe('race condition prevention', () => {
    it('stores the saved entry but does not show saved when the layout switched during the save', async () => {
      let saved: LayoutLibrary | null = null;
      vi.mocked(storage.saveLayoutWithMetadata).mockImplementation(async (id, _layout, library) => {
        useLayoutStore.setState({ activeLayoutId: layoutId('different-layout-id') });
        const result = saveResultFor(id, library);
        if (isErr(result)) return result;
        saved = { ...library, entries: [result.value.entry] };
        return ok({ ...result.value, library: saved });
      });

      const { result } = renderHook(() => useAutoSave());

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // The save read the library only after every earlier library write, so
      // what it returns holds them all.
      expect(saved).not.toBeNull();
      expect(useLibraryStore.getState().library).toBe(saved);
      expect(result.current).toBe('idle');
    });

    it('updates library if layout has not changed during save', async () => {
      // Reset mock to default implementation (no layout switch during save)
      vi.mocked(storage.saveLayoutWithMetadata).mockImplementation((id, _layout, library) =>
        Promise.resolve(saveResultFor(id, library))
      );

      // Track setLibrary calls AFTER mock setup
      const setLibrarySpy = vi.spyOn(useLibraryStore.getState(), 'setLibrary');

      renderHook(() => useAutoSave());

      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // setLibrary SHOULD be called because layout didn't change
      expect(setLibrarySpy).toHaveBeenCalled();

      setLibrarySpy.mockRestore();
    });

    it('uses fresh library state when saving (not stale closure)', async () => {
      // Reset mock to default implementation
      vi.mocked(storage.saveLayoutWithMetadata).mockImplementation((id, _layout, library) =>
        Promise.resolve(saveResultFor(id, library))
      );

      renderHook(() => useAutoSave());

      // Advance halfway through debounce
      act(() => {
        timerUtils.advanceTime(500);
      });

      // Modify library state after hook was rendered but before save
      const currentLibrary = useLibraryStore.getState().library;
      const modifiedLibrary = {
        ...currentLibrary,
        settings: { authorName: 'Modified Author' },
      };
      act(() => {
        useLibraryStore.setState({ library: modifiedLibrary });
      });

      // Trigger a layout change to reset the debounce and use fresh state
      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(15), depth: gridUnits(10) });
      });

      // Complete the debounce
      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });

      // saveLayoutWithMetadata should be called with the FRESH library
      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledWith(
        TEST_LAYOUT_ID,
        expect.any(Object),
        expect.objectContaining({
          settings: { authorName: 'Modified Author' },
        })
      );
    });
  });

  describe('retry after a failed save', () => {
    const save = vi.mocked(storage.saveLayoutWithMetadata);

    async function advance(ms: number): Promise<void> {
      await act(async () => {
        timerUtils.advanceTime(ms);
        for (let i = 0; i < 5; i++) await Promise.resolve();
      });
    }

    async function settle(): Promise<void> {
      await act(async () => {
        for (let i = 0; i < 5; i++) await Promise.resolve();
      });
    }

    function editLayout(width: number): void {
      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(width), depth: gridUnits(10) });
      });
    }

    beforeEach(() => {
      save.mockImplementation((id, _layout, library) =>
        Promise.resolve(saveResultFor(id, library))
      );
    });

    // A failed save can still leave its copy in storage: the layout write lands
    // and the library write fails. A pulled copy is then no longer known to be
    // stored, so a return to it must be written.
    it('writes the pulled layout after a failed save of an edit, when the store returns to it', async () => {
      const pulled = useLayoutStore.getState().layout;
      notePulledCopy(TEST_LAYOUT_ID, Date.now(), pulled);
      save.mockResolvedValueOnce(err(storageUnavailable('indexedDB')));
      renderHook(() => useAutoSave());

      editLayout(12);
      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);

      act(() => {
        useLayoutStore.setState({ layout: pulled });
      });
      await advance(SAVE_DEBOUNCE_MS);

      expect(save).toHaveBeenCalledTimes(2);
      expect(save).toHaveBeenLastCalledWith(TEST_LAYOUT_ID, pulled, expect.anything());
    });

    it('saves the layout again by itself once storage recovers, with no further edit', async () => {
      save.mockResolvedValueOnce(err(storageQuotaExceeded()));
      const { result } = renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);
      expect(result.current).toBe('error');

      await advance(1999);
      expect(save).toHaveBeenCalledTimes(1);

      await advance(1);
      expect(save).toHaveBeenCalledTimes(2);
      expect(save).toHaveBeenLastCalledWith(
        TEST_LAYOUT_ID,
        useLayoutStore.getState().layout,
        useLibraryStore.getState().library
      );
      expect(result.current).toBe('saved');
    });

    it('backs off 2 s, 5 s, 15 s, 30 s, then every 60 s while the save keeps failing', async () => {
      save.mockResolvedValue(err(storageQuotaExceeded()));
      renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);

      const expectedGaps = [2000, 5000, 15000, 30000, 60000, 60000];
      for (const [index, gap] of expectedGaps.entries()) {
        await advance(gap - 1);
        expect(save).toHaveBeenCalledTimes(index + 1);
        await advance(1);
        expect(save).toHaveBeenCalledTimes(index + 2);
      }
    });

    it('stops retrying, and clears the failure, once the layout is deleted', async () => {
      save.mockResolvedValueOnce(err(storageQuotaExceeded()));
      const { result } = renderHook(() => useAutoSave());
      const errorToasts = (): number =>
        useToastStore.getState().toasts.filter((toast) => toast.type === 'error').length;

      await advance(SAVE_DEBOUNCE_MS);
      expect(result.current).toBe('error');
      expect(errorToasts()).toBe(1);

      const { library } = useLibraryStore.getState();
      useLibraryStore.getState().setLibrary({
        ...library,
        entries: library.entries.filter((entry) => entry.id !== TEST_LAYOUT_ID),
      });
      await advance(2000);

      expect(save).toHaveBeenCalledTimes(1);
      expect(result.current).toBe('idle');
      expect(errorToasts()).toBe(0);

      await advance(120_000);
      expect(save).toHaveBeenCalledTimes(1);
    });

    it('stops retrying once a save succeeds', async () => {
      save.mockResolvedValueOnce(err(storageQuotaExceeded()));
      const { result } = renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      await advance(2000);
      expect(save).toHaveBeenCalledTimes(2);
      expect(result.current).toBe('saved');

      await advance(120_000);
      expect(save).toHaveBeenCalledTimes(2);
      expect(result.current).toBe('idle');
    });

    it('keeps showing the failure while a later save runs, until one succeeds', async () => {
      let finishSave = (): void => {};
      save.mockResolvedValueOnce(err(storageQuotaExceeded()));
      save.mockImplementationOnce(
        (id, _layout, library) =>
          new Promise((resolve) => {
            finishSave = () => resolve(saveResultFor(id, library));
          })
      );
      const { result } = renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      editLayout(12);
      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(2);
      expect(result.current).toBe('error');

      finishSave();
      await settle();
      expect(result.current).toBe('saved');
    });

    it('runs one save at a time, then writes the newest layout', async () => {
      let finishFirstSave = (): void => {};
      save.mockImplementationOnce(
        (id, _layout, library) =>
          new Promise((resolve) => {
            finishFirstSave = () => resolve(saveResultFor(id, library));
          })
      );
      renderHook(() => useAutoSave());

      editLayout(12);
      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);

      editLayout(14);
      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);

      finishFirstSave();
      await settle();
      expect(save).toHaveBeenCalledTimes(2);
      const newestWrite = save.mock.calls[1][1];
      expect(newestWrite).toBe(useLayoutStore.getState().layout);
      expect(newestWrite.drawer.width).toBe(14);
    });

    it('keeps the failure when an edit queued behind a successful save fails', async () => {
      let finishFirstSave = (): void => {};
      save.mockImplementationOnce(
        (id, _layout, library) =>
          new Promise((resolve) => {
            finishFirstSave = () => resolve(saveResultFor(id, library));
          })
      );
      const { result } = renderHook(() => useAutoSave());

      editLayout(12);
      await advance(SAVE_DEBOUNCE_MS);
      editLayout(14);
      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);

      save.mockResolvedValue(err(storageQuotaExceeded()));
      finishFirstSave();
      await settle();
      expect(save).toHaveBeenCalledTimes(2);
      expect(result.current).toBe('error');

      await advance(2000);
      expect(save).toHaveBeenCalledTimes(3);
      expect(result.current).toBe('error');

      await advance(500);
      expect(result.current).toBe('error');
    });

    it.each(['focus', 'online'])('retries right away when the window fires %s', async (type) => {
      save.mockResolvedValueOnce(err(storageQuotaExceeded()));
      const { result } = renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);

      act(() => {
        window.dispatchEvent(new Event(type));
      });
      await settle();

      expect(save).toHaveBeenCalledTimes(2);
      expect(result.current).toBe('saved');
    });

    it.each(['focus', 'online'])('does not save on %s when nothing failed', async (type) => {
      renderHook(() => useAutoSave());
      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);

      act(() => {
        window.dispatchEvent(new Event(type));
      });
      await settle();

      expect(save).toHaveBeenCalledTimes(1);
    });

    it('saves the current layout on a retry, not the layout from the failed attempt', async () => {
      save.mockResolvedValueOnce(err(storageQuotaExceeded()));
      renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      const failedLayout = save.mock.calls[0][1];

      editLayout(13);
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await settle();

      expect(save).toHaveBeenCalledTimes(2);
      const retriedLayout = save.mock.calls[1][1];
      expect(retriedLayout).not.toBe(failedLayout);
      expect(retriedLayout).toBe(useLayoutStore.getState().layout);
      expect(retriedLayout.drawer.width).toBe(13);
    });

    it("never writes one layout's content under another layout's id after a switch mid-save", async () => {
      const layoutA = useLayoutStore.getState().layout;
      const idB = layoutId('layout-b');
      const layoutB: Layout = createTestLayout({ name: 'Layout B' });
      const library = useLibraryStore.getState().library;
      useLibraryStore.setState({
        library: { ...library, entries: [...library.entries, { ...library.entries[0], id: idB }] },
      });

      save.mockImplementationOnce(() => {
        useLayoutStore.getState().importLayout(layoutB, idB, 'init');
        return Promise.resolve(err(storageQuotaExceeded()));
      });
      renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0][0]).toBe(TEST_LAYOUT_ID);
      expect(save.mock.calls[0][1]).toBe(layoutA);

      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await settle();
      expect(save).toHaveBeenCalledTimes(3);
      expect(save.mock.calls[1][0]).toBe(TEST_LAYOUT_ID);
      expect(save.mock.calls[1][1]).toBe(layoutA);

      await advance(120_000);
      for (const [id, layout] of save.mock.calls.slice(2)) {
        expect(id).toBe(idB);
        expect(layout).toBe(useLayoutStore.getState().layout);
        expect(layout.name).toBe('Layout B');
      }
    });

    it('stops retrying and leaves no timers after unmount', async () => {
      save.mockResolvedValue(err(storageQuotaExceeded()));
      const { unmount } = renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);

      unmount();
      expect(vi.getTimerCount()).toBe(0);

      await advance(120_000);
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await settle();
      expect(save).toHaveBeenCalledTimes(1);
    });

    it('treats a save that throws as a failure: reports it and retries', async () => {
      const thrown = new Error('backend exploded');
      save.mockRejectedValueOnce(thrown);
      const { result } = renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      expect(result.current).toBe('error');
      expect(captureException).toHaveBeenCalledWith(thrown, expect.any(Object));

      await advance(2000);
      expect(save).toHaveBeenCalledTimes(2);
      expect(result.current).toBe('saved');
    });

    it('reports a failed save to analytics once per edit, not once per retry', async () => {
      save.mockResolvedValue(err(storageQuotaExceeded()));
      renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      await advance(2000);
      await advance(5000);
      expect(save).toHaveBeenCalledTimes(3);
      expect(trackLayoutSaveFailure).toHaveBeenCalledTimes(1);
    });

    it('dismisses the save-failure toast once a retry succeeds', async () => {
      save.mockResolvedValueOnce(err(storageQuotaExceeded()));
      renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      expect(useToastStore.getState().toasts).toHaveLength(1);

      await advance(2000);
      expect(useToastStore.getState().toasts).toHaveLength(0);
    });
  });

  describe('unload guard', () => {
    const save = vi.mocked(storage.saveLayoutWithMetadata);

    function unloadIsBlocked(): boolean {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }

    async function advance(ms: number): Promise<void> {
      await act(async () => {
        timerUtils.advanceTime(ms);
        for (let i = 0; i < 5; i++) await Promise.resolve();
      });
    }

    beforeEach(() => {
      save.mockImplementation((id, _layout, library) =>
        Promise.resolve(saveResultFor(id, library))
      );
    });

    it('does not block a reload of a layout that has no edits', async () => {
      renderHook(() => useAutoSave());
      expect(unloadIsBlocked()).toBe(false);

      await advance(SAVE_DEBOUNCE_MS);
      expect(unloadIsBlocked()).toBe(false);
    });

    it('blocks a reload while an edit waits to save, and stops once it is saved', async () => {
      renderHook(() => useAutoSave());

      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(12), depth: gridUnits(10) });
      });
      expect(unloadIsBlocked()).toBe(true);

      await advance(SAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);
      expect(unloadIsBlocked()).toBe(false);
    });

    it('blocks a reload while a save is failed, and stops once a retry saves', async () => {
      save.mockResolvedValueOnce(err(storageQuotaExceeded()));
      renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      expect(unloadIsBlocked()).toBe(true);

      await advance(2000);
      expect(save).toHaveBeenCalledTimes(2);
      expect(unloadIsBlocked()).toBe(false);
    });

    it('removes the guard on unmount', async () => {
      save.mockResolvedValue(err(storageQuotaExceeded()));
      const { unmount } = renderHook(() => useAutoSave());

      await advance(SAVE_DEBOUNCE_MS);
      expect(unloadIsBlocked()).toBe(true);

      unmount();
      expect(unloadIsBlocked()).toBe(false);
    });
  });

  describe('before the app reloads itself', () => {
    const save = vi.mocked(storage.saveLayoutWithMetadata);

    function widen(width: number): void {
      act(() => {
        layoutCommands.updateDrawer({ width: gridUnits(width), depth: gridUnits(10) });
      });
    }

    /** Each round of saves is a task of its own, so the clock has to move for it. */
    async function saveRounds(): Promise<boolean> {
      const saved = saveEdits();
      await vi.advanceTimersByTimeAsync(10);
      return saved;
    }

    function unloadIsBlocked(): boolean {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }

    beforeEach(() => {
      save.mockImplementation((id, _layout, library) =>
        Promise.resolve(saveResultFor(id, library))
      );
    });

    it('saves an edit that still waits, and then lets the page go without a question', async () => {
      renderHook(() => useAutoSave());
      widen(12);
      expect(unloadIsBlocked()).toBe(true);

      // No act(): the reload does not wait for React to draw the saved state.
      await saveRounds();
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0][1].drawer.width).toBe(12);
      expect(unloadIsBlocked()).toBe(false);
      await act(async () => {});
    });

    it('waits for the save under way and for the newer edit behind it', async () => {
      const finish: (() => void)[] = [];
      save.mockImplementation(
        (id, _layout, library) =>
          new Promise((resolve) => finish.push(() => resolve(saveResultFor(id, library))))
      );
      renderHook(() => useAutoSave());
      widen(12);
      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });
      expect(save).toHaveBeenCalledTimes(1);

      widen(14);
      let ready = false;
      await act(async () => {
        void saveEdits().then(() => (ready = true));
        await vi.advanceTimersByTimeAsync(1);
        finish[0]();
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(save).toHaveBeenCalledTimes(2);
      expect(save.mock.calls[1][1].drawer.width).toBe(14);
      expect(ready).toBe(false);

      await act(async () => {
        finish[1]();
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(ready).toBe(true);
    });

    it('also saves an edit that is made while it waits', async () => {
      const finish: (() => void)[] = [];
      save.mockImplementation(
        (id, _layout, library) =>
          new Promise((resolve) => finish.push(() => resolve(saveResultFor(id, library))))
      );
      renderHook(() => useAutoSave());
      widen(12);
      const saved = saveEdits();
      await vi.advanceTimersByTimeAsync(1);
      widen(14);
      await act(async () => {
        finish[0]();
        await vi.advanceTimersByTimeAsync(10);
        finish[1]?.();
        await vi.advanceTimersByTimeAsync(10);
        await saved;
      });

      expect(save).toHaveBeenCalledTimes(2);
      expect(save.mock.calls[1][1].drawer.width).toBe(14);
      expect(unloadIsBlocked()).toBe(false);
    });

    it('still asks when the save fails, or when the layout changed again', async () => {
      renderHook(() => useAutoSave());
      save.mockResolvedValueOnce(err(storageQuotaExceeded()));
      widen(12);
      expect(await act(saveRounds)).toBe(false);
      expect(unloadIsBlocked()).toBe(true);

      expect(await act(saveRounds)).toBe(true);
      expect(unloadIsBlocked()).toBe(false);
      widen(14);
      expect(unloadIsBlocked()).toBe(true);
    });

    it('writes nothing when no edit waits, and nothing after unmount', async () => {
      const { unmount } = renderHook(() => useAutoSave());
      await act(async () => {
        timerUtils.advanceTime(SAVE_DEBOUNCE_MS);
        await Promise.resolve();
      });
      save.mockClear();
      await act(saveRounds);
      widen(12);
      unmount();
      await saveRounds();
      expect(save).not.toHaveBeenCalled();
    });
  });
});
