import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';

const pause = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const go = (path: string) =>
  act(async () => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });

beforeEach(() => {
  resetAllStores();
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

async function openShareLink() {
  vi.resetModules();
  localStorage.clear();
  await (await import('@/core/storage/backends/indexedDB')).clearAllData();
  const data = btoa(JSON.stringify(createTestLayout({ name: 'Workbench' })));
  window.history.replaceState(null, '', `/#share=${encodeURIComponent(data)}`);
  const storage = await import('@/core/storage');
  const { useLibraryStore } = await import('@/core/store/library');
  const { useLayoutStore } = await import('@/core/store/layout');
  const { useSharedPreviewStore } = await import('@/core/store/sharedPreview');
  const { useSharedWithMeStore } = await import('@/core/store/sharedWithMe');
  const { useAutoSave } = await import('@/shared/hooks/useAutoSave');
  const { useDesignerRouting } = await import('@/shared/hooks/useDesignerRouting');
  const { usePlaceBinFromURL } = await import('@/features/bin-designer/hooks/usePlaceBinInLayout');
  const { SharedLayoutBanner } =
    await import('@/features/cloud-share/components/SharedLayoutBanner');
  const { SharedLayoutImporter } =
    await import('@/features/cloud-share/components/SharedLayoutImporter/SharedLayoutImporter');
  const { LocaleProvider } = await import('@/i18n/context');
  const { library, activeLayout } = expectOk(await storage.initializeLayoutLibrary());
  useLibraryStore.getState().initLibrary(library);
  useLayoutStore.getState().importLayout(activeLayout, library.activeLayoutId, 'init');
  useSharedWithMeStore.getState().init([]);
  function Page() {
    const { isDesignerRoute } = useDesignerRouting();
    usePlaceBinFromURL();
    useAutoSave();
    if (isDesignerRoute) return null;
    return [<SharedLayoutBanner key="banner" />, <SharedLayoutImporter key="importer" />];
  }
  render(<Page />, {
    wrapper: ({ children }) => <LocaleProvider initialLocale="en">{children}</LocaleProvider>,
  });
  const preview = () => useSharedPreviewStore.getState().sharedPreview;
  await waitFor(() => expect(preview()?.originalName).toBe('Workbench'));
  return { storage, preview, useLayoutStore, own: () => useLayoutStore.getState().activeLayoutId };
}

async function click(name: RegExp) {
  fireEvent.click(screen.getAllByRole('button', { name }).at(-1) ?? document.body);
  await pause(200);
}

it.each([
  ['saves', [/save/i]],
  ['dismisses', [/discard/i, /discard/i]],
])('keeps the own layout open when a person %s the preview and returns', async (_name, buttons) => {
  const app = await openShareLink();
  for (const name of buttons) await click(name);
  await waitFor(() => expect(app.preview()).toBeNull(), { timeout: 5000 });
  const own = app.own();
  await go('/designer');
  await go('/');
  expect(app.preview()).toBeNull();
  expect(app.own()).toBe(own);
});

it('stores an edit from just before the visit, and the bin that the designer sends back', async () => {
  const app = await openShareLink();
  await click(/save/i);
  await waitFor(() => expect(app.preview()).toBeNull(), { timeout: 5000 });
  const own = app.own();
  if (!own) throw new Error('no own layout');
  const { layout, importLayout } = app.useLayoutStore.getState();
  await act(async () => importLayout({ ...layout, name: 'Edited' }, own, 'local'));
  await go('/designer');
  await go('/?placeBin=2x1x3&binName=Pliers');
  await pause(4000);
  const stored = await app.storage.loadLayoutAsync(own);
  expect([stored?.name, stored?.bins.map((b) => b.label)]).toEqual(['Edited', ['Pliers']]);
}, 20_000);
