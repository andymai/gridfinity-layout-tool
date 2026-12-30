import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';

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
  { failSaves = false, holdSave = false, movedInOtherTab = false } = {}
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
  const { queueLibraryWrite } = await import('@/core/store/libraryWrites');
  const { noteStoredCopy } = await import('@/core/store/openLayoutSaves');
  const { previewEdited } = await import('@/shared/utils/previewEdits');
  const { useAutoSave } = await import('@/shared/hooks/useAutoSave');
  const { SharedLayoutImporter } =
    await import('@/features/cloud-share/components/SharedLayoutImporter/SharedLayoutImporter');
  const { library, activeLayout } = expectOk(await storage.initializeLayoutLibrary());
  useLibraryStore.getState().initLibrary(library);
  useLayoutStore.getState().importLayout(activeLayout, library.activeLayoutId, 'init');
  noteStoredCopy(library.activeLayoutId, useLayoutStore.getState().layout);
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
  if (movedInOtherTab) {
    await storage.saveLibraryOverStored(library, (stored) => ({
      ...stored,
      entries: stored.entries.map((entry) => ({ ...entry, modifiedAt: entry.modifiedAt + 1 })),
    }));
  }
  let save = (): void => undefined;
  const holdStorage = (): void =>
    void queueLibraryWrite(() => new Promise<void>((resolve) => (save = resolve)));
  if (holdSave) holdStorage();
  release();
  return {
    own,
    storage,
    save: () => save(),
    holdStorage,
    previewEdited,
    isAsking: () => useSharedPreviewStore.getState().leaveQuestion !== null,
    answer: (leave: boolean) =>
      act(async () => useSharedPreviewStore.getState().leaveQuestion?.(leave)),
    goTo: (address: string) =>
      act(async () => {
        window.history.replaceState(null, '', address);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }),
    editSharedPreview: () =>
      act(async () => {
        const shared = createTestLayout({ name: 'Shared' });
        importLayout(shared, SHARED_PREVIEW_ID, 'init');
        useSharedPreviewStore.getState().setSharedLayoutPreview(shared);
        importLayout({ ...shared, name: 'Edited share' }, SHARED_PREVIEW_ID, 'local');
      }),
    layoutName: () => useLayoutStore.getState().layout.name,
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
    const app = await editWhileTheDecoderLoads(hash, decoder, name, { failSaves: true });
    await waitFor(() => expect(app.toasts().join()).toMatch(/shared layout/i));
    expect(app.preview()).toBeNull();
    expect(app.open()).toBe(app.own);
    expect(window.location.hash).toBe(`${hash}v1.abc`);
  },
  20_000
);

it.each(LINKS)(
  'keeps a shared preview that got edits while the save before a %s link waits',
  async (hash, decoder, name) => {
    const app = await editWhileTheDecoderLoads(hash, decoder, name, { holdSave: true });
    await pause(200);
    await app.editSharedPreview();
    app.save();
    await pause(200);
    expect(app.layoutName()).toBe('Edited share');
    expect(app.preview()?.originalName).toBe('Shared');
    expect(window.location.hash).toBe(`${hash}v1.abc`);
  },
  20_000
);

async function agreeToSecondLink(hash: string, decoder: string, name: string) {
  const app = await editWhileTheDecoderLoads(hash, decoder, name);
  await waitFor(() => expect(app.preview()?.originalName).toBe('Linked'));
  await app.editSharedPreview();
  app.holdStorage();
  await app.goTo(`/${hash}v1.two`);
  await waitFor(() => expect(app.isAsking()).toBe(true));
  await app.answer(true);
  expect(app.previewEdited()).toBe(false);
  return app;
}

it.each(LINKS)(
  'asks again for a third %s link when the second one was cancelled after a yes',
  async (hash, decoder, name) => {
    const app = await agreeToSecondLink(hash, decoder, name);
    await app.goTo('/');
    expect(app.previewEdited()).toBe(true);
    await app.goTo(`/${hash}v1.three`);
    await waitFor(() => expect(app.isAsking()).toBe(true));
    await app.answer(false);
    app.save();
    await pause(200);
    expect(app.layoutName()).toBe('Edited share');
    expect(app.preview()?.originalName).toBe('Shared');
    expect(app.previewEdited()).toBe(true);
  },
  20_000
);

it.each(LINKS)(
  'opens a %s link after a yes when nothing cancelled it',
  async (hash, decoder, name) => {
    const app = await agreeToSecondLink(hash, decoder, name);
    app.save();
    await waitFor(() => expect(app.layoutName()).toBe('Linked'));
    expect(app.preview()?.originalName).toBe('Linked');
    expect(app.isAsking()).toBe(false);
  },
  20_000
);

it.each(LINKS)(
  'opens a %s link when another tab moved the layout before that edit was stored',
  async (hash, decoder, name) => {
    const app = await editWhileTheDecoderLoads(hash, decoder, name, { movedInOtherTab: true });
    await waitFor(() => expect(app.preview()?.originalName).toBe('Linked'));
    expect(app.toasts()).toEqual([]);
    expect((await app.storage.loadLayoutAsync(app.own))?.name).toBe('Edited');
  },
  20_000
);
