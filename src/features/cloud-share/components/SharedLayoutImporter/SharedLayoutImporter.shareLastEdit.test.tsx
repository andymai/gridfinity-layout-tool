import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { ok } from '@/core/result';
import { createTestLayout, resetAllStores } from '@/test/testUtils';

const linked = createTestLayout({ name: 'Linked' });
const COPIED = `/#share=${encodeURIComponent(btoa(JSON.stringify(linked)))}`;

beforeEach(() => {
  resetAllStores();
});

afterEach(() => {
  cleanup();
  vi.doUnmock('@/core/api/share');
  window.history.replaceState(null, '', '/');
});

it.each([
  ['copied link', COPIED],
  ['share link', '/l/AbCdEf123456/linked'],
])(
  'stores an edit from just before a %s opens',
  async (_name, address) => {
    vi.resetModules();
    localStorage.clear();
    await (await import('@/core/storage/backends/indexedDB')).clearAllData();
    window.history.replaceState(null, '', address);
    vi.doMock('@/core/api/share', async (original) => ({
      ...(await original<object>()),
      fetchShare: async () =>
        ok({ layout: linked, metadata: { authorName: 'Ann', permission: 'view' } }),
    }));
    const storage = await import('@/core/storage');
    const { useLibraryStore } = await import('@/core/store/library');
    const { useLayoutStore } = await import('@/core/store/layout');
    const { useSharedPreviewStore } = await import('@/core/store/sharedPreview');
    const { useSharedWithMeStore } = await import('@/core/store/sharedWithMe');
    const { useAutoSave } = await import('@/shared/hooks/useAutoSave');
    const { library, activeLayout } = await storage.initializeLayoutLibrary();
    useLibraryStore.getState().initLibrary(library);
    useSharedWithMeStore.getState().init([]);
    const own = library.activeLayoutId;
    const { importLayout } = useLayoutStore.getState();
    importLayout(activeLayout, own, 'init');
    function Page() {
      useAutoSave();
      return null;
    }
    render(<Page />);
    await act(async () => importLayout({ ...activeLayout, name: 'Edited' }, own, 'local'));

    const { SharedLayoutImporter } =
      await import('@/features/cloud-share/components/SharedLayoutImporter/SharedLayoutImporter');
    render(<SharedLayoutImporter />);
    await waitFor(() =>
      expect(useSharedPreviewStore.getState().sharedPreview?.originalName).toBe('Linked')
    );
    await act(async () => void (await new Promise((r) => setTimeout(r, 4000))));

    expect((await storage.loadLayoutAsync(own))?.name).toBe('Edited');
  },
  20_000
);
