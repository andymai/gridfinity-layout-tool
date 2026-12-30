import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useOwnedShareSync } from './useOwnedShareSync';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useToastStore } from '@/core/store/toast';
import { createDefaultLayout, SHARED_PREVIEW_ID, STAGING_ID } from '@/core/constants';
import * as shareApi from '@/core/api/share';
import * as storage from '@/core/storage';
import {
  ok,
  err,
  apiBinLimit,
  apiNetworkError,
  apiServerError,
  apiValidationError,
} from '@/core/result';
import type { LayoutLibrary, CloudShareInfo, Layout } from '@/core/types';
import { binId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import { claimRoomSaves, readOwnCopyRevision } from '@/features/cloud-share/utils';
import {
  __resetShareUploadsForTests,
  UPLOAD_RETRY_DELAYS_MS,
} from '@/features/cloud-share/utils/shareUploads';
import { stampFor } from '@/shared/utils/roomLinkStamp';
import { createTestBin, resetAllStores } from '@/test/testUtils';

// Mock the share API module
vi.mock('@/core/api/share', () => ({
  updateShare: vi.fn(),
}));

vi.mock('@/core/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof storage>();
  return { ...actual, loadLayoutAsync: vi.fn(actual.loadLayoutAsync) };
});

const TEST_LAYOUT_ID = layoutId('test-layout-id');
const TEST_SHARE_ID = 'share-123';
const TEST_DELETE_TOKEN = 'delete-token-xyz';

function createTestLibrary(cloudShare?: CloudShareInfo): LayoutLibrary {
  return {
    version: '1.0',
    activeLayoutId: TEST_LAYOUT_ID,
    settings: {},
    entries: [
      {
        id: TEST_LAYOUT_ID,
        name: 'Test Layout',
        createdAt: Date.now(),
        modifiedAt: Date.now(),
        preview: {
          drawerWidth: gridUnits(10),
          drawerDepth: gridUnits(8),
          drawerHeight: heightUnits(12),
          binCount: 0,
          layerCount: 1,
        },
        cloudShare,
      },
    ],
  };
}

function createCloudShareInfo(): CloudShareInfo {
  return {
    id: TEST_SHARE_ID,
    deleteToken: TEST_DELETE_TOKEN,
    permission: 'view',
    sharedAt: Date.now(),
  };
}

describe('useOwnedShareSync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    __resetShareUploadsForTests();
    resetAllStores();

    const defaultLayout = createDefaultLayout();
    useLayoutStore.setState({
      layout: defaultLayout,
      activeLayoutId: TEST_LAYOUT_ID,
      lastEditSource: 'local',
    });

    useLibraryStore.setState({
      library: createTestLibrary(),
      isLoaded: true,
    });

    // Default mock for updateShare
    vi.mocked(shareApi.updateShare).mockResolvedValue(
      ok({ id: TEST_SHARE_ID, url: `https://example.com/l/${TEST_SHARE_ID}`, permission: 'view' })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('an edit during an upload', () => {
    const start = createDefaultLayout();

    function edit(name: string): Layout {
      const layout: Layout = { ...start, name };
      act(() => {
        useLayoutStore.setState({ layout, lastEditSource: 'local' });
      });
      return layout;
    }

    it('does not upload a local edit that the owner undid during the upload', async () => {
      let finishFirst: (value: Awaited<ReturnType<typeof shareApi.updateShare>>) => void = () => {};
      vi.mocked(shareApi.updateShare).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          })
      );
      useLibraryStore.setState({ library: createTestLibrary(createCloudShareInfo()) });
      const first = edit('B');
      const { rerender } = renderHook(() => useOwnedShareSync());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      edit('C');
      rerender();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      edit('B');
      rerender();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
        finishFirst(
          ok({
            id: TEST_SHARE_ID,
            url: `https://example.com/l/${TEST_SHARE_ID}`,
            permission: 'view',
          })
        );
        await vi.advanceTimersByTimeAsync(6000);
      });

      expect(vi.mocked(shareApi.updateShare).mock.calls.map(([, , layout]) => layout)).toEqual([
        first,
      ]);
    });
  });

  it('uploads an edit to a field that only the share stores, such as the Y grid pitch', async () => {
    useLibraryStore.setState({ library: createTestLibrary(createCloudShareInfo()) });
    const start = createDefaultLayout();
    useLayoutStore.setState({ layout: start, lastEditSource: 'local' });
    const { rerender } = renderHook(() => useOwnedShareSync());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    const edited: Layout = { ...start, gridUnitMmY: mm(40) };
    act(() => {
      useLayoutStore.setState({ layout: edited, lastEditSource: 'local' });
    });
    rerender();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });

    expect(vi.mocked(shareApi.updateShare).mock.calls.map(([, , layout]) => layout)).toEqual([
      start,
      edited,
    ]);
  });

  describe('sync conditions', () => {
    it('does not sync when layout has no cloudShare', async () => {
      // Library has no cloudShare
      useLibraryStore.setState({
        library: createTestLibrary(undefined),
      });

      renderHook(() => useOwnedShareSync());

      // Advance past debounce timer
      await act(async () => {
        vi.advanceTimersByTime(6000);
      });

      expect(shareApi.updateShare).not.toHaveBeenCalled();
    });

    it('does not sync when lastEditSource is not local', async () => {
      // Set up cloudShare
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      // Edit source is 'remote' (synced from collaborator)
      useLayoutStore.setState({
        lastEditSource: 'remote',
      });

      renderHook(() => useOwnedShareSync());

      await act(async () => {
        vi.advanceTimersByTime(6000);
      });

      expect(shareApi.updateShare).not.toHaveBeenCalled();
    });

    it('does not sync when lastEditSource is init', async () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      useLayoutStore.setState({
        lastEditSource: 'init',
      });

      renderHook(() => useOwnedShareSync());

      await act(async () => {
        vi.advanceTimersByTime(6000);
      });

      expect(shareApi.updateShare).not.toHaveBeenCalled();
    });

    it('does not sync when viewing shared preview', async () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      useLayoutStore.setState({
        activeLayoutId: SHARED_PREVIEW_ID,
        lastEditSource: 'local',
      });

      renderHook(() => useOwnedShareSync());

      await act(async () => {
        vi.advanceTimersByTime(6000);
      });

      expect(shareApi.updateShare).not.toHaveBeenCalled();
    });

    it('syncs when all conditions are met', async () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      useLayoutStore.setState({
        lastEditSource: 'local',
        activeLayoutId: TEST_LAYOUT_ID,
      });

      renderHook(() => useOwnedShareSync());

      await act(async () => {
        vi.advanceTimersByTime(5000);
      });

      expect(shareApi.updateShare).toHaveBeenCalledWith(
        TEST_SHARE_ID,
        TEST_DELETE_TOKEN,
        expect.any(Object)
      );
    });
  });

  describe('own copy revision', () => {
    beforeEach(() => {
      localStorage.removeItem('gridfinity-owned-share-revisions');
      useLibraryStore.setState({ library: createTestLibrary(createCloudShareInfo()) });
    });

    it('records the link revision the server wrote, with the layout it saved', async () => {
      vi.mocked(shareApi.updateShare).mockResolvedValue(
        ok({
          id: TEST_SHARE_ID,
          url: `https://example.com/l/${TEST_SHARE_ID}`,
          permission: 'view',
          lastUpdatedAt: '2026-11-01T10:00:00.000Z',
        })
      );

      renderHook(() => useOwnedShareSync());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      const uploaded = vi.mocked(shareApi.updateShare).mock.calls[0]?.[2];
      expect(uploaded).toBe(useLayoutStore.getState().layout);
      expect(readOwnCopyRevision(TEST_SHARE_ID)).toEqual(
        stampFor(useLayoutStore.getState().layout, '2026-11-01T10:00:00.000Z')
      );
    });

    it("saves and records nothing while the share's loaded room saves the link", async () => {
      const release = claimRoomSaves(TEST_SHARE_ID);
      try {
        renderHook(() => useOwnedShareSync());
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
      } finally {
        release();
      }

      expect(shareApi.updateShare).not.toHaveBeenCalled();
      expect(readOwnCopyRevision(TEST_SHARE_ID)).toBeUndefined();
    });

    it('records nothing when the save fails', async () => {
      vi.mocked(shareApi.updateShare).mockResolvedValue(err(apiServerError()));

      renderHook(() => useOwnedShareSync());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      expect(readOwnCopyRevision(TEST_SHARE_ID)).toBeUndefined();
    });
  });

  describe('debouncing', () => {
    it('debounces sync by 5 seconds', async () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      renderHook(() => useOwnedShareSync());

      // Before debounce period
      await act(async () => {
        vi.advanceTimersByTime(4000);
      });
      expect(shareApi.updateShare).not.toHaveBeenCalled();

      // After debounce period
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(shareApi.updateShare).toHaveBeenCalledTimes(1);
    });

    it('resets debounce timer on new edits', async () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      const { rerender } = renderHook(() => useOwnedShareSync());

      // Wait 3 seconds
      await act(async () => {
        vi.advanceTimersByTime(3000);
      });
      expect(shareApi.updateShare).not.toHaveBeenCalled();

      // Simulate a new edit by updating the layout
      await act(async () => {
        const newLayout = { ...useLayoutStore.getState().layout, name: 'Updated Name' };
        useLayoutStore.setState({ layout: newLayout });
      });
      rerender();

      // Wait another 3 seconds (should not trigger yet, timer was reset)
      await act(async () => {
        vi.advanceTimersByTime(3000);
      });
      expect(shareApi.updateShare).not.toHaveBeenCalled();

      // Complete the debounce
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(shareApi.updateShare).toHaveBeenCalledTimes(1);
    });
  });

  describe('fingerprint comparison', () => {
    it('skips sync if layout fingerprint has not changed', async () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      const { rerender } = renderHook(() => useOwnedShareSync());

      // First sync
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });
      expect(shareApi.updateShare).toHaveBeenCalledTimes(1);

      // Trigger another sync cycle with same layout
      useLayoutStore.setState({ lastEditSource: 'local' });
      rerender();

      await act(async () => {
        vi.advanceTimersByTime(5000);
      });

      // Should still be 1 call - skipped because fingerprint matches
      expect(shareApi.updateShare).toHaveBeenCalledTimes(1);
    });

    it('saves the same layout again once a room claimed the share in between', async () => {
      vi.mocked(shareApi.updateShare).mockResolvedValue(
        ok({ id: TEST_SHARE_ID, url: `https://example.com/l/${TEST_SHARE_ID}`, permission: 'edit' })
      );
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });
      const { rerender } = renderHook(() => useOwnedShareSync());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(shareApi.updateShare).toHaveBeenCalledTimes(1);

      claimRoomSaves(TEST_SHARE_ID)();
      act(() => {
        useLayoutStore.setState({
          layout: { ...useLayoutStore.getState().layout },
          lastEditSource: 'local',
        });
      });
      rerender();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      expect(shareApi.updateShare).toHaveBeenCalledTimes(2);
    });

    it('saves a layout to a second share even when it saved the same layout to the first', async () => {
      // Share ids that no room claims in this file, so only the share tells the saves apart.
      const library = createTestLibrary({ ...createCloudShareInfo(), id: 'unclaimed-first' });
      const [entry] = library.entries;
      if (!entry) throw new Error('test library has no entry');
      const secondLayoutId = layoutId('second-layout-id');
      useLibraryStore.setState({
        library: {
          ...library,
          entries: [
            entry,
            {
              ...entry,
              id: secondLayoutId,
              cloudShare: { ...createCloudShareInfo(), id: 'unclaimed-second' },
            },
          ],
        },
      });
      const { rerender } = renderHook(() => useOwnedShareSync());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(shareApi.updateShare).toHaveBeenLastCalledWith(
        'unclaimed-first',
        TEST_DELETE_TOKEN,
        expect.any(Object)
      );

      act(() => {
        useLayoutStore.setState({
          activeLayoutId: secondLayoutId,
          layout: { ...useLayoutStore.getState().layout },
          lastEditSource: 'local',
        });
      });
      rerender();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      expect(shareApi.updateShare).toHaveBeenLastCalledWith(
        'unclaimed-second',
        TEST_DELETE_TOKEN,
        expect.any(Object)
      );
    });

    it('syncs again when layout actually changes', async () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      const { rerender } = renderHook(() => useOwnedShareSync());

      // First sync
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });
      expect(shareApi.updateShare).toHaveBeenCalledTimes(1);

      // Change the layout
      await act(async () => {
        const updatedLayout: Layout = {
          ...useLayoutStore.getState().layout,
          name: 'A completely different name',
        };
        useLayoutStore.setState({
          layout: updatedLayout,
          lastEditSource: 'local',
        });
      });
      rerender();

      await act(async () => {
        vi.advanceTimersByTime(5000);
      });

      // Should have synced again with new layout
      expect(shareApi.updateShare).toHaveBeenCalledTimes(2);
    });
  });

  describe('error handling', () => {
    it('silently handles API errors', async () => {
      vi.mocked(shareApi.updateShare).mockResolvedValue(err(apiServerError()));

      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      renderHook(() => useOwnedShareSync());

      // Should not throw
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });

      expect(shareApi.updateShare).toHaveBeenCalled();
    });

    describe('after a server error', () => {
      function failFirstUpload(): void {
        vi.mocked(shareApi.updateShare).mockResolvedValueOnce(err(apiServerError(503)));
        useLibraryStore.setState({ library: createTestLibrary(createCloudShareInfo()) });
        renderHook(() => useOwnedShareSync());
      }

      it('uploads the same layout again with no new edit', async () => {
        failFirstUpload();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(UPLOAD_RETRY_DELAYS_MS[0]);
        });

        expect(shareApi.updateShare).toHaveBeenCalledTimes(2);
        const [first, second] = vi.mocked(shareApi.updateShare).mock.calls;
        expect(second?.[2]).toBe(first?.[2]);
      });

      it('uploads it again after the owner switches to another layout', async () => {
        const saved = useLayoutStore.getState().layout;
        vi.mocked(storage.loadLayoutAsync).mockResolvedValueOnce(saved);
        failFirstUpload();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
        act(() => {
          useLayoutStore.setState({
            layout: { ...createDefaultLayout(), name: 'Another layout' },
            activeLayoutId: layoutId('another-layout'),
            lastEditSource: 'init',
          });
        });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(UPLOAD_RETRY_DELAYS_MS[0]);
        });

        expect(storage.loadLayoutAsync).toHaveBeenCalledWith(TEST_LAYOUT_ID);
        expect(shareApi.updateShare).toHaveBeenCalledTimes(2);
        expect(vi.mocked(shareApi.updateShare).mock.calls[1]?.[2]).toBe(saved);
      });

      it('does not upload it again once the stored layout changed', async () => {
        vi.mocked(storage.loadLayoutAsync).mockResolvedValueOnce({
          ...createDefaultLayout(),
          name: 'Changed on another device',
        });
        failFirstUpload();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
        act(() => {
          useLayoutStore.setState({
            layout: createDefaultLayout(),
            activeLayoutId: layoutId('another-layout'),
            lastEditSource: 'init',
          });
        });
        await act(async () => {
          await vi.runAllTimersAsync();
        });

        expect(shareApi.updateShare).toHaveBeenCalledTimes(1);
      });

      function switchAway(): void {
        act(() => {
          useLayoutStore.setState({
            layout: { ...createDefaultLayout(), name: 'Another layout' },
            activeLayoutId: layoutId('another-layout'),
            lastEditSource: 'init',
          });
        });
      }

      it('does not upload it again when the owner came back to a replaced layout during the read', async () => {
        const saved = useLayoutStore.getState().layout;
        let answer: (layout: Layout) => void = () => undefined;
        vi.mocked(storage.loadLayoutAsync).mockImplementationOnce(
          () =>
            new Promise<Layout>((resolve) => {
              answer = resolve;
            })
        );
        failFirstUpload();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
        switchAway();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(UPLOAD_RETRY_DELAYS_MS[0]);
        });
        act(() => {
          useLayoutStore.setState({
            layout: { ...saved, name: 'From another device' },
            activeLayoutId: TEST_LAYOUT_ID,
            lastEditSource: 'remote',
          });
        });
        await act(async () => {
          answer(saved);
          await vi.runAllTimersAsync();
        });

        expect(shareApi.updateShare).toHaveBeenCalledTimes(1);
      });

      it('does not upload it again once account sync removed the library entry', async () => {
        vi.mocked(storage.loadLayoutAsync).mockResolvedValueOnce(useLayoutStore.getState().layout);
        failFirstUpload();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
        switchAway();
        act(() => {
          useLibraryStore.setState({ library: { ...createTestLibrary(), entries: [] } });
        });
        await act(async () => {
          await vi.runAllTimersAsync();
        });

        expect(shareApi.updateShare).toHaveBeenCalledTimes(1);
      });

      it('does not upload it again once account sync replaced it', async () => {
        failFirstUpload();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
        act(() => {
          useLayoutStore.setState({
            layout: { ...createDefaultLayout(), name: 'From another device' },
            lastEditSource: 'remote',
          });
        });
        await act(async () => {
          await vi.runAllTimersAsync();
        });

        expect(shareApi.updateShare).toHaveBeenCalledTimes(1);
      });
    });

    describe('after a refusal', () => {
      const messages = (): string[] => useToastStore.getState().toasts.map((t) => t.message);

      async function editAndSync(layout: Layout): Promise<void> {
        act(() => {
          useToastStore.setState({ toasts: [] });
          useLayoutStore.setState({ layout, lastEditSource: 'local' });
        });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
      }

      beforeEach(() => {
        useLibraryStore.setState({ library: createTestLibrary(createCloudShareInfo()) });
      });

      it('names the cause once, until the layout changes', async () => {
        vi.mocked(shareApi.updateShare).mockResolvedValue(err(apiBinLimit()));
        const layout: Layout = { ...createDefaultLayout(), name: 'Garage' };
        renderHook(() => useOwnedShareSync());

        await editAndSync(layout);
        const message =
          'The share link for "Garage" did not update. Too many bins (max 2500). Remove some bins before sharing.';
        expect(messages()).toEqual([message]);

        await editAndSync({ ...layout });
        expect(shareApi.updateShare).toHaveBeenCalledTimes(2);
        expect(messages()).toEqual([]);

        await editAndSync({
          ...layout,
          bins: [createTestBin({ layerId: STAGING_ID })],
        });
        expect(messages()).toEqual([message]);
      });

      describe('when the owner edits and opens another layout before the answer', () => {
        const large = createTestBin({ layerId: STAGING_ID, width: gridUnits(60) });
        const refused: Layout = { ...createDefaultLayout(), name: 'Garage', bins: [large] };

        async function editAndLeave(edited: Layout): Promise<void> {
          let refuse: () => void = () => undefined;
          vi.mocked(shareApi.updateShare).mockImplementationOnce(
            () =>
              new Promise((resolve) => {
                refuse = () => resolve(err(apiValidationError()));
              })
          );
          vi.mocked(storage.loadLayoutAsync).mockResolvedValue(edited);
          renderHook(() => useOwnedShareSync());
          await editAndSync(refused);
          act(() => {
            useLayoutStore.setState({ layout: edited, lastEditSource: 'local' });
          });
          act(() => {
            useLayoutStore.setState({
              layout: createDefaultLayout(),
              activeLayoutId: layoutId('another-layout'),
              lastEditSource: 'init',
            });
          });
          await act(async () => {
            refuse();
            await vi.advanceTimersByTimeAsync(5000);
          });
        }

        afterEach(() => {
          vi.mocked(storage.loadLayoutAsync).mockReset();
        });

        const sent = (): Layout[] =>
          vi.mocked(shareApi.updateShare).mock.calls.map(([, , layout]) => layout);

        it('sends the edited layout, and says nothing when the link takes it', async () => {
          const edited: Layout = { ...refused, bins: [] };
          await editAndLeave(edited);
          expect(sent()).toEqual([refused, edited]);
          expect(messages()).toEqual([]);
        });

        it('names the cause once when the link refuses the edited layout too', async () => {
          vi.mocked(shareApi.updateShare).mockResolvedValue(err(apiValidationError()));
          const small = createTestBin({ id: binId('small'), layerId: STAGING_ID });
          const edited: Layout = { ...refused, bins: [large, small] };
          await editAndLeave(edited);
          expect(sent()).toEqual([refused, edited]);
          expect(messages()).toEqual([
            'The share link for "Garage" did not update. A bin has a side over 50 units. Make it smaller or delete it.',
          ]);
        });

        it('retries the edited layout when its stored baseplate settings have the old format', async () => {
          vi.mocked(shareApi.updateShare).mockResolvedValue(err(apiNetworkError('Failed')));
          await editAndLeave({
            ...refused,
            bins: [],
            baseplateParams: {
              magnetHoles: true,
              magnetDiameter: 6,
              magnetDepth: 2,
            } as NonNullable<Layout['baseplateParams']>,
          });
          expect(sent()).toHaveLength(3);
          expect(sent()[2]).toBe(sent()[1]);
          expect(messages()).toEqual([]);
        });

        it('sends nothing more after the owner deleted the share', async () => {
          vi.mocked(shareApi.updateShare).mockImplementationOnce(() => {
            useLibraryStore.setState({ library: createTestLibrary() });
            return Promise.resolve(err(apiValidationError()));
          });
          vi.mocked(storage.loadLayoutAsync).mockResolvedValue({ ...refused, bins: [] });
          renderHook(() => useOwnedShareSync());
          await editAndSync(refused);
          expect(sent()).toEqual([refused]);
          expect(messages()).toEqual([]);
        });
      });

      it('names the cause again after the owner removed the bin and put it back', async () => {
        vi.mocked(shareApi.updateShare).mockResolvedValue(err(apiValidationError()));
        const layout = createDefaultLayout();
        const refused: Layout = {
          ...layout,
          bins: [createTestBin({ layerId: STAGING_ID, width: gridUnits(60) })],
        };
        renderHook(() => useOwnedShareSync());
        await editAndSync(refused);
        const told = messages();
        expect(told).toHaveLength(1);

        act(() => {
          useLayoutStore.setState({ layout, lastEditSource: 'local' });
        });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1000);
        });
        await editAndSync({ ...refused });
        expect(shareApi.updateShare).toHaveBeenCalledTimes(2);
        expect(messages()).toEqual(told);
      });

      it('names a stash bin that is too large for a link', async () => {
        vi.mocked(shareApi.updateShare).mockResolvedValue(err(apiValidationError()));
        renderHook(() => useOwnedShareSync());

        await editAndSync({
          ...createDefaultLayout(),
          name: 'Garage',
          bins: [createTestBin({ layerId: STAGING_ID, width: gridUnits(60) })],
        });
        expect(messages()).toEqual([
          'The share link for "Garage" did not update. A bin has a side over 50 units. Make it smaller or delete it.',
        ]);
      });

      it('says nothing about a stash bin that the owner deleted before the answer', async () => {
        let refuse: () => void = () => undefined;
        vi.mocked(shareApi.updateShare).mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              refuse = () => resolve(err(apiValidationError()));
            })
        );
        renderHook(() => useOwnedShareSync());
        const layout = createDefaultLayout();
        const large = createTestBin({ layerId: STAGING_ID, width: gridUnits(60) });
        await editAndSync({ ...layout, bins: [large] });

        act(() => {
          useLayoutStore.setState({ layout, lastEditSource: 'local' });
        });
        await act(async () => {
          refuse();
          await vi.advanceTimersByTimeAsync(5000);
        });
        expect(shareApi.updateShare).toHaveBeenCalledTimes(2);
        expect(messages()).toEqual([]);
      });

      it('names the cause again after the owner makes the link again', async () => {
        vi.mocked(shareApi.updateShare).mockResolvedValue(err(apiBinLimit()));
        const layout: Layout = { ...createDefaultLayout(), name: 'Garage' };
        renderHook(() => useOwnedShareSync());
        await editAndSync(layout);
        const told = messages();
        expect(told).toHaveLength(1);

        act(() => {
          useLibraryStore.setState({
            library: createTestLibrary({ ...createCloudShareInfo(), deleteToken: 'new-token' }),
          });
        });
        await editAndSync({ ...layout });
        expect(messages()).toEqual(told);
      });

      it('says nothing about a network error when a later try succeeds', async () => {
        vi.mocked(shareApi.updateShare).mockResolvedValueOnce(err(apiNetworkError()));
        renderHook(() => useOwnedShareSync());

        await editAndSync(createDefaultLayout());
        await act(async () => {
          await vi.advanceTimersByTimeAsync(UPLOAD_RETRY_DELAYS_MS[0]);
        });
        expect(shareApi.updateShare).toHaveBeenCalledTimes(2);
        expect(messages()).toEqual([]);
      });
    });

    it('silently handles network errors', async () => {
      vi.mocked(shareApi.updateShare).mockRejectedValue(new Error('Network error'));

      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      renderHook(() => useOwnedShareSync());

      // Should not throw
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });

      expect(shareApi.updateShare).toHaveBeenCalled();
    });
  });

  describe('cleanup', () => {
    it('clears timer on unmount', async () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      const { unmount } = renderHook(() => useOwnedShareSync());

      // Start debounce timer but don't complete it
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(shareApi.updateShare).not.toHaveBeenCalled();

      // Unmount - should clear timer and trigger sync
      unmount();

      // Advance time - should not trigger additional syncs
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });

      // Only one sync from the unmount flush
      expect(shareApi.updateShare).toHaveBeenCalledTimes(1);
    });

    it('syncs pending changes on unmount', async () => {
      useLibraryStore.setState({
        library: createTestLibrary(createCloudShareInfo()),
      });

      const { unmount } = renderHook(() => useOwnedShareSync());

      // Start debounce
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });

      // Unmount triggers immediate sync
      unmount();

      expect(shareApi.updateShare).toHaveBeenCalledWith(
        TEST_SHARE_ID,
        TEST_DELETE_TOKEN,
        expect.any(Object)
      );
    });
  });

  describe('cloudShare validation', () => {
    it('does not sync when cloudShare has no id', async () => {
      useLibraryStore.setState({
        library: createTestLibrary({
          id: '',
          deleteToken: TEST_DELETE_TOKEN,
          permission: 'view',
          sharedAt: Date.now(),
        }),
      });

      renderHook(() => useOwnedShareSync());

      await act(async () => {
        vi.advanceTimersByTime(6000);
      });

      expect(shareApi.updateShare).not.toHaveBeenCalled();
    });

    it('does not sync when cloudShare has no deleteToken', async () => {
      useLibraryStore.setState({
        library: createTestLibrary({
          id: TEST_SHARE_ID,
          deleteToken: '',
          permission: 'view',
          sharedAt: Date.now(),
        }),
      });

      renderHook(() => useOwnedShareSync());

      await act(async () => {
        vi.advanceTimersByTime(6000);
      });

      expect(shareApi.updateShare).not.toHaveBeenCalled();
    });
  });
});
