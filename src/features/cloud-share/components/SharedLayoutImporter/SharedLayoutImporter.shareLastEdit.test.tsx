import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { isOk, ok } from '@/core/result';
import type * as storageModule from '@/core/storage';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';

const linked = createTestLayout({ name: 'Linked' });
const COPIED = `/#share=${encodeURIComponent(btoa(JSON.stringify(linked)))}`;
const LINKS = [
  ['copied link', COPIED],
  ['share link', '/l/AbCdEf123456/linked'],
] as const;

type InOtherTab = (storage: typeof storageModule, own: string) => Promise<unknown>;

beforeEach(() => {
  resetAllStores();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.doUnmock('@/core/api/share');
  window.history.replaceState(null, '', '/');
});

async function openAfterEdit(address: string, inOtherTab?: InOtherTab) {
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
  const { useToastStore } = await import('@/core/store/toast');
  const { noteStoredCopy } = await import('@/core/store/openLayoutSaves');
  const { useAutoSave } = await import('@/shared/hooks/useAutoSave');
  const { useCrossTabSync } = await import('@/shared/hooks/useCrossTabSync');
  const { library, activeLayout } = expectOk(await storage.initializeLayoutLibrary());
  useLibraryStore.getState().initLibrary(library);
  useSharedWithMeStore.getState().init([]);
  const own = library.activeLayoutId;
  const { importLayout } = useLayoutStore.getState();
  importLayout(activeLayout, own, 'init');
  noteStoredCopy(own, useLayoutStore.getState().layout);
  function Page() {
    useAutoSave();
    useCrossTabSync();
    return null;
  }
  render(<Page />);
  await act(async () => importLayout({ ...activeLayout, name: 'Edited' }, own, 'local'));
  if (inOtherTab) await act(async () => void (await inOtherTab(storage, own)));

  const { SharedLayoutImporter } =
    await import('@/features/cloud-share/components/SharedLayoutImporter/SharedLayoutImporter');
  render(<SharedLayoutImporter />);
  return {
    storage,
    own,
    preview: () => useSharedPreviewStore.getState().sharedPreview?.originalName,
    shares: () => useSharedWithMeStore.getState().entries.map((entry) => entry.sourceShareId),
    toasts: () => useToastStore.getState().toasts.map((toast) => toast.message),
  };
}

async function openLinkAfterEdit(address: string, inOtherTab?: InOtherTab) {
  const app = await openAfterEdit(address, inOtherTab);
  await waitFor(() => expect(app.preview()).toBe('Linked'));
  await act(async () => void (await new Promise((r) => setTimeout(r, 4000))));
  expect(app.toasts()).toEqual([]);
  return app;
}

it.each(LINKS)(
  'stores an edit from just before a %s opens',
  async (_name, address) => {
    const { storage, own } = await openLinkAfterEdit(address);
    expect((await storage.loadLayoutAsync(own))?.name).toBe('Edited');
  },
  20_000
);

it('lists a share only when it opens', async () => {
  const [, [, address]] = LINKS;
  const refused = await openAfterEdit(address, async () => {
    const db = await import('@/core/storage/backends/indexedDB');
    vi.spyOn(db, 'saveLayoutAndIndex').mockRejectedValue(new Error('refused'));
  });
  await waitFor(() => expect(refused.toasts().join()).toMatch(/shared layout/i));
  expect([refused.preview(), refused.shares()]).toEqual([undefined, []]);
  expect(window.location.pathname).toBe(address);
  cleanup();
  vi.restoreAllMocks();

  const opened = await openLinkAfterEdit(address);
  expect(opened.shares()).toEqual(['AbCdEf123456']);
}, 20_000);

it.each(LINKS)(
  'says that a %s did not open when the save of another tab cannot be read',
  async (_name, address) => {
    const app = await openAfterEdit(address, async (tab, id) => {
      const library = await tab.loadLibraryAsync();
      const db = await import('@/core/storage/backends/indexedDB');
      vi.spyOn(db, 'loadLayout').mockRejectedValue(new Error('refused'));
      if (library) await tab.saveLayoutWithMetadata(id, { ...linked, name: 'Other tab' }, library);
    });
    await waitFor(() => expect(app.toasts().join()).toMatch(/shared layout/i));
    expect(app.preview()).toBeUndefined();
    expect(window.location.pathname + window.location.hash).toBe(address);
  },
  20_000
);

it.each(LINKS)(
  'opens a %s and stores the edit when another tab deleted the edited layout',
  async (_name, address) => {
    const { storage, own } = await openLinkAfterEdit(address, async (tab, id) => {
      const library = await tab.loadLibraryAsync();
      if (!library) throw new Error('no library');
      const more = await tab.createLayoutEntry(linked, library);
      if (isOk(more)) await tab.deleteLayoutWithEntry(id, more.value.library);
    });
    expect((await storage.loadLibraryAsync())?.entries.map(({ id }) => id)).toContain(own);
    expect((await storage.loadLayoutAsync(own))?.name).toBe('Edited');
  },
  20_000
);

it.each(LINKS)(
  'opens a %s over a save of another tab, and keeps the edit in the version history',
  async (_name, address) => {
    const { storage, own } = await openLinkAfterEdit(address, async (tab, id) => {
      const library = await tab.loadLibraryAsync();
      if (library) await tab.saveLayoutWithMetadata(id, { ...linked, name: 'Other tab' }, library);
    });
    expect((await storage.loadLayoutAsync(own))?.name).toBe('Other tab');
    const [kept] = await storage.loadSnapshots(own);
    expect((await storage.restoreSnapshot(kept.id))?.name).toBe('Edited');
  },
  20_000
);
