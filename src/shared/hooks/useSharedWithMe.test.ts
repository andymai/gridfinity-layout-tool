import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSharedWithMe } from '@/shared/hooks/useSharedWithMe';
import { useSharedWithMeStore } from '@/core/store/sharedWithMe';
import { useLayoutStore } from '@/core/store/layout';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useToastStore } from '@/core/store/toast';
import { createDefaultLayout, SHARED_PREVIEW_ID } from '@/core/constants';
import type { SharedWithMeEntry, Layout } from '@/core/types';
import { binId, categoryId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import { ok } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type * as Storage from '@/core/storage';
import { registerDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';
import { portWithLateCheck } from '@/test/mocks/designStorePort';

// Mock the API module
vi.mock('@/core/api/share', () => ({
  fetchShare: vi.fn(),
}));

vi.mock('@/core/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof Storage>()),
  restoreSharedDesigns: vi.fn((_shareId: string, layout: Layout) =>
    Promise.resolve({ layout, designIds: {} })
  ),
}));

import { fetchShare } from '@/core/api/share';
import { restoreSharedDesigns } from '@/core/storage';

const mockFetchShare = vi.mocked(fetchShare);

function createTestEntry(overrides?: Partial<SharedWithMeEntry>): SharedWithMeEntry {
  return {
    id: 'entry-1',
    sourceShareId: 'share-abc123',
    name: 'Shared Layout',
    authorName: 'Test Author',
    permission: 'view',
    preview: {
      drawerWidth: gridUnits(10),
      drawerDepth: gridUnits(8),
      drawerHeight: heightUnits(12),
      binCount: 0,
      layerCount: 1,
    },
    addedAt: Date.now(),
    lastAccessedAt: Date.now(),
    status: 'available',
    ...overrides,
  };
}

function createTestLayout(): Layout {
  return {
    ...createDefaultLayout(),
    name: 'Shared Test Layout',
    bins: [
      {
        id: binId('bin-1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: layerId('layer-1'),
        category: categoryId('cat-1'),
        label: 'Test Bin',
        notes: '',
      },
    ],
  };
}

describe('useSharedWithMe', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset stores
    useSharedWithMeStore.setState({
      entries: [],
      isLoaded: true,
    });

    useLayoutStore.setState({
      layout: createDefaultLayout(),
    });

    useSharedPreviewStore.setState({ sharedPreview: null });

    useHistoryStore.getState().clear();
    useToastStore.setState({ toasts: [] });

    // Mock online status
    Object.defineProperty(navigator, 'onLine', {
      value: true,
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('initial state', () => {
    it('returns shared with me entries from store', () => {
      const entries = [createTestEntry()];
      useSharedWithMeStore.setState({ entries });

      const { result } = renderHook(() => useSharedWithMe());

      expect(result.current.sharedWithMe).toEqual(entries);
      expect(result.current.isLoaded).toBe(true);
      expect(result.current.status).toBe('idle');
      expect(result.current.error).toBeNull();
    });

    it('returns empty array when no shared layouts', () => {
      const { result } = renderHook(() => useSharedWithMe());

      expect(result.current.sharedWithMe).toEqual([]);
    });
  });

  describe('openSharedLayout', () => {
    it('fetches and loads shared layout on success', async () => {
      const entry = createTestEntry();
      const layout = createTestLayout();

      useSharedWithMeStore.setState({
        entries: [entry],
      });

      mockFetchShare.mockResolvedValueOnce({
        ok: true,
        value: {
          layout,
          metadata: {
            createdAt: new Date().toISOString(),
            permission: 'view',
            authorName: 'Test Author',
          },
        },
      });

      const { result } = renderHook(() => useSharedWithMe());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.openSharedLayout(entry);
      });

      expect(success).toBe(true);
      expect(mockFetchShare).toHaveBeenCalledWith('share-abc123');
      expect(result.current.status).toBe('idle');
      expect(result.current.error).toBeNull();
    });

    it('adds a history entry, so Back goes to the layout from before', async () => {
      const entry = createTestEntry();
      mockFetchShare.mockResolvedValueOnce({
        ok: true,
        value: {
          layout: createTestLayout(),
          metadata: { createdAt: '2026-11-01T09:00:00.000Z', permission: 'view' },
        },
      });
      window.history.replaceState(null, '', '/l/Abc123def456/desk');
      onTestFinished(() => window.history.replaceState(null, '', '/'));
      const push = vi.spyOn(window.history, 'pushState');
      const { result } = renderHook(() => useSharedWithMe());
      await act(async () => {
        await result.current.openSharedLayout(entry);
      });
      expect(push).toHaveBeenCalledTimes(1);
      expect(window.location.pathname).toBe('/l/Abc123def456/desk');
    });

    it('keeps the link revision of the copy it opened, for the collab room', async () => {
      const entry = createTestEntry();
      useSharedWithMeStore.setState({ entries: [entry] });
      mockFetchShare.mockResolvedValueOnce({
        ok: true,
        value: {
          layout: createTestLayout(),
          metadata: {
            createdAt: '2026-11-01T09:00:00.000Z',
            lastUpdatedAt: '2026-11-01T10:00:00.000Z',
            permission: 'edit',
          },
        },
      });
      const { result } = renderHook(() => useSharedWithMe());

      await act(async () => {
        await result.current.openSharedLayout(entry);
      });

      expect(useSharedPreviewStore.getState().sharedPreview?.linkUpdatedAt).toBe(
        '2026-11-01T10:00:00.000Z'
      );
    });

    it("restores the share's designs and keeps their id map, for the collab room", async () => {
      const entry = createTestEntry({ permission: 'edit' });
      useSharedWithMeStore.setState({ entries: [entry] });
      const shared = createTestLayout();
      const linkedDesigns = [{ id: 'owner-design', name: 'Tray', params: {} as never }];
      mockFetchShare.mockResolvedValueOnce({
        ok: true,
        value: {
          layout: shared,
          linkedDesigns,
          metadata: { createdAt: '2026-11-01T09:00:00.000Z', permission: 'edit' },
        },
      });
      const restored: Layout = {
        ...shared,
        bins: shared.bins.map((bin) => ({ ...bin, linkedDesignId: designId('design_shared_1') })),
      };
      const designIds = { 'owner-design': designId('design_shared_1') };
      vi.mocked(restoreSharedDesigns).mockResolvedValueOnce({ layout: restored, designIds });
      const { result } = renderHook(() => useSharedWithMe());

      await act(async () => {
        await result.current.openSharedLayout(entry);
      });

      expect(restoreSharedDesigns).toHaveBeenCalledWith('share-abc123', shared, linkedDesigns);
      expect(useLayoutStore.getState().layout.bins[0]?.linkedDesignId).toBe('design_shared_1');
      expect(useSharedPreviewStore.getState().sharedPreview?.designIds).toEqual(designIds);
    });

    it('opens nothing when the designs cannot be checked, and opens on the next try', async () => {
      registerDesignStorePort(portWithLateCheck());
      const entry = createTestEntry();
      useSharedWithMeStore.setState({ entries: [entry] });
      mockFetchShare.mockResolvedValue({
        ok: true,
        value: {
          layout: createTestLayout(),
          linkedDesigns: [{ id: 'owner-design', name: 'Tray', params: {} }],
          metadata: { createdAt: '2026-11-01T09:00:00.000Z', permission: 'view' },
        },
      });
      const { result } = renderHook(() => useSharedWithMe());

      await act(async () => {
        expect(await result.current.openSharedLayout(entry)).toBe(false);
      });
      expect(restoreSharedDesigns).not.toHaveBeenCalled();
      expect(result.current.status).toBe('error');
      await act(async () => {
        expect(await result.current.openSharedLayout(entry)).toBe(true);
      });
      const toast = useToastStore.getState().toasts.at(-1);
      expect(toast?.message).toBe('1 design could not be imported: Tray');
      resetDesignStorePort();
    });

    it('stores nothing for a person who left while the check of a design loaded', async () => {
      const check = Promise.withResolvers<Result<void, StorageError>>();
      const loadBinParamsCheck = vi.fn(() => check.promise);
      registerDesignStorePort({ ...portWithLateCheck(), loadBinParamsCheck });
      const entry = createTestEntry();
      useSharedWithMeStore.setState({ entries: [entry] });
      mockFetchShare.mockResolvedValueOnce({
        ok: true,
        value: {
          layout: createTestLayout(),
          linkedDesigns: [{ id: 'owner-design', name: 'Tray', params: {} }],
          metadata: { createdAt: '2026-11-01T09:00:00.000Z', permission: 'view' },
        },
      });
      vi.mocked(restoreSharedDesigns).mockClear();
      const { result, unmount } = renderHook(() => useSharedWithMe());

      const opening = result.current.openSharedLayout(entry);
      await vi.waitFor(() => expect(loadBinParamsCheck).toHaveBeenCalled());
      unmount();
      check.resolve(ok(undefined));

      expect(await opening).toBe(false);
      expect(restoreSharedDesigns).not.toHaveBeenCalled();
      resetDesignStorePort();
    });

    it('keeps an edited preview that the person does not want to lose', async () => {
      const open = { ...createDefaultLayout(), name: 'Bench' };
      useSharedPreviewStore.getState().setSharedLayoutPreview(open, 'Bench');
      useLayoutStore.setState({
        activeLayoutId: SHARED_PREVIEW_ID,
        layout: { ...open, bins: createTestLayout().bins },
      });
      const entry = createTestEntry();
      useSharedWithMeStore.setState({ entries: [entry], isLoaded: true });
      mockFetchShare.mockResolvedValue({
        ok: true,
        value: {
          layout: createTestLayout(),
          metadata: {
            authorName: 'Test Author',
            permission: 'view',
            createdAt: '2025-01-01T00:00:00.000Z',
            lastUpdatedAt: '2025-01-01T00:00:00.000Z',
          },
          linkedDesigns: [{ id: 'design-1', name: 'Pens' }],
        },
      });
      vi.mocked(restoreSharedDesigns).mockClear();
      const { result } = renderHook(() => useSharedWithMe());

      for (const leave of [false, true]) {
        await act(async () => {
          const opening = result.current.openSharedLayout(entry);
          await vi.waitFor(() =>
            expect(useSharedPreviewStore.getState().leaveQuestion).not.toBeNull()
          );
          useSharedPreviewStore.getState().leaveQuestion?.(leave);
          expect(await opening).toBe(leave);
        });
        expect(result.current.status).toBe('idle');
        expect(useLayoutStore.getState().layout.name).toBe(leave ? 'Shared Test Layout' : 'Bench');
        // It stores the designs of the share in the library.
        expect(restoreSharedDesigns).toHaveBeenCalledTimes(leave ? 1 : 0);
      }
    });

    it('keeps an edit that lands while the designs of the share are stored', async () => {
      const bench = { ...createDefaultLayout(), name: 'Bench' };
      useSharedPreviewStore.getState().setSharedLayoutPreview(bench, 'Bench');
      useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID, layout: bench });
      mockFetchShare.mockResolvedValue({
        ok: true,
        value: {
          layout: createTestLayout(),
          metadata: {
            authorName: 'Test Author',
            permission: 'view',
            createdAt: '2025-01-01T00:00:00.000Z',
            lastUpdatedAt: '2025-01-01T00:00:00.000Z',
          },
          linkedDesigns: [{ id: 'design-1', name: 'Pens' }],
        },
      });
      vi.mocked(restoreSharedDesigns).mockImplementationOnce((_id, layout) => {
        useLayoutStore.setState({ layout: { ...bench, name: 'Later' } });
        return Promise.resolve({ layout, designIds: {} });
      });
      const entry = createTestEntry();
      useSharedWithMeStore.setState({ entries: [entry], isLoaded: true });
      const { result } = renderHook(() => useSharedWithMe());
      await act(async () => {
        expect(await result.current.openSharedLayout(entry)).toBe(false);
      });
      expect(result.current.status).toBe('idle');
      expect(useLayoutStore.getState().layout.name).toBe('Later');
    });

    it('sets error state when offline', async () => {
      Object.defineProperty(navigator, 'onLine', {
        value: false,
        configurable: true,
      });

      const entry = createTestEntry();
      const { result } = renderHook(() => useSharedWithMe());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.openSharedLayout(entry);
      });

      expect(success).toBe(false);
      expect(result.current.status).toBe('error');
      expect(result.current.error).toContain('offline');
      expect(mockFetchShare).not.toHaveBeenCalled();
    });

    it('handles API error', async () => {
      const entry = createTestEntry();
      useSharedWithMeStore.setState({ entries: [entry] });

      mockFetchShare.mockResolvedValueOnce({
        ok: false,
        error: {
          kind: 'ApiError',
          code: 'API_SERVER_ERROR',
          message: 'Server error',
          timestamp: Date.now(),
        },
      });

      const { result } = renderHook(() => useSharedWithMe());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.openSharedLayout(entry);
      });

      expect(success).toBe(false);
      expect(result.current.status).toBe('error');
      expect(result.current.error).toBeTruthy();
    });

    it('marks entry as deleted when not found', async () => {
      const entry = createTestEntry();
      useSharedWithMeStore.setState({ entries: [entry] });

      mockFetchShare.mockResolvedValueOnce({
        ok: false,
        error: {
          kind: 'ApiError',
          code: 'API_NOT_FOUND',
          message: 'Not found',
          timestamp: Date.now(),
        },
      });

      const { result } = renderHook(() => useSharedWithMe());

      await act(async () => {
        await result.current.openSharedLayout(entry);
      });

      expect(result.current.error).toContain('deleted');

      // Entry should be marked as deleted in store
      const updated = useSharedWithMeStore.getState().entries.find((e) => e.id === entry.id);
      expect(updated?.status).toBe('deleted');
    });

    it('sets loading state during fetch', async () => {
      const entry = createTestEntry();

      // Create a promise we can resolve manually
      let resolvePromise: (value: unknown) => void;
      const fetchPromise = new Promise((resolve) => {
        resolvePromise = resolve;
      });
      mockFetchShare.mockReturnValueOnce(fetchPromise as never);

      const { result } = renderHook(() => useSharedWithMe());

      // Start the open operation
      act(() => {
        result.current.openSharedLayout(entry);
      });

      expect(result.current.status).toBe('loading');

      // Resolve the promise
      await act(async () => {
        resolvePromise!({
          ok: true,
          value: {
            layout: createTestLayout(),
            metadata: { permission: 'view' },
          },
        });
      });

      expect(result.current.status).toBe('idle');
    });
  });

  describe('removeSharedLayout', () => {
    it('removes entry from shared with me list', () => {
      const entry = createTestEntry();
      useSharedWithMeStore.setState({ entries: [entry] });

      const { result } = renderHook(() => useSharedWithMe());

      expect(result.current.sharedWithMe).toHaveLength(1);

      act(() => {
        result.current.removeSharedLayout(entry.id);
      });

      expect(useSharedWithMeStore.getState().entries).toHaveLength(0);
    });

    it('does nothing when entry does not exist', () => {
      const entry = createTestEntry();
      useSharedWithMeStore.setState({ entries: [entry] });

      const { result } = renderHook(() => useSharedWithMe());

      act(() => {
        result.current.removeSharedLayout('non-existent-id');
      });

      // Original entry should still exist
      expect(useSharedWithMeStore.getState().entries).toHaveLength(1);
    });
  });

  describe('reactivity', () => {
    it('updates when sharedWithMe entries change', () => {
      const { result, rerender } = renderHook(() => useSharedWithMe());

      expect(result.current.sharedWithMe).toHaveLength(0);

      // Add an entry to the store (wrap in act to suppress warning)
      act(() => {
        useSharedWithMeStore.setState({
          entries: [createTestEntry()],
        });
      });

      rerender();

      expect(result.current.sharedWithMe).toHaveLength(1);
    });
  });
});
