import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useCloudShare } from '@/features/cloud-share/hooks/useCloudShare';
import { commandBus, createCqrsMutations } from '@/core/cqrs';
import { useLibraryStore } from '@/core/store/library';
import { queueLibraryWrite } from '@/core/store/libraryWrites';
import { useLayoutStore } from '@/core/store/layout';
import { useInteractionStore } from '@/core/store/interaction';
import { createDefaultLayout, SHARED_PREVIEW_ID } from '@/core/constants';
import * as shareApi from '@/core/api/share';
import * as storage from '@/core/storage';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import { trackEvent } from '@/shared/analytics/posthog';
import type * as PosthogModule from '@/shared/analytics/posthog';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import type { LayoutLibrary, CloudShareInfo } from '@/core/types';
import { gridUnits, heightUnits, layoutId } from '@/core/types';
import {
  ok,
  err,
  apiContentBlocked,
  apiRateLimited,
  apiNotFound,
  apiUnauthorized,
  storageMeshMissing,
} from '@/core/result';

// Mock the share API module
vi.mock('@/core/api/share', () => ({
  createShare: vi.fn(),
  updatePermission: vi.fn(),
  deleteShare: vi.fn(),
  fetchShare: vi.fn(),
}));

vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof PosthogModule>()),
  trackEvent: vi.fn(),
}));

// Mock clipboard
vi.mock('@/core/storage', async () => {
  const actual = await vi.importActual('@/core/storage');
  return {
    ...actual,
    copyToClipboard: vi.fn().mockResolvedValue(true),
  };
});

// Mock useMutations — useCloudShare reads setCloudShare/clearCloudShare from it
const setCloudShareSpy = vi.fn();
const clearCloudShareSpy = vi.fn();
vi.mock('@/shared/contexts/MutationsContext', () => ({
  useMutations: () => ({
    setCloudShare: setCloudShareSpy,
    clearCloudShare: clearCloudShareSpy,
  }),
}));

const TEST_LAYOUT_ID = layoutId('test-layout-id');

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

describe('useCloudShare', () => {
  const mockAnnounce = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    // An answer that one test queues and does not use would go to the next.
    vi.mocked(shareApi.createShare).mockReset();

    Object.defineProperty(navigator, 'onLine', {
      value: true,
      writable: true,
      configurable: true,
    });

    // Reset stores
    const defaultLayout = createDefaultLayout();
    useLayoutStore.setState({
      layout: defaultLayout,
      activeLayoutId: TEST_LAYOUT_ID,
    });

    useLibraryStore.setState({
      library: createTestLibrary(),
      isLoaded: true,
    });

    useInteractionStore.setState({
      announceToScreenReader: mockAnnounce,
    });

    const { setCloudShare, clearCloudShare } = useLibraryStore.getState();
    setCloudShareSpy.mockImplementation(setCloudShare);
    clearCloudShareSpy.mockImplementation(clearCloudShare);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('initial state', () => {
    it('starts with idle status', () => {
      const { result } = renderHook(() => useCloudShare());

      expect(result.current.status).toBe('idle');
      expect(result.current.result).toBeNull();
      expect(result.current.error).toBeNull();
    });

    it('returns existing share info from library', () => {
      const existingShare: CloudShareInfo = {
        id: 'share123',
        deleteToken: 'token456',
        sharedAt: Date.now(),
        permission: 'view',
      };

      useLibraryStore.setState({
        library: createTestLibrary(existingShare),
      });

      const { result } = renderHook(() => useCloudShare());

      expect(result.current.existingShare).toEqual(existingShare);
      expect(result.current.hasActiveShare).toBe(true);
    });

    it('hasActiveShare is true when existingShare exists', () => {
      const existingShare: CloudShareInfo = {
        id: 'share123',
        deleteToken: 'token456',
        sharedAt: Date.now() - 86400000,
        permission: 'edit',
      };

      useLibraryStore.setState({
        library: createTestLibrary(existingShare),
      });

      const { result } = renderHook(() => useCloudShare());

      expect(result.current.hasActiveShare).toBe(true);
    });
  });

  describe('share', () => {
    it('creates share successfully', async () => {
      const mockData = {
        id: 'new-share-id',
        url: 'https://example.com/s/new-share-id',
        deleteToken: 'new-delete-token',
        permission: 'view' as const,
      };

      vi.mocked(shareApi.createShare).mockResolvedValue(ok(mockData));

      const { result } = renderHook(() => useCloudShare());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.share('view');
      });

      expect(success).toBe(true);
      expect(result.current.status).toBe('success');
      expect(result.current.result).not.toBeNull();
      expect(result.current.result?.id).toBe('new-share-id');
      expect(result.current.result?.url).toBe('https://example.com/s/new-share-id');
      expect(mockAnnounce).toHaveBeenCalledWith(expect.stringContaining('successfully'));
      expect(storage.copyToClipboard).toHaveBeenCalledWith('https://example.com/s/new-share-id');
    });

    it('announces the share without a copied link when the clipboard refuses it', async () => {
      vi.mocked(storage.copyToClipboard).mockResolvedValueOnce(false);
      vi.mocked(shareApi.createShare).mockResolvedValue(
        ok({ id: 's1', url: 'https://example.com/l/s1', deleteToken: 'tok', permission: 'view' })
      );
      const { result } = renderHook(() => useCloudShare());

      const linkCopied = await act(() => result.current.share('view'));

      expect(result.current.status).toBe('success');
      expect(linkCopied).toBe(false);
      expect(mockAnnounce.mock.calls).toEqual([['Shared successfully!']]);
    });

    it('handles share failure', async () => {
      vi.mocked(shareApi.createShare).mockResolvedValue(err(apiRateLimited(60)));

      const { result } = renderHook(() => useCloudShare());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.share('view');
      });

      expect(success).toBe(false);
      expect(result.current.status).toBe('error');
      expect(result.current.error).not.toBeNull();
      expect(result.current.error?.code).toBe('API_RATE_LIMITED');
      expect(mockAnnounce).toHaveBeenCalledWith(expect.stringContaining('failed'));
      expect(trackEvent).toHaveBeenCalledExactlyOnceWith('ui.shareFailed', {
        error: expect.stringMatching(/^API_RATE_LIMITED: ./),
      });
    });

    it('refuses a share whose linked design names a missing mesh file, saying why', async () => {
      vi.mocked(shareApi.createShare).mockResolvedValue(err(storageMeshMissing('a'.repeat(64))));

      const { result } = renderHook(() => useCloudShare());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.share('view');
      });

      expect(success).toBe(false);
      expect(result.current.error).toMatchObject({
        code: 'STORAGE_MESH_MISSING',
        message:
          "An imported STL used here is missing from this device, so it can't be shared or exported.",
      });
    });

    describe('when the server blocks the content', () => {
      async function shareBlocked(blockedFields?: string[]) {
        vi.mocked(shareApi.createShare).mockResolvedValue(err(apiContentBlocked(blockedFields)));
        const { result } = renderHook(() => useCloudShare());
        await act(async () => {
          await result.current.share('view');
        });
        return result.current;
      }

      it.each([
        [
          'layoutName',
          "The layout name has a link or other text that can't be shared. Change it and try again.",
        ],
        [
          'category',
          "A category name has a link or other text that can't be shared. Change it and try again.",
        ],
        [
          'binLabel',
          "A bin label has a link or other text that can't be shared. Change it and try again.",
        ],
        [
          'binNotes',
          "A bin's notes have a link or other text that can't be shared. Change them and try again.",
        ],
        [
          'binItem',
          "An item in a bin's contents has a link or other text that can't be shared. Change it and try again.",
        ],
        [
          'binProperty',
          "A bin's custom property has a link or other text that can't be shared. Change it and try again.",
        ],
        [
          'linkedDesign',
          "A bin design in this layout has a link or other text that can't be shared. Change its name or text and try again.",
        ],
        ['authorName', "Your author name has a link or other text that can't be shared."],
      ])('names the %s it found', async (field, message) => {
        const state = await shareBlocked([field]);

        expect(state.status).toBe('error');
        expect(state.error).toMatchObject({ code: 'API_CONTENT_BLOCKED', message });
        expect(mockAnnounce).toHaveBeenCalledWith(`Share failed: ${message}`);
      });

      it.each([
        ['no field', undefined],
        ['a field this client does not know', ['somethingNew']],
        ['an inherited object key', ['constructor']],
      ])('falls back to a general message for %s', async (_case, blockedFields) => {
        const state = await shareBlocked(blockedFields);

        expect(state.error).toMatchObject({
          code: 'API_CONTENT_BLOCKED',
          message:
            "This layout has a link or other text that can't be shared. Check its name, categories and bins.",
        });
      });
    });

    it('handles offline state', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false });

      const { result } = renderHook(() => useCloudShare());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.share('view');
      });

      expect(success).toBe(false);
      expect(result.current.status).toBe('error');
      expect(result.current.error?.code).toBe('NETWORK_ERROR');
      expect(result.current.error?.message).toContain('offline');
      expect(mockAnnounce).toHaveBeenCalledWith(
        "Share failed: You're offline. Connect to the internet to share."
      );
      expect(shareApi.createShare).not.toHaveBeenCalled();
    });

    it('updates status to sharing during request', async () => {
      let resolvePromise: (value: unknown) => void;
      const pendingPromise = new Promise((resolve) => {
        resolvePromise = resolve;
      });

      vi.mocked(shareApi.createShare).mockReturnValue(
        pendingPromise as ReturnType<typeof shareApi.createShare>
      );

      const { result } = renderHook(() => useCloudShare());

      act(() => {
        result.current.share('view');
      });

      expect(result.current.status).toBe('sharing');

      // Resolve to prevent hanging
      resolvePromise!(
        ok({
          id: 'id',
          url: 'url',
          deleteToken: 'token',
          permission: 'view',
        })
      );

      await waitFor(() => {
        expect(result.current.status).toBe('success');
      });
    });
  });

  describe('remove', () => {
    it('deletes share successfully', async () => {
      const existingShare: CloudShareInfo = {
        id: 'to-delete',
        deleteToken: 'delete-token',
        sharedAt: Date.now(),
        permission: 'view',
      };

      useLibraryStore.setState({
        library: createTestLibrary(existingShare),
      });

      vi.mocked(shareApi.deleteShare).mockResolvedValue(
        ok({ success: true as const, message: 'Deleted' })
      );

      const { result } = renderHook(() => useCloudShare());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.remove();
      });

      expect(success).toBe(true);
      expect(result.current.status).toBe('idle');
      expect(clearCloudShareSpy).toHaveBeenCalledWith(TEST_LAYOUT_ID);
      expect(mockAnnounce).toHaveBeenCalledWith(expect.stringContaining('deleted'));
    });

    it('returns false when no existing share', async () => {
      const { result } = renderHook(() => useCloudShare());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.remove();
      });

      expect(success).toBe(false);
    });

    it('clears local state even when NOT_FOUND (already deleted)', async () => {
      const existingShare: CloudShareInfo = {
        id: 'already-deleted',
        deleteToken: 'token',
        sharedAt: Date.now(),
        permission: 'view',
      };

      useLibraryStore.setState({
        library: createTestLibrary(existingShare),
      });

      vi.mocked(shareApi.deleteShare).mockResolvedValue(err(apiNotFound('already-deleted')));

      const { result } = renderHook(() => useCloudShare());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.remove();
      });

      // Should still succeed (already deleted is fine)
      expect(success).toBe(true);
      expect(clearCloudShareSpy).toHaveBeenCalled();
    });

    it('refuses offline and announces why', async () => {
      useLibraryStore.setState({
        library: createTestLibrary({
          id: 'to-delete',
          deleteToken: 'delete-token',
          sharedAt: Date.now(),
          permission: 'view',
        }),
      });
      Object.defineProperty(navigator, 'onLine', { value: false });

      const { result } = renderHook(() => useCloudShare());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.remove();
      });

      expect(success).toBe(false);
      expect(result.current.status).toBe('error');
      expect(result.current.error).toMatchObject({
        code: 'NETWORK_ERROR',
        message: "You're offline. Connect to the internet to delete.",
      });
      expect(mockAnnounce).toHaveBeenCalledWith(
        "Share failed: You're offline. Connect to the internet to delete."
      );
      expect(shareApi.deleteShare).not.toHaveBeenCalled();
    });
  });

  describe('updatePermission', () => {
    const existingShare: CloudShareInfo = {
      id: 'to-update',
      deleteToken: 'update-token',
      sharedAt: Date.now(),
      permission: 'view',
    };

    async function update(): Promise<{
      success: boolean | undefined;
      state: ReturnType<typeof useCloudShare>;
    }> {
      const { result } = renderHook(() => useCloudShare());
      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.updatePermission('edit');
      });
      return { success, state: result.current };
    }

    it('announces the new permission on success', async () => {
      useLibraryStore.setState({ library: createTestLibrary(existingShare) });
      vi.mocked(shareApi.updatePermission).mockResolvedValue(
        ok({ id: 'to-update', url: 'https://example.com/l/to-update', permission: 'edit' })
      );

      const { success, state } = await update();

      expect(success).toBe(true);
      expect(state.status).toBe('success');
      expect(mockAnnounce).toHaveBeenCalledWith(
        'Share updated. Anyone with the link can now edit.'
      );
    });

    it('refuses without an existing share and announces why', async () => {
      const { success, state } = await update();

      expect(success).toBe(false);
      expect(state.status).toBe('error');
      expect(state.error).toMatchObject({
        code: 'NOT_FOUND',
        message: 'No existing share to update.',
      });
      expect(mockAnnounce).toHaveBeenCalledWith('Share failed: No existing share to update.');
      expect(shareApi.updatePermission).not.toHaveBeenCalled();
    });

    it('refuses offline and announces why', async () => {
      useLibraryStore.setState({ library: createTestLibrary(existingShare) });
      Object.defineProperty(navigator, 'onLine', { value: false });

      const { success, state } = await update();

      expect(success).toBe(false);
      expect(state.status).toBe('error');
      expect(state.error).toMatchObject({
        code: 'NETWORK_ERROR',
        message: "You're offline. Connect to the internet to update.",
      });
      expect(mockAnnounce).toHaveBeenCalledWith(
        "Share failed: You're offline. Connect to the internet to update."
      );
      expect(shareApi.updatePermission).not.toHaveBeenCalled();
    });

    it.each([
      [
        'deleted on the server',
        apiNotFound('to-update'),
        'Share was deleted. Create a new share instead.',
      ],
      [
        'this device may no longer update',
        apiUnauthorized(),
        'Unable to update share. Create a new share instead.',
      ],
    ])('forgets a share %s and announces why', async (_case, error, message) => {
      useLibraryStore.setState({ library: createTestLibrary(existingShare) });
      vi.mocked(shareApi.updatePermission).mockResolvedValue(err(error));

      const { success, state } = await update();

      expect(success).toBe(false);
      expect(state.status).toBe('error');
      expect(state.error).toMatchObject({ code: error.code, message });
      expect(clearCloudShareSpy).toHaveBeenCalledWith(TEST_LAYOUT_ID);
      expect(mockAnnounce).toHaveBeenCalledWith(`Share failed: ${message}`);
    });

    it('announces any other server error', async () => {
      useLibraryStore.setState({ library: createTestLibrary(existingShare) });
      vi.mocked(shareApi.updatePermission).mockResolvedValue(err(apiRateLimited(60)));

      const { success, state } = await update();

      expect(success).toBe(false);
      expect(state.status).toBe('error');
      expect(state.error?.code).toBe('API_RATE_LIMITED');
      expect(clearCloudShareSpy).not.toHaveBeenCalled();
      expect(mockAnnounce).toHaveBeenCalledWith(expect.stringMatching(/^Share failed: /));
    });
  });

  describe('copyUrl', () => {
    it('copies URL from result', async () => {
      const mockData = {
        id: 'share-id',
        url: 'https://example.com/l/share-id',
        deleteToken: 'token',
        permission: 'view' as const,
      };

      vi.mocked(shareApi.createShare).mockResolvedValue(ok(mockData));

      // Mock window.location.origin for copyUrl
      Object.defineProperty(window, 'location', {
        value: { origin: 'https://example.com' },
        writable: true,
      });

      const { result } = renderHook(() => useCloudShare());

      await act(async () => {
        await result.current.share('view');
      });

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.copyUrl();
      });

      expect(success).toBe(true);
      // copyUrl generates URLs with /l/{shareId}/{slug} format
      // Uses layout.name from store (default 'Untitled Layout' -> 'untitled-layout')
      expect(storage.copyToClipboard).toHaveBeenLastCalledWith(
        'https://example.com/l/share-id/untitled-layout'
      );
    });

    it('copies URL from existing share when no result', async () => {
      const existingShare: CloudShareInfo = {
        id: 'existing-share',
        deleteToken: 'token',
        sharedAt: Date.now(),
        permission: 'view',
      };

      useLibraryStore.setState({
        library: createTestLibrary(existingShare),
      });

      // Mock window.location.origin
      Object.defineProperty(window, 'location', {
        value: { origin: 'https://example.com' },
        writable: true,
      });

      const { result } = renderHook(() => useCloudShare());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.copyUrl();
      });

      expect(success).toBe(true);
      // copyUrl now generates URLs with /l/{shareId}/{slug} format
      // Uses layout.name from store (default 'Untitled Layout' -> 'untitled-layout')
      expect(storage.copyToClipboard).toHaveBeenCalledWith(
        'https://example.com/l/existing-share/untitled-layout'
      );
    });

    it('returns false when no URL available', async () => {
      const { result } = renderHook(() => useCloudShare());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.copyUrl();
      });

      expect(success).toBe(false);
    });
  });

  describe('reset', () => {
    it('resets state to idle', async () => {
      const { apiNetworkError } = await import('@/core/result');
      vi.mocked(shareApi.createShare).mockResolvedValue(err(apiNetworkError()));

      const { result } = renderHook(() => useCloudShare());

      await act(async () => {
        await result.current.share('view');
      });

      expect(result.current.status).toBe('error');

      act(() => {
        result.current.reset();
      });

      expect(result.current.status).toBe('idle');
      expect(result.current.result).toBeNull();
      expect(result.current.error).toBeNull();
    });
  });

  describe('closing the panel while the server answers', () => {
    const saved = { id: 's1', deleteToken: 'tok', permission: 'view' as const, sharedAt: 1 };

    async function closeDuring(
      start: (hook: ReturnType<typeof useCloudShare>) => Promise<boolean>,
      answer: () => void
    ): Promise<void> {
      const { result, unmount } = renderHook(() => useCloudShare());
      let done: Promise<boolean> = Promise.resolve(false);
      act(() => {
        done = start(result.current);
      });
      unmount();
      answer();
      await done;
    }

    it('keeps a new share, which only its delete token can remove', async () => {
      const server = Promise.withResolvers<Awaited<ReturnType<typeof shareApi.createShare>>>();
      vi.mocked(shareApi.createShare).mockReturnValue(server.promise);

      await closeDuring(
        (hook) => hook.share('view'),
        () =>
          server.resolve(
            ok({ id: 's1', url: 'https://example.com', deleteToken: 'tok', permission: 'view' })
          )
      );

      expect(setCloudShareSpy).toHaveBeenCalledWith(
        TEST_LAYOUT_ID,
        expect.objectContaining({ id: 's1', deleteToken: 'tok' })
      );
      expect(storage.copyToClipboard).not.toHaveBeenCalled();
    });

    it('keeps a changed permission', async () => {
      useLibraryStore.setState({ library: createTestLibrary(saved) });
      const server = Promise.withResolvers<Awaited<ReturnType<typeof shareApi.updatePermission>>>();
      vi.mocked(shareApi.updatePermission).mockReturnValue(server.promise);

      await closeDuring(
        (hook) => hook.updatePermission('edit'),
        () =>
          server.resolve(
            ok({ id: 's1', url: 'https://example.com', deleteToken: 'tok', permission: 'edit' })
          )
      );

      expect(setCloudShareSpy).toHaveBeenCalledWith(
        TEST_LAYOUT_ID,
        expect.objectContaining({ id: 's1', permission: 'edit' })
      );
    });

    it('forgets a deleted share', async () => {
      useLibraryStore.setState({ library: createTestLibrary(saved) });
      const server = Promise.withResolvers<Awaited<ReturnType<typeof shareApi.deleteShare>>>();
      vi.mocked(shareApi.deleteShare).mockReturnValue(server.promise);

      await closeDuring(
        (hook) => hook.remove(),
        () => server.resolve(ok({ success: true, message: '' }))
      );

      expect(clearCloudShareSpy).toHaveBeenCalledWith(TEST_LAYOUT_ID);
    });
  });

  describe('when the saved share remounts the app', () => {
    const saved = { id: 's1', deleteToken: 'tok', permission: 'view' as const, sharedAt: 1 };
    const answer = ok({
      id: 's1',
      url: 'https://example.com/l/s1',
      deleteToken: 'tok',
      permission: 'edit' as const,
    });

    // An edit share of the open layout puts the app under the collaboration provider.
    function mountUntilSaved(spy: typeof setCloudShareSpy): ReturnType<typeof useCloudShare> {
      const { result, unmount } = renderHook(() => useCloudShare());
      spy.mockImplementation(async () => {
        await Promise.resolve();
        unmount();
      });
      return result.current;
    }

    it('still copies the link of a new edit share', async () => {
      vi.mocked(shareApi.createShare).mockResolvedValue(answer);
      const hook = mountUntilSaved(setCloudShareSpy);
      expect(await act(() => hook.share('edit'))).toBe(true);
      expect(storage.copyToClipboard).toHaveBeenCalledWith('https://example.com/l/s1');
    });

    it('still reports a changed permission', async () => {
      useLibraryStore.setState({ library: createTestLibrary(saved) });
      vi.mocked(shareApi.updatePermission).mockResolvedValue(answer);
      const hook = mountUntilSaved(setCloudShareSpy);
      expect(await act(() => hook.updatePermission('edit'))).toBe(true);
    });

    it('still reports a deleted share', async () => {
      useLibraryStore.setState({ library: createTestLibrary(saved) });
      vi.mocked(shareApi.deleteShare).mockResolvedValue(ok({ success: true, message: '' }));
      const hook = mountUntilSaved(clearCloudShareSpy);
      expect(await act(() => hook.remove())).toBe(true);
    });
  });

  it('takes back the share of a layout that was deleted during the upload', async () => {
    const server = Promise.withResolvers<Awaited<ReturnType<typeof shareApi.createShare>>>();
    vi.mocked(shareApi.createShare).mockReturnValue(server.promise);
    vi.mocked(shareApi.deleteShare).mockResolvedValue(ok({ success: true, message: '' }));
    const { result } = renderHook(() => useCloudShare());

    await act(async () => {
      const done = result.current.share('view');
      await vi.waitFor(() => expect(shareApi.createShare).toHaveBeenCalled());
      useLibraryStore.setState((state) => ({ library: { ...state.library, entries: [] } }));
      server.resolve(
        ok({ id: 's1', url: 'https://example.com', deleteToken: 'tok', permission: 'view' })
      );
      await done;
    });

    expect(shareApi.deleteShare).toHaveBeenCalledWith('s1', 'tok');
  });

  describe('while a preview from a link is open', () => {
    beforeEach(() => {
      useLibraryStore.setState({
        library: createTestLibrary({
          id: 's1',
          deleteToken: 'tok',
          permission: 'view',
          sharedAt: 1,
        }),
      });
      useLayoutStore.setState({
        layout: { ...createDefaultLayout(), name: 'Preview' },
        activeLayoutId: SHARED_PREVIEW_ID,
      });
    });

    it('does not offer the share of the saved layout under it', async () => {
      const { result } = renderHook(() => useCloudShare());
      expect(result.current.existingShare).toBeNull();
      expect(await act(() => result.current.copyUrl())).toBe(false);
      expect(await act(() => result.current.remove())).toBe(false);
      expect(shareApi.deleteShare).not.toHaveBeenCalled();
    });

    it('asks to save the preview first, and uploads nothing', async () => {
      const { result } = renderHook(() => useCloudShare());
      expect(await act(() => result.current.share('view'))).toBe(false);
      expect(shareApi.createShare).not.toHaveBeenCalled();
      expect(result.current.error?.message).toBe('Save this layout to My Layouts, then share it.');
    });
  });

  describe('reopening the panel while the server answers', () => {
    const saved = { id: 's1', deleteToken: 'tok', permission: 'view' as const, sharedAt: 1 };
    const held = () => useLibraryStore.getState().library.entries[0].cloudShare;

    async function inTwoPanels(
      first: (hook: ReturnType<typeof useCloudShare>) => Promise<boolean>,
      second: (hook: ReturnType<typeof useCloudShare>) => Promise<boolean>,
      answerFirst: () => void
    ): Promise<ReturnType<typeof useCloudShare>> {
      const closed = renderHook(() => useCloudShare());
      let firstDone: Promise<boolean> = Promise.resolve(false);
      act(() => {
        firstDone = first(closed.result.current);
      });
      closed.unmount();

      const reopened = renderHook(() => useCloudShare());
      let secondDone: Promise<boolean> = Promise.resolve(false);
      act(() => {
        secondDone = second(reopened.result.current);
      });
      await act(async () => {
        // Lets the second request go first, if nothing holds it back.
        await new Promise((resolve) => setTimeout(resolve, 0));
        answerFirst();
        await Promise.all([firstDone, secondDone]);
      });
      return reopened.result.current;
    }

    function sharesTwice(): PromiseWithResolvers<Awaited<ReturnType<typeof shareApi.createShare>>> {
      const first = Promise.withResolvers<Awaited<ReturnType<typeof shareApi.createShare>>>();
      vi.mocked(shareApi.createShare)
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(
          ok({ id: 's2', url: 'https://example.com', deleteToken: 'tok2', permission: 'view' })
        );
      return first;
    }
    const firstShare = ok({
      id: 's1',
      url: 'https://example.com',
      deleteToken: 'tok',
      permission: 'view' as const,
    });

    it('shares once', async () => {
      const server = sharesTwice();

      const state = await inTwoPanels(
        (hook) => hook.share('view'),
        (hook) => hook.share('view'),
        () => server.resolve(firstShare)
      );

      expect(shareApi.createShare).toHaveBeenCalledTimes(1);
      expect(held()).toMatchObject({ id: 's1', deleteToken: 'tok' });
      expect(state).toMatchObject({ status: 'success', result: { id: 's1' } });
      expect(storage.copyToClipboard).toHaveBeenLastCalledWith(expect.stringMatching(/\/l\/s1\//));
    });

    it('gives the one share the permission that was asked for last', async () => {
      const server = sharesTwice();
      vi.mocked(shareApi.updatePermission).mockResolvedValue(
        ok({ id: 's1', url: 'https://example.com', permission: 'edit' })
      );

      await inTwoPanels(
        (hook) => hook.share('view'),
        (hook) => hook.share('edit'),
        () => server.resolve(firstShare)
      );

      expect(shareApi.createShare).toHaveBeenCalledTimes(1);
      expect(shareApi.updatePermission).toHaveBeenCalledWith('s1', 'tok', 'edit');
      expect(held()).toMatchObject({ id: 's1', deleteToken: 'tok', permission: 'edit' });
      expect(storage.copyToClipboard).toHaveBeenLastCalledWith(expect.stringMatching(/\/l\/s1\//));
    });

    it('waits for the first share to be saved behind another library write', async () => {
      const mutations = createCqrsMutations(commandBus);
      setCloudShareSpy.mockImplementation(mutations.setCloudShare);
      const otherWrite = Promise.withResolvers<undefined>();
      const blocked = queueLibraryWrite(() => otherWrite.promise);
      const server = sharesTwice();

      await inTwoPanels(
        (hook) => hook.share('view'),
        (hook) => hook.share('view'),
        () => {
          server.resolve(firstShare);
          setTimeout(() => otherWrite.resolve(undefined), 0);
        }
      );
      await blocked;

      expect(shareApi.createShare).toHaveBeenCalledTimes(1);
      expect(held()).toMatchObject({ id: 's1', deleteToken: 'tok' });
    });

    it('does not bring back a share that was deleted after a permission change', async () => {
      useLibraryStore.setState({ library: createTestLibrary(saved) });
      const server = Promise.withResolvers<Awaited<ReturnType<typeof shareApi.updatePermission>>>();
      vi.mocked(shareApi.updatePermission).mockReturnValue(server.promise);
      vi.mocked(shareApi.deleteShare).mockResolvedValue(ok({ success: true, message: '' }));

      await inTwoPanels(
        (hook) => hook.updatePermission('edit'),
        (hook) => hook.remove(),
        () => server.resolve(ok({ id: 's1', url: 'https://example.com', permission: 'edit' }))
      );

      expect(shareApi.deleteShare).toHaveBeenCalledWith('s1', 'tok');
      expect(held()).toBeUndefined();
    });

    it('still runs the next request when the one before it throws', async () => {
      vi.mocked(shareApi.createShare)
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValueOnce(firstShare);
      const { result } = renderHook(() => useCloudShare());

      await act(async () => {
        await expect(result.current.share('view')).rejects.toThrow('boom');
        await result.current.share('view');
      });

      expect(held()).toMatchObject({ id: 's1' });
    });
  });

  describe('when a second tab changes the share', () => {
    const answer = ok({
      id: 's1',
      url: 'https://example.com/l/s1',
      deleteToken: 'tok',
      permission: 'view' as const,
    });

    beforeEach(() => {
      resetAllStores();
      useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: TEST_LAYOUT_ID });
      useLibraryStore.setState({ library: createTestLibrary(), isLoaded: true });
      vi.mocked(shareApi.createShare).mockResolvedValue(answer);
    });

    async function shareHere() {
      const { result } = renderHook(() => useCloudShare());
      await act(() => result.current.share('view'));
      expect(result.current).toMatchObject({ status: 'success', result: { id: 's1' } });
      return result;
    }

    it('is idle again when the link is removed', async () => {
      const result = await shareHere();

      act(() => useLibraryStore.setState({ library: createTestLibrary() }));

      expect(result.current).toMatchObject({ status: 'idle', result: null, hasActiveShare: false });
      vi.mocked(storage.copyToClipboard).mockClear();
      expect(await act(() => result.current.copyUrl())).toBe(false);
      expect(storage.copyToClipboard).not.toHaveBeenCalled();
    });

    it('copies the link of the entry when a different one is stored', async () => {
      const result = await shareHere();

      act(() =>
        useLibraryStore.setState({
          library: createTestLibrary({
            id: 's2',
            deleteToken: 'tok2',
            permission: 'view',
            sharedAt: 1,
          }),
        })
      );

      expect(result.current).toMatchObject({ status: 'idle', result: null, hasActiveShare: true });
      expect(await act(() => result.current.copyUrl())).toBe(true);
      expect(storage.copyToClipboard).toHaveBeenLastCalledWith(expect.stringMatching(/\/l\/s2\//));
    });

    it('stays on sharing until the link is in the entry', async () => {
      setCloudShareSpy.mockImplementation(createCqrsMutations(commandBus).setCloudShare);
      const otherWrite = Promise.withResolvers<undefined>();
      const blocked = queueLibraryWrite(() => otherWrite.promise);
      const { result } = renderHook(() => useCloudShare());

      let done: Promise<boolean> = Promise.resolve(false);
      await act(async () => {
        done = result.current.share('view');
        await vi.waitFor(() => expect(storage.copyToClipboard).toHaveBeenCalled());
      });
      expect(result.current).toMatchObject({ status: 'sharing', hasActiveShare: false });

      await act(async () => {
        otherWrite.resolve(undefined);
        await Promise.all([blocked, done]);
      });
      expect(result.current).toMatchObject({ status: 'success', hasActiveShare: true });
    });

    it('stays on updating until the new permission is in the entry', async () => {
      const result = await shareHere();
      setCloudShareSpy.mockImplementation(createCqrsMutations(commandBus).setCloudShare);
      vi.mocked(shareApi.updatePermission).mockResolvedValue(
        ok({ id: 's1', url: 'https://example.com/l/s1', permission: 'edit' })
      );
      setCloudShareSpy.mockClear();
      const otherWrite = Promise.withResolvers<undefined>();
      const blocked = queueLibraryWrite(() => otherWrite.promise);

      let done: Promise<boolean> = Promise.resolve(false);
      await act(async () => {
        done = result.current.updatePermission('edit');
        await vi.waitFor(() => expect(setCloudShareSpy).toHaveBeenCalled());
      });
      expect(result.current).toMatchObject({
        status: 'updating',
        existingShare: { permission: 'view' },
      });

      await act(async () => {
        otherWrite.resolve(undefined);
        await Promise.all([blocked, done]);
      });
      expect(result.current).toMatchObject({
        status: 'success',
        existingShare: { permission: 'edit' },
      });
    });
  });

  // The header button keeps one hook while the open layout changes.
  describe('switching to another layout', () => {
    const B = layoutId('layout-b');
    const shareB = { id: 'sB', deleteToken: 'tokB', permission: 'view' as const, sharedAt: 1 };
    const answer = ok({
      id: 'sA',
      url: 'https://example.com/l/sA',
      deleteToken: 'tokA',
      permission: 'view' as const,
    });

    beforeEach(() => {
      const library = createTestLibrary();
      useLibraryStore.setState({
        library: {
          ...library,
          entries: [...library.entries, { ...library.entries[0], id: B, cloudShare: shareB }],
        },
      });
    });

    function openB(): void {
      useLibraryStore.setState((state) => ({
        library: { ...state.library, activeLayoutId: B },
      }));
      useLayoutStore.setState({
        layout: { ...createDefaultLayout(), name: 'Layout B' },
        activeLayoutId: B,
      });
    }

    it('leaves the result of the last share behind', async () => {
      vi.mocked(shareApi.createShare).mockResolvedValue(answer);
      const { result } = renderHook(() => useCloudShare());
      await act(async () => {
        await result.current.share('view');
      });

      act(openB);
      expect(result.current).toMatchObject({ status: 'idle', result: null });

      await act(async () => {
        await result.current.copyUrl();
      });
      expect(storage.copyToClipboard).toHaveBeenLastCalledWith(
        expect.stringMatching(/\/l\/sB\/layout-b$/)
      );
    });

    it('does not count the new layout as the shared one when the upload ends', async () => {
      const trackSnapshot = vi.spyOn(mlTracking, 'trackSnapshot');
      const server = Promise.withResolvers<Awaited<ReturnType<typeof shareApi.createShare>>>();
      vi.mocked(shareApi.createShare).mockReturnValue(server.promise);
      const { result } = renderHook(() => useCloudShare());

      let done: Promise<boolean> = Promise.resolve(false);
      await act(async () => {
        done = result.current.share('view');
        await vi.waitFor(() => expect(shareApi.createShare).toHaveBeenCalled());
      });
      act(openB);
      await act(async () => {
        server.resolve(answer);
        await done;
      });

      expect(trackSnapshot).not.toHaveBeenCalled();
      expect(result.current).toMatchObject({ status: 'idle', result: null });
      expect(useLibraryStore.getState().library.entries[0].cloudShare?.id).toBe('sA');
    });
  });

  // The phone's layout list shares any saved layout, not only the open one.
  describe('sharing a layout that is not open', () => {
    const OTHER_ID = layoutId('other-layout-id');
    const other = { ...createDefaultLayout(), name: 'Garage drawer' };

    beforeEach(() => {
      const library = createTestLibrary();
      useLibraryStore.setState({
        library: {
          ...library,
          entries: [
            ...library.entries,
            { ...library.entries[0], id: OTHER_ID, name: 'Garage drawer' },
          ],
        },
      });
    });

    it('uploads the stored layout, and leaves the open one out of it', async () => {
      await storage.saveLayoutAsync(OTHER_ID, other);
      vi.mocked(shareApi.createShare).mockResolvedValue(
        ok({ id: 'new', url: 'https://example.com/l/new', deleteToken: 'tok', permission: 'view' })
      );
      const { result } = renderHook(() => useCloudShare(OTHER_ID));

      await act(async () => {
        await result.current.share('view');
      });

      expect(shareApi.createShare).toHaveBeenCalledTimes(1);
      const [id, uploaded] = vi.mocked(shareApi.createShare).mock.calls[0];
      expect(id).toBe(OTHER_ID);
      expect(uploaded.name).toBe('Garage drawer');
      expect(setCloudShareSpy).toHaveBeenCalledWith(
        OTHER_ID,
        expect.objectContaining({ id: 'new' })
      );

      await act(async () => {
        await result.current.copyUrl();
      });
      expect(storage.copyToClipboard).toHaveBeenLastCalledWith(
        expect.stringMatching(/\/l\/new\/garage-drawer$/)
      );
    });

    it('uploads the stored layout while a preview covers it', async () => {
      await storage.saveLayoutAsync(OTHER_ID, other);
      useLibraryStore.setState((state) => ({
        library: { ...state.library, activeLayoutId: OTHER_ID },
      }));
      useLayoutStore.setState({
        layout: { ...createDefaultLayout(), name: 'Preview' },
        activeLayoutId: SHARED_PREVIEW_ID,
      });
      vi.mocked(shareApi.createShare).mockResolvedValue(
        ok({ id: 'new', url: 'https://example.com/l/new', deleteToken: 'tok', permission: 'view' })
      );
      const { result } = renderHook(() => useCloudShare(OTHER_ID));

      await act(async () => {
        await result.current.share('view');
      });

      expect(vi.mocked(shareApi.createShare).mock.calls[0][1].name).toBe('Garage drawer');
    });

    it('uploads nothing and says why when the layout cannot be read', async () => {
      expectOk(await storage.deleteLayoutWithEntry(OTHER_ID, useLibraryStore.getState().library));
      const { result } = renderHook(() => useCloudShare(OTHER_ID));

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.share('view');
      });

      expect(success).toBe(false);
      expect(shareApi.createShare).not.toHaveBeenCalled();
      expect(result.current.error?.code).toBe('STORAGE_NOT_FOUND');
    });
  });
});
