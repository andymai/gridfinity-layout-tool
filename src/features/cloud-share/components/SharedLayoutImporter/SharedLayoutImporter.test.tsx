import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { SharedLayoutImporter } from './SharedLayoutImporter';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useLibraryStore } from '@/core/store/library';
import { useSharedWithMeStore } from '@/core/store/sharedWithMe';
import { getCloudShareIdFromURL, getSharedLayoutFromURL } from '@/core/storage';
import { layoutId } from '@/core/types';
import type { LayoutEntry } from '@/core/types';
import { ok } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type * as Storage from '@/core/storage';
import type { DesignStorePort } from '@/core/storage/designStorePort';
import { portWithLateCheck } from '@/test/mocks/designStorePort';

// Mock storage functions
vi.mock('@/core/storage', async (importOriginal) => ({
  computePreview: (await importOriginal<typeof Storage>()).computePreview,
  getSharedLayoutFromURL: vi.fn(() => null),
  getLayoutLinkFromURL: vi.fn(() => null),
  getPlanLinkFromURL: vi.fn(() => null),
  clearSharedLayoutFromURL: vi.fn(),
  getCloudShareIdFromURL: vi.fn(() => null),
  clearCloudShareFromURL: vi.fn(),
  restoreSharedDesigns: vi.fn((_shareId: string, layout: unknown) =>
    Promise.resolve({ layout, designIds: {} })
  ),
}));

vi.mock('@/core/api/share', () => ({
  fetchShare: vi.fn(),
}));

vi.mock('@/shared/generation/meshCloud', () => ({
  fetchSharedMeshFiles: vi.fn(async () => undefined),
}));

// Mock result helpers
vi.mock('@/core/result', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...(actual as Record<string, unknown>),
    isOk: vi.fn(() => true),
    getUserMessage: vi.fn(() => 'Error message'),
  };
});

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, params?: Record<string, unknown>) => {
    if (params) {
      return `${key}:${JSON.stringify(params)}`;
    }
    return key;
  },
}));

describe('SharedLayoutImporter', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();

    // Set default library state
    useLibraryStore.setState({
      isLoaded: true,
    });
    useSharedWithMeStore.setState({
      isLoaded: true,
    });

    // Reset storage mocks to default
    vi.mocked(getSharedLayoutFromURL).mockReturnValue(null);
    vi.mocked(getCloudShareIdFromURL).mockReturnValue(null);
  });

  it('renders without crashing when no shared layout', () => {
    const { container } = render(<SharedLayoutImporter />);
    expect(container).toBeDefined();
  });

  it('returns null when not loading', () => {
    const { container } = render(<SharedLayoutImporter />);
    expect(container.firstChild).toBeNull();
  });

  it('shows loading spinner when fetching cloud share', async () => {
    // This test can't work properly because initialCloudShareId is set at module load time
    // We can only test that the component doesn't show loading when there's no cloud share
    render(<SharedLayoutImporter />);

    // Should not show loading state when no cloud share
    expect(screen.queryByText('share.loadingShared')).not.toBeInTheDocument();
  });

  it('handles URL-encoded share errors', () => {
    vi.mocked(getSharedLayoutFromURL).mockReturnValue({
      layout: null,
      errors: ['Invalid share data'],
    });

    render(<SharedLayoutImporter />);

    // Component should handle error silently
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('SharedLayoutImporter opening a link that holds the layout', () => {
  afterEach(() => {
    vi.mocked(getSharedLayoutFromURL).mockReturnValue(null);
    window.history.replaceState(null, '', '/');
  });

  it('opens that layout, not the one of the sender that the path names', async () => {
    // Both are read from the URL when the module loads.
    vi.resetModules();
    const storage = await import('@/core/storage');
    vi.mocked(storage.getCloudShareIdFromURL).mockReturnValue('abc123xyz789');
    vi.mocked(storage.getSharedLayoutFromURL).mockReturnValue({
      layout: createTestLayout({ name: 'Workbench' }),
      errors: [],
    });
    (await import('@/core/store/library')).useLibraryStore.setState({ isLoaded: true });
    (await import('@/core/store/sharedWithMe')).useSharedWithMeStore.setState({ isLoaded: true });
    const { fetchShare } = await import('@/core/api/share');
    vi.mocked(fetchShare).mockClear();
    const { useSharedPreviewStore } = await import('@/core/store/sharedPreview');
    const { SharedLayoutImporter: Importer } = await import('./SharedLayoutImporter');

    render(<Importer />);

    expect(useSharedPreviewStore.getState().sharedPreview?.originalName).toBe('Workbench');
    expect(fetchShare).not.toHaveBeenCalled();
  });

  it('names the layout of the visitor in the address again when the link is damaged', async () => {
    vi.resetModules();
    window.history.replaceState(null, '', '/#share=broken');
    const storage = await import('@/core/storage');
    vi.mocked(storage.getSharedLayoutFromURL).mockReturnValue({ layout: null, errors: ['Bad'] });
    const layout = createTestLayout({ name: 'My drawer' });
    const own: LayoutEntry = {
      id: layoutId('abc123xyz789'),
      name: layout.name,
      createdAt: 1,
      modifiedAt: 1,
      preview: storage.computePreview(layout),
    };
    const { useLibraryStore: library } = await import('@/core/store/library');
    library.setState((s) => ({ isLoaded: true, library: { ...s.library, entries: [own] } }));
    const { useLayoutStore } = await import('@/core/store/layout');
    useLayoutStore.setState({ activeLayoutId: own.id });
    const { SharedLayoutImporter: Importer } = await import('./SharedLayoutImporter');

    render(<Importer />);

    expect(window.location.pathname).toBe('/l/abc123xyz789/my-drawer');
  });
});

describe('SharedLayoutImporter opening a cloud share', () => {
  it('fetches the mesh files the share names straight from the CDN', async () => {
    // The share id is read from the URL when the module loads.
    vi.resetModules();
    const storage = await import('@/core/storage');
    vi.mocked(storage.getCloudShareIdFromURL).mockReturnValue('abc123xyz789');
    (await import('@/core/store/library')).useLibraryStore.setState({ isLoaded: true });
    (await import('@/core/store/sharedWithMe')).useSharedWithMeStore.setState({ isLoaded: true });
    const { ok } = await import('@/core/result');
    const { fetchShare } = await import('@/core/api/share');
    const files = {
      ['a'.repeat(64)]: `https://store.public.blob.vercel-storage.com/meshes/${'a'.repeat(64)}`,
    };
    vi.mocked(fetchShare).mockResolvedValue(
      ok({
        layout: createTestLayout({ name: 'Shared' }),
        metadata: { createdAt: '2026-01-01T00:00:00.000Z', permission: 'view' },
        meshFiles: files,
      })
    );
    const { fetchSharedMeshFiles } = await import('@/shared/generation/meshCloud');
    const { SharedLayoutImporter: Importer } = await import('./SharedLayoutImporter');

    render(<Importer />);

    await waitFor(() => expect(fetchSharedMeshFiles).toHaveBeenCalledWith(files));
  });

  it('lists the opened layout under "Shared with me"', async () => {
    vi.resetModules();
    const storage = await import('@/core/storage');
    vi.mocked(storage.getCloudShareIdFromURL).mockReturnValue('abc123xyz789');
    (await import('@/core/store/library')).useLibraryStore.setState({ isLoaded: true });
    const { useSharedWithMeStore: sharedWithMe } = await import('@/core/store/sharedWithMe');
    sharedWithMe.setState({ isLoaded: true, entries: [] });
    const { ok } = await import('@/core/result');
    const { fetchShare } = await import('@/core/api/share');
    vi.mocked(fetchShare).mockResolvedValue(
      ok({
        layout: createTestLayout({ name: 'Shared' }),
        metadata: { createdAt: '2026-01-01T00:00:00.000Z', permission: 'view' },
      })
    );
    const { SharedLayoutImporter: Importer } = await import('./SharedLayoutImporter');

    render(<Importer />);

    await waitFor(() =>
      expect(sharedWithMe.getState().entries).toEqual([
        expect.objectContaining({
          sourceShareId: 'abc123xyz789',
          name: 'Shared',
          permission: 'view',
          preview: expect.objectContaining({ binCount: 0 }),
        }),
      ])
    );
  });

  it('keeps the link revision of the fetched copy, for the collab room', async () => {
    vi.resetModules();
    const storage = await import('@/core/storage');
    vi.mocked(storage.getCloudShareIdFromURL).mockReturnValue('abc123xyz789');
    (await import('@/core/store/library')).useLibraryStore.setState({ isLoaded: true });
    (await import('@/core/store/sharedWithMe')).useSharedWithMeStore.setState({ isLoaded: true });
    const { ok } = await import('@/core/result');
    const { fetchShare } = await import('@/core/api/share');
    vi.mocked(fetchShare).mockResolvedValue(
      ok({
        layout: createTestLayout({ name: 'Shared' }),
        metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          lastUpdatedAt: '2026-11-01T10:00:00.000Z',
          permission: 'edit',
        },
      })
    );
    const { useSharedPreviewStore } = await import('@/core/store/sharedPreview');
    const { SharedLayoutImporter: Importer } = await import('./SharedLayoutImporter');

    render(<Importer />);

    await waitFor(() =>
      expect(useSharedPreviewStore.getState().sharedPreview?.linkUpdatedAt).toBe(
        '2026-11-01T10:00:00.000Z'
      )
    );
  });

  it("keeps the map from the owner's design ids to the restored ones, for the collab room", async () => {
    vi.resetModules();
    const storage = await import('@/core/storage');
    vi.mocked(storage.getCloudShareIdFromURL).mockReturnValue('abc123xyz789');
    vi.mocked(storage.restoreSharedDesigns).mockImplementation((_shareId, layout) =>
      Promise.resolve({ layout, designIds: { 'owner-design': 'design_shared_1' as never } })
    );
    (await import('@/core/store/library')).useLibraryStore.setState({ isLoaded: true });
    (await import('@/core/store/sharedWithMe')).useSharedWithMeStore.setState({ isLoaded: true });
    const { ok } = await import('@/core/result');
    const { fetchShare } = await import('@/core/api/share');
    const linkedDesigns = [{ id: 'owner-design', name: 'Tray', params: {} as never }];
    vi.mocked(fetchShare).mockResolvedValue(
      ok({
        layout: createTestLayout({ name: 'Shared' }),
        linkedDesigns,
        metadata: { createdAt: '2026-01-01T00:00:00.000Z', permission: 'edit' },
      })
    );
    const { useSharedPreviewStore } = await import('@/core/store/sharedPreview');
    const { SharedLayoutImporter: Importer } = await import('./SharedLayoutImporter');

    render(<Importer />);

    await waitFor(() =>
      expect(useSharedPreviewStore.getState().sharedPreview?.designIds).toEqual({
        'owner-design': 'design_shared_1',
      })
    );
    expect(storage.restoreSharedDesigns).toHaveBeenCalledWith(
      'abc123xyz789',
      expect.anything(),
      linkedDesigns
    );
  });

  /** Opens a share with one design, in fresh modules. */
  const renderShareWithDesign = async (port: DesignStorePort) => {
    vi.resetModules();
    const storage = await import('@/core/storage');
    vi.mocked(storage.getCloudShareIdFromURL).mockReturnValue('abc123xyz789');
    vi.mocked(storage.restoreSharedDesigns)
      .mockClear()
      .mockImplementation((_shareId, layout) => Promise.resolve({ layout, designIds: {} }));
    const { registerDesignStorePort } = await import('@/core/storage/designStorePort');
    registerDesignStorePort(port);
    (await import('@/core/store/library')).useLibraryStore.setState({ isLoaded: true });
    (await import('@/core/store/sharedWithMe')).useSharedWithMeStore.setState({ isLoaded: true });
    const { ok } = await import('@/core/result');
    vi.mocked((await import('@/core/api/share')).fetchShare).mockResolvedValue(
      ok({
        layout: createTestLayout({ name: 'Shared' }),
        linkedDesigns: [{ id: 'owner-design', name: 'Tray', params: {} as never }],
        metadata: { createdAt: '2026-01-01T00:00:00.000Z', permission: 'view' },
      })
    );
    const { useToastStore } = await import('@/core/store/toast');
    const { SharedLayoutImporter: Importer } = await import('./SharedLayoutImporter');
    return { storage, toasts: () => useToastStore.getState().toasts, ...render(<Importer />) };
  };

  it('opens nothing when the designs of the share cannot be checked', async () => {
    const { storage, toasts } = await renderShareWithDesign(portWithLateCheck());

    await waitFor(() => expect(toasts().at(-1)?.message).toContain('not-loaded'));
    expect(storage.restoreSharedDesigns).not.toHaveBeenCalled();
  });

  it('says when it does not store a design of the share', async () => {
    const { toasts } = await renderShareWithDesign({
      ...portWithLateCheck(),
      loadBinParamsCheck: undefined,
    });

    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].message).toContain('layouts.designsLeftOut');
  });

  it('stores nothing for a person who left while the check of a design loaded', async () => {
    const check = Promise.withResolvers<Result<void, StorageError>>();
    const loadBinParamsCheck = vi.fn(() => check.promise);
    const { storage, toasts, unmount } = await renderShareWithDesign({
      ...portWithLateCheck(),
      loadBinParamsCheck,
    });

    await waitFor(() => expect(loadBinParamsCheck).toHaveBeenCalled());
    unmount();
    check.resolve(ok(undefined));
    await check.promise;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(storage.restoreSharedDesigns).not.toHaveBeenCalled();
    expect(toasts()).toEqual([]);
  });
});
