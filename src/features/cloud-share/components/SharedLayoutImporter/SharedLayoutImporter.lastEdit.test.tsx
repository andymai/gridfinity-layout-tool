import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';

const pause = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

const LINKS = [
  ['#plan=', '@/core/storage/planLinkImport', 'importPlanLink'],
  ['#layout=', '@/core/storage/layoutLinkImport', 'importLayoutLink'],
] as const;

beforeEach(() => {
  resetAllStores();
});

afterEach(() => {
  cleanup();
  vi.doUnmock('@/core/storage');
  vi.doUnmock('@/core/storage/planLinkImport');
  vi.doUnmock('@/core/storage/layoutLinkImport');
  window.history.replaceState(null, '', '/');
});

async function editWhileTheDecoderLoads(
  hash: string,
  decoder: string,
  name: string,
  failSaves = false
) {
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
  if (failSaves) {
    const { err, storageQuotaExceeded } = await import('@/core/result');
    vi.doMock('@/core/storage', async (importOriginal) => ({
      ...(await importOriginal<object>()),
      saveLayoutWithMetadata: async () => err(storageQuotaExceeded()),
    }));
  }
  window.history.replaceState(null, '', `/${hash}v1.abc`);
  const storage = await import('@/core/storage');
  const { useLibraryStore } = await import('@/core/store/library');
  const { useLayoutStore } = await import('@/core/store/layout');
  const { useSharedPreviewStore } = await import('@/core/store/sharedPreview');
  const { useToastStore } = await import('@/core/store/toast');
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
  return {
    own,
    storage,
    preview: () => useSharedPreviewStore.getState().sharedPreview,
    open: () => useLayoutStore.getState().activeLayoutId,
    toasts: () => useToastStore.getState().toasts.map((toast) => toast.message),
  };
}

it.each(LINKS)(
  'stores an edit made while the decoder of a %s link loads',
  async (hash, decoder, name) => {
    const app = await editWhileTheDecoderLoads(hash, decoder, name);
    await waitFor(() => expect(app.preview()?.originalName).toBe('Linked'));
    await pause(2000);
    const stored = await app.storage.loadLayoutAsync(app.own);
    expect([stored?.name, stored?.bins.map((bin) => bin.label)]).toEqual(['Edited', ['Pliers']]);
  },
  20_000
);

it.each(LINKS)(
  'keeps the layout and the %s link when that edit cannot be stored',
  async (hash, decoder, name) => {
    const app = await editWhileTheDecoderLoads(hash, decoder, name, true);
    await waitFor(() => expect(app.toasts().join()).toMatch(/shared layout/i));
    expect(app.preview()).toBeNull();
    expect(app.open()).toBe(app.own);
    expect(window.location.hash).toBe(`${hash}v1.abc`);
  },
  20_000
);
