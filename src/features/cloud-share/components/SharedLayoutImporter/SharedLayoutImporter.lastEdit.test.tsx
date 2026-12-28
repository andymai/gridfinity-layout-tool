import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';

beforeEach(() => {
  resetAllStores();
});

afterEach(() => {
  cleanup();
  vi.doUnmock('@/core/storage/planLinkImport');
  vi.doUnmock('@/core/storage/layoutLinkImport');
  window.history.replaceState(null, '', '/');
});

it.each([
  ['#plan=', '@/core/storage/planLinkImport', 'importPlanLink'],
  ['#layout=', '@/core/storage/layoutLinkImport', 'importLayoutLink'],
])(
  'stores an edit made while the decoder of a %s link loads',
  async (hash, decoder, name) => {
    vi.resetModules();
    localStorage.clear();
    await (await import('@/core/storage/backends/indexedDB')).clearAllData();
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.doMock(decoder, async () => {
      await held;
      return {
        [name]: async () => ({ layout: createTestLayout({ name: 'Linked' }), errors: [] }),
      };
    });
    window.history.replaceState(null, '', `/${hash}v1.abc`);
    const storage = await import('@/core/storage');
    const { useLibraryStore } = await import('@/core/store/library');
    const { useLayoutStore } = await import('@/core/store/layout');
    const { useSharedPreviewStore } = await import('@/core/store/sharedPreview');
    const { useAutoSave } = await import('@/shared/hooks/useAutoSave');
    const { SharedLayoutImporter } =
      await import('@/features/cloud-share/components/SharedLayoutImporter/SharedLayoutImporter');
    const { library, activeLayout } = await storage.initializeLayoutLibrary();
    useLibraryStore.getState().initLibrary(library);
    useLayoutStore.getState().importLayout(activeLayout, library.activeLayoutId, 'init');
    function Page() {
      useAutoSave();
      return <SharedLayoutImporter />;
    }
    render(<Page />);
    const own = library.activeLayoutId;
    const { layout, importLayout } = useLayoutStore.getState();
    const layerId = layout.layers[0]?.id;
    if (!own || !layerId) throw new Error('no own layout');
    await act(async () =>
      importLayout(
        { ...layout, name: 'Edited', bins: [createTestBin({ layerId, label: 'Pliers' })] },
        own,
        'local'
      )
    );
    release();
    await waitFor(() =>
      expect(useSharedPreviewStore.getState().sharedPreview?.originalName).toBe('Linked')
    );
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 2000))));
    const stored = await storage.loadLayoutAsync(own);
    expect([stored?.name, stored?.bins.map((bin) => bin.label)]).toEqual(['Edited', ['Pliers']]);
  },
  20_000
);
