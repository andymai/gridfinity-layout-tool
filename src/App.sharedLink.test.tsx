import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type * as LazyComponents from '@/App.lazyComponents';
import { apiNotFound, err, ok } from '@/core/result';
import { encodeLayoutForURL } from '@/core/storage';
import { layoutId } from '@/core/types';
import type { LayoutId } from '@/core/types';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';

const importerFile = vi.hoisted(() => ({ arrival: Promise.resolve(), load: vi.fn() }));
const fetchShare = vi.hoisted(() => vi.fn());
const recoverStaleBundle = vi.hoisted(() => vi.fn());

vi.mock('@/core/api/share', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchShare,
}));
vi.mock('@/shared/pwa/staleRecovery', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  recoverStaleBundle,
}));

function mockLazyFiles() {
  vi.doMock('@/App.lazyComponents', async (importOriginal) => {
    const { routePage, ...components } = await importOriginal<typeof LazyComponents>();
    const { lazyWithRetry } = await import('@/shared/utils/lazyWithRetry');
    const Nothing = () => null;
    return {
      ...Object.fromEntries(Object.keys(components).map((name) => [name, Nothing])),
      routePage: (...args: Parameters<typeof routePage>) => {
        const page = routePage(...args);
        return page && { ...page, Page: Nothing };
      },
      SharedLayoutImporter: lazyWithRetry(async () => {
        importerFile.load();
        await importerFile.arrival;
        const { SharedLayoutImporter } =
          await import('@/features/cloud-share/components/SharedLayoutImporter');
        return { default: SharedLayoutImporter };
      }),
      SharedLayoutBanner: components.SharedLayoutBanner,
      MobileLayout: components.MobileLayout,
    };
  });
}

const SHARE_ID = 'AbCdEf123456';
const shared = createTestLayout({ name: 'Workbench' });
const SHARE_HASH = `#share=${encodeURIComponent(btoa(JSON.stringify(shared)))}`;

const go = (path: string) =>
  act(async () => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });

beforeEach(() => {
  resetAllStores();
  sessionStorage.clear();
  importerFile.arrival = Promise.resolve();
  importerFile.load.mockClear();
  recoverStaleBundle.mockReset().mockResolvedValue(true);
  fetchShare
    .mockReset()
    .mockResolvedValue(ok({ layout: shared, metadata: { authorName: 'Ann', permission: 'view' } }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.doUnmock('@/core/storage/planLinkImport');
  vi.doUnmock('@/core/storage/layoutLinkImport');
  window.history.replaceState(null, '', '/');
});

async function openApp(address: string) {
  vi.resetModules();
  localStorage.clear();
  await (await import('@/core/storage/backends/indexedDB')).clearAllData();
  window.history.replaceState(null, '', address);
  return loadApp();
}

async function loadApp() {
  vi.resetModules();
  mockLazyFiles();
  const storage = await import('@/core/storage');
  const { useLibraryStore } = await import('@/core/store/library');
  const { useLayoutStore } = await import('@/core/store/layout');
  const { useSharedPreviewStore } = await import('@/core/store/sharedPreview');
  const { useSharedWithMeStore } = await import('@/core/store/sharedWithMe');
  const { useToastStore } = await import('@/core/store/toast');
  const { library, activeLayout } = expectOk(await storage.initializeLayoutLibrary());
  useLibraryStore.getState().initLibrary(library);
  useLayoutStore.getState().importLayout(activeLayout, library.activeLayoutId, 'init');
  useSharedWithMeStore.getState().init([]);
  const { default: App } = await import('@/App');
  render(<App />);
  return {
    preview: () => useSharedPreviewStore.getState().sharedPreview?.originalName,
    edit: (name = 'Edited') =>
      act(async () =>
        useLayoutStore
          .getState()
          .importLayout({ ...activeLayout, name }, library.activeLayoutId, 'local')
      ),
    openName: () => useLayoutStore.getState().layout.name,
    openId: () => useLayoutStore.getState().activeLayoutId,
    openEditedPreview: () =>
      act(async () => {
        const { SHARED_PREVIEW_ID } = await import('@/core/constants');
        const other = { ...activeLayout, name: 'Other' };
        useLayoutStore.getState().importLayout(other, SHARED_PREVIEW_ID, 'init');
        useSharedPreviewStore.getState().setSharedLayoutPreview(other, 'Other');
        useLayoutStore
          .getState()
          .importLayout({ ...other, name: 'Other, edited' }, SHARED_PREVIEW_ID, 'local');
      }),
    renamePreview: (name: string) =>
      act(async () => {
        const { layout, activeLayoutId, importLayout } = useLayoutStore.getState();
        importLayout({ ...layout, name }, activeLayoutId ?? undefined, 'local');
      }),
    mayLeave: (leave: boolean) =>
      act(async () => useSharedPreviewStore.getState().leaveQuestion?.(leave)),
    isAsked: () => useSharedPreviewStore.getState().leaveQuestion !== null,
    closePreview: () =>
      act(async () => {
        useSharedPreviewStore.getState().clearSharedLayoutPreview();
        useLayoutStore.getState().importLayout(activeLayout, library.activeLayoutId, 'init');
      }),
    toasts: () => useToastStore.getState().toasts.map((toast) => toast.message),
  };
}

async function leaveBeforeImporterLoads(address: string) {
  const file = Promise.withResolvers<undefined>();
  importerFile.arrival = file.promise;
  const app = await openApp(address);
  await waitFor(() => expect(importerFile.load).toHaveBeenCalled());
  await go('/designer');
  await act(async () => {
    file.resolve(undefined);
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  expect(app.preview()).toBeUndefined();
  return app;
}

it.each(['/designer', '/baseplate', '/community', '/labels'])(
  'opens a copied link from %s when the person comes to the planner',
  async (page) => {
    const app = await openApp(`${page}${SHARE_HASH}`);
    expect(app.preview()).toBeUndefined();
    await go('/');
    await waitFor(() => expect(app.preview()).toBe('Workbench'), { timeout: 5000 });
    expect(window.location.hash).toBe('');
    expect(app.toasts()).toEqual([]);
  },
  30_000
);

it('opens a copied link when the person left the planner before the importer loaded', async () => {
  const app = await leaveBeforeImporterLoads(`/${SHARE_HASH}`);
  await go('/');
  await waitFor(() => expect(app.preview()).toBe('Workbench'), { timeout: 5000 });
}, 30_000);

it('opens a share link once when the person left before the importer loaded', async () => {
  const app = await leaveBeforeImporterLoads(`/l/${SHARE_ID}/workbench`);
  await go('/');
  await waitFor(() => expect(app.preview()).toBe('Workbench'), { timeout: 5000 });
  expect(window.location.pathname).toBe(`/l/${SHARE_ID}/workbench`);

  await app.closePreview();
  await go('/designer');
  await go('/');
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 300))));
  expect(app.preview()).toBeUndefined();
  expect(fetchShare).toHaveBeenCalledTimes(1);
}, 30_000);

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 300))));

const SERVERS = [
  ['answers 404', err(apiNotFound(SHARE_ID))],
  ['has a share under that id', ok({ layout: shared, metadata: { permission: 'view' } })],
] as const;

async function storeTwoLayouts() {
  await openApp('/');
  cleanup();
  const { createLayoutEntry } = await import('@/core/storage');
  const { useLibraryStore } = await import('@/core/store/library');
  const { library } = useLibraryStore.getState();
  const own = createTestLayout({ name: 'Own' });
  const created = expectOk(await createLayoutEntry(own, library));
  return { ownId: layoutId(created.layoutId), otherId: library.activeLayoutId };
}

async function deleteStored(id: LayoutId) {
  const { deleteLayoutWithEntry, loadLibraryAsync } = await import('@/core/storage');
  const stored = await loadLibraryAsync();
  if (!stored) throw new Error('no stored library');
  await act(async () => void expectOk(await deleteLayoutWithEntry(id, stored)));
}

async function deleteInOtherTab(id: LayoutId) {
  const { useLibraryStore } = await import('@/core/store/library');
  await deleteStored(id);
  const listed = () => useLibraryStore.getState().library.entries.map((entry) => entry.id);
  await waitFor(() => expect(listed()).not.toContain(id), { timeout: 5000 });
}

it.each(SERVERS)(
  'keeps the open layout when another tab deletes the own layout of the address, and the server %s',
  async (_name, answer) => {
    fetchShare.mockResolvedValue(answer);
    const { ownId, otherId } = await storeTwoLayouts();
    const file = Promise.withResolvers<undefined>();
    importerFile.arrival = file.promise;
    window.history.replaceState(null, '', `/l/${ownId}/own`);
    const app = await loadApp();
    await waitFor(() => expect(app.openId()).toBe(ownId), { timeout: 5000 });
    await go('/designer');
    await act(async () => {
      const { useLayoutStore } = await import('@/core/store/layout');
      const { layout, importLayout } = useLayoutStore.getState();
      importLayout({ ...layout, name: 'Mine' }, otherId, 'init');
    });
    await app.edit('Mine, edited');
    await deleteInOtherTab(ownId);
    await act(async () => file.resolve(undefined));
    await settle();
    expect(window.location.pathname).toBe('/designer');
    await go('/');
    await settle();
    expect(fetchShare).not.toHaveBeenCalled();
    expect(app.toasts()).toEqual([]);
    expect(app.preview()).toBeUndefined();
    expect(app.openName()).toBe('Mine, edited');
    expect(app.openId()).toBe(otherId);
  },
  30_000
);

it.each(SERVERS)(
  'keeps the edited own layout of the address when another tab deletes it, and the server %s',
  async (_name, answer) => {
    fetchShare.mockResolvedValue(answer);
    const { ownId } = await storeTwoLayouts();
    const file = Promise.withResolvers<undefined>();
    importerFile.arrival = file.promise;
    window.history.replaceState(null, '', `/l/${ownId}/own`);
    const app = await loadApp();
    await waitFor(() => expect(app.openId()).toBe(ownId), { timeout: 5000 });
    await go('/designer');
    await app.renamePreview('Own, edited');
    await deleteStored(ownId);
    await waitFor(() => expect(app.toasts()).toHaveLength(1), { timeout: 5000 });
    await act(async () => file.resolve(undefined));
    await go('/');
    await settle();
    expect(fetchShare).not.toHaveBeenCalled();
    expect(app.toasts()).toHaveLength(1);
    expect(app.preview()).toBeUndefined();
    expect(app.openName()).toBe('Own, edited');
    expect(app.openId()).toBe(ownId);
  },
  30_000
);

it('does not open the own layout of the address as a share when another tab deletes it later', async () => {
  const { ownId } = await storeTwoLayouts();
  window.history.replaceState(null, '', `/l/${ownId}/own`);
  const app = await loadApp();
  await waitFor(() => expect(app.openId()).toBe(ownId), { timeout: 5000 });
  await settle();
  await deleteInOtherTab(ownId);
  await settle();
  expect(fetchShare).not.toHaveBeenCalled();
  expect(app.preview()).toBeUndefined();
  expect(app.openName()).toBe('Own');
}, 30_000);

async function press(names: readonly RegExp[]) {
  for (const name of names) {
    const buttons = await screen.findAllByRole('button', { name }, { timeout: 5000 });
    fireEvent.click(buttons[buttons.length - 1]);
  }
}

const SAVE = [/^save to my layouts$/i];
const DISCARD = [/^discard$/i, /^discard$/i];

it.each([
  ['save', SAVE, 'Workbench (imported)', 'workbench-imported'],
  ['discard', DISCARD, 'My layout', 'my-layout'],
])(
  'names the open layout in the address after a %s, and opens it on Back and on a reload',
  async (_name, buttons, openName, slug) => {
    const app = await openApp('/');
    await app.edit('My layout');
    const { saveLayoutWithMetadata } = await import('@/core/storage');
    const { useLibraryStore } = await import('@/core/store/library');
    const { useLayoutStore } = await import('@/core/store/layout');
    const { library } = useLibraryStore.getState();
    const { layout } = useLayoutStore.getState();
    expectOk(await saveLayoutWithMetadata(library.activeLayoutId, layout, library));
    cleanup();

    window.history.replaceState(null, '', `/l/${SHARE_ID}/workbench`);
    const visit = await loadApp();
    await waitFor(() => expect(visit.preview()).toBe('Workbench'), { timeout: 5000 });
    await settle();
    expect(window.location.pathname).toBe(`/l/${SHARE_ID}/workbench`);

    await press(buttons);
    await waitFor(() => expect(visit.preview()).toBeUndefined(), { timeout: 5000 });
    await settle();
    const id = visit.openId();
    const address = `/l/${id}/${slug}`;
    expect(id).not.toBe(SHARE_ID);
    expect(visit.openName()).toBe(openName);
    expect(window.location.pathname).toBe(address);

    await go('/designer');
    await act(async () => window.history.back());
    await waitFor(() => expect(window.location.pathname).toBe(address));
    await settle();
    expect(visit.preview()).toBeUndefined();
    expect(visit.openId()).toBe(id);

    cleanup();
    const reloaded = await loadApp();
    await settle();
    expect(window.location.pathname).toBe(address);
    expect(reloaded.preview()).toBeUndefined();
    expect(reloaded.openId()).toBe(id);
    expect(fetchShare).toHaveBeenCalledTimes(1);
  },
  30_000
);

it.each([
  ['save', SAVE],
  ['discard', DISCARD],
])(
  'keeps the address of the designer when a %s ends there, and opens the own layout on Back',
  async (_name, buttons) => {
    const app = await openApp(`/l/${SHARE_ID}/workbench`);
    await waitFor(() => expect(app.preview()).toBe('Workbench'), { timeout: 5000 });
    const { queueLibraryWrite } = await import('@/core/store/libraryWrites');
    const write = Promise.withResolvers<undefined>();
    void queueLibraryWrite(() => write.promise);
    await press(buttons);
    await go('/designer');
    write.resolve(undefined);
    await waitFor(() => expect(app.preview()).toBeUndefined(), { timeout: 5000 });
    expect(window.location.pathname).toBe('/designer');

    const id = app.openId();
    await act(async () => window.history.back());
    await waitFor(() => expect(window.location.pathname).toContain(`/l/${id}/`));
    await settle();
    expect(app.preview()).toBeUndefined();
    expect(app.openId()).toBe(id);
    expect(fetchShare).toHaveBeenCalledTimes(1);
  },
  30_000
);

it('keeps a share link in the address when the save before it fails, so that a reload tries again', async () => {
  const app = await leaveBeforeImporterLoads(`/l/${SHARE_ID}/workbench`);
  const db = await import('@/core/storage/backends/indexedDB');
  const save = vi.spyOn(db, 'saveLayoutAndIndex').mockRejectedValue(new Error('refused'));
  await app.edit();
  await go('/');
  await waitFor(() => expect(app.toasts().join()).toMatch(/shared layout/i), { timeout: 5000 });
  save.mockRestore();
  expect(app.preview()).toBeUndefined();
  expect(window.location.pathname).toBe(`/l/${SHARE_ID}/workbench`);
}, 30_000);

it.each([`/l/${SHARE_ID}/workbench`, `/${SHARE_HASH}`])(
  'asks before a late link takes the place of an edited preview',
  async (address) => {
    const app = await leaveBeforeImporterLoads(address);
    await app.openEditedPreview();
    await go('/');
    await waitFor(() => expect(app.isAsked()).toBe(true), { timeout: 5000 });
    await app.mayLeave(false);
    expect(app.openName()).toBe('Other, edited');
    expect(window.location.pathname).not.toContain(SHARE_ID);

    await go('/designer');
    await go('/');
    expect(app.isAsked()).toBe(false);
  },
  30_000
);

it('opens a late link when the person gives up the edits of the open preview', async () => {
  const app = await leaveBeforeImporterLoads(`/l/${SHARE_ID}/workbench`);
  await app.openEditedPreview();
  await go('/');
  await waitFor(() => expect(app.isAsked()).toBe(true), { timeout: 5000 });
  await app.mayLeave(true);
  await waitFor(() => expect(app.openName()).toBe('Workbench'), { timeout: 5000 });
  expect(window.location.pathname).toBe(`/l/${SHARE_ID}/workbench`);
}, 30_000);

it('asks again about an edit that comes in while the designs of a late share are stored', async () => {
  const linkedDesigns = [{ id: 'owner-design', name: 'Tray', params: {} }];
  const share = { layout: shared, linkedDesigns, metadata: { permission: 'view' } };
  fetchShare.mockResolvedValue(ok(share));
  const app = await leaveBeforeImporterLoads(`/l/${SHARE_ID}/workbench`);
  const port = await import('@/core/storage/designStorePort');
  vi.spyOn(port, 'canStoreDesigns').mockResolvedValue(ok(undefined));
  const service = await import('@/core/storage/ShareService');
  type Restored = Awaited<ReturnType<typeof service.restoreSharedDesigns>>;
  const stored = Promise.withResolvers<Restored>();
  const restore = vi.spyOn(service, 'restoreSharedDesigns').mockReturnValue(stored.promise);
  await app.openEditedPreview();
  await go('/');
  await waitFor(() => expect(app.isAsked()).toBe(true), { timeout: 5000 });
  await app.mayLeave(true);
  await waitFor(() => expect(restore).toHaveBeenCalled(), { timeout: 5000 });
  await app.renamePreview('Other, edited again');
  await act(async () => stored.resolve({ layout: shared, designIds: {} }));
  await waitFor(() => expect(app.isAsked()).toBe(true), { timeout: 5000 });
  expect(app.openName()).toBe('Other, edited again');
  await app.mayLeave(true);
  await waitFor(() => expect(app.openName()).toBe('Workbench'), { timeout: 5000 });
}, 30_000);

it('names the share after a layout switch that was ahead of it in the queue', async () => {
  const app = await leaveBeforeImporterLoads(`/l/${SHARE_ID}/workbench`);
  const { queueLibraryWrite } = await import('@/core/store/libraryWrites');
  const { setLayoutURL } = await import('@/shared/utils/url');
  const load = Promise.withResolvers<undefined>();
  void queueLibraryWrite(async () => {
    await load.promise;
    setLayoutURL('Zz1234567890', 'Mine');
  });
  await go('/');
  await waitFor(() => expect(window.location.pathname).toContain(SHARE_ID), { timeout: 5000 });
  load.resolve(undefined);
  await waitFor(() => expect(app.preview()).toBe('Workbench'), { timeout: 5000 });
  expect(window.location.pathname).toBe(`/l/${SHARE_ID}/workbench`);
}, 30_000);

const linkTo = (name: string) => `#share=${encodeLayoutForURL(createTestLayout({ name }))}`;

const paste = async (hash: string) => {
  await act(async () => {
    window.location.hash = hash;
  });
  await settle();
};

async function openFirstLink() {
  const app = await openApp(`/${linkTo('First')}`);
  await waitFor(() => expect(app.preview()).toBe('First'), { timeout: 5000 });
  await settle();
  return app;
}

it('opens a second copied link in the place of the open preview', async () => {
  const app = await openFirstLink();
  await paste(linkTo('Second'));
  expect(app.preview()).toBe('Second');
  expect(app.openName()).toBe('Second');
  expect(window.location.hash).toBe('');
  expect(app.toasts()).toEqual([]);
}, 30_000);

it.each([
  ['save', SAVE, ['First (imported)']],
  ['discard', DISCARD, []],
])(
  'keeps the second link open after a %s of the first one while the storage was slow',
  async (_name, buttons, stored) => {
    const app = await openFirstLink();
    const { queueLibraryWrite } = await import('@/core/store/libraryWrites');
    const { useLibraryStore } = await import('@/core/store/library');
    const names = () => useLibraryStore.getState().library.entries.map(({ name }) => name);
    const before = names();
    const write = Promise.withResolvers<undefined>();
    void queueLibraryWrite(() => write.promise);
    await paste(linkTo('Second'));
    expect(app.preview()).toBe('First');
    await press(buttons);
    write.resolve(undefined);
    await waitFor(() => expect(app.preview()).toBe('Second'), { timeout: 5000 });
    await settle();
    expect(app.preview()).toBe('Second');
    expect(app.openName()).toBe('Second');
    expect(names()).toEqual([...before, ...stored]);
  },
  30_000
);

it('keeps the saved layout on a reload when the same link was pasted again before the save', async () => {
  const app = await openFirstLink();
  await paste(linkTo('First'));
  expect(app.preview()).toBe('First');
  await press(SAVE);
  await waitFor(() => expect(app.preview()).toBeUndefined(), { timeout: 5000 });
  await settle();
  const id = app.openId();
  expect(window.location.hash).toBe('');
  expect(window.location.pathname).toBe(`/l/${id}/first-imported`);

  cleanup();
  const reloaded = await loadApp();
  await settle();
  expect(reloaded.preview()).toBeUndefined();
  expect(reloaded.openId()).toBe(id);
  expect(reloaded.openName()).toBe('First (imported)');
}, 30_000);

it.each([
  [false, 'First, edited'],
  [true, 'Second'],
])(
  'asks before a second link takes the place of an edited preview (leave: %s)',
  async (leave, openName) => {
    const app = await openFirstLink();
    await app.renamePreview('First, edited');
    await paste(linkTo('Second'));
    expect(app.isAsked()).toBe(true);
    await app.mayLeave(leave);
    await settle();
    expect(app.openName()).toBe(openName);
    expect(window.location.hash).toBe('');
  },
  30_000
);

it('says that a second link is damaged, and keeps the open preview', async () => {
  const app = await openFirstLink();
  await paste('#share=@@@');
  expect(app.toasts().join()).toMatch(/damaged/);
  expect(app.preview()).toBe('First');
  expect(window.location.hash).toBe('');
}, 30_000);

it('closes the question about a link when a damaged link comes after it', async () => {
  const app = await openFirstLink();
  await app.renamePreview('First, edited');
  await paste(linkTo('Second'));
  expect(app.isAsked()).toBe(true);
  await paste('#share=@@@');
  expect(app.isAsked()).toBe(false);
  expect(app.toasts().join()).toMatch(/damaged/);
  expect(app.openName()).toBe('First, edited');
}, 30_000);

it('closes the discard question of the first preview when a second link opens', async () => {
  const app = await openFirstLink();
  await press([/^discard$/i]);
  expect(screen.queryAllByRole('button', { name: /^discard$/i })).toHaveLength(2);
  await paste(linkTo('Second'));
  expect(app.preview()).toBe('Second');
  expect(screen.queryAllByRole('button', { name: /^discard$/i })).toHaveLength(1);
}, 30_000);

it('opens the later link when the earlier one arrives after it', async () => {
  const plan = Promise.withResolvers<object>();
  const importPlanLink = vi.fn(() => plan.promise);
  vi.doMock('@/core/storage/planLinkImport', () => ({ importPlanLink }));
  const app = await openFirstLink();
  await paste('#plan=v4.slow');
  await waitFor(() => expect(importPlanLink).toHaveBeenCalled(), { timeout: 5000 });
  await paste(linkTo('Second'));
  await act(async () =>
    plan.resolve({ layout: createTestLayout({ name: 'Slow plan' }), errors: [] })
  );
  await settle();
  expect(app.preview()).toBe('Second');
}, 30_000);

const goBack = async () => {
  await act(async () => window.history.back());
  await settle();
};

const reload = () => {
  cleanup();
  return loadApp();
};

const SHARE_PATH = `/l/${SHARE_ID}/workbench`;

it.each([
  [400, SHARE_PATH],
  [1280, SHARE_PATH],
  [400, `/${SHARE_HASH}`],
  [1280, `/${SHARE_HASH}`],
])(
  'opens a link on Back after a reload on another page (width %i, %s)',
  async (width, address) => {
    vi.stubGlobal('innerWidth', width);
    await openApp(address);
    await go('/designer');
    const app = await reload();
    await settle();
    expect(app.preview()).toBeUndefined();
    await goBack();
    await waitFor(() => expect(app.preview()).toBe('Workbench'), { timeout: 5000 });
    expect(app.openName()).toBe('Workbench');
    expect(app.toasts()).toEqual([]);
  },
  30_000
);

it.each([400, 1280])(
  'opens a share again that was open before the reload on another page (width %i)',
  async (width) => {
    vi.stubGlobal('innerWidth', width);
    await openCloudShare();
    await go('/designer');
    const app = await reload();
    await goBack();
    await waitFor(() => expect(app.preview()).toBe('Workbench'), { timeout: 5000 });
    expect(window.location.pathname).toBe(SHARE_PATH);
  },
  30_000
);

it.each([
  ['save', SAVE, SHARE_PATH, true],
  ['discard', DISCARD, SHARE_PATH, true],
  ['save', SAVE, `/${SHARE_HASH}`, true],
  ['discard', DISCARD, `/${SHARE_HASH}`, true],
  ['discard', DISCARD, `/${SHARE_HASH}`, false],
])(
  'does not open a link again on Back after a %s (%s, %s, reload: %s)',
  async (_name, buttons, address, withReload) => {
    const app = await leaveBeforeImporterLoads(address);
    await go('/');
    await waitFor(() => expect(app.preview()).toBe('Workbench'), { timeout: 5000 });
    await press(buttons);
    await waitFor(() => expect(app.preview()).toBeUndefined(), { timeout: 5000 });
    await settle();
    const id = app.openId();
    await goBack();
    expect(window.location.pathname).toBe('/designer');

    const visit = withReload ? await reload() : app;
    await goBack();
    await waitFor(() => expect(window.location.pathname).toContain(`/l/${id}/`));
    expect(window.location.hash).toBe('');
    expect(visit.preview()).toBeUndefined();
    expect(visit.openId()).toBe(id);
  },
  30_000
);

it.each([false, true])(
  'does not open an own layout as a share on Back when another tab deleted it (reload: %s)',
  async (withReload) => {
    const { otherId: id } = await storeTwoLayouts();
    window.history.replaceState(null, '', '/');
    const app = await loadApp();
    await settle();
    expect(window.location.pathname).toContain(`/l/${id}/`);
    await go('/designer');
    const visit = withReload ? await reload() : app;
    await settle();
    await deleteInOtherTab(id);
    await goBack();
    expect(window.location.pathname).not.toBe('/designer');
    expect(fetchShare).not.toHaveBeenCalled();
    expect(visit.preview()).toBeUndefined();
  },
  30_000
);

it('keeps a discarded link closed when the person jumps back to it from the planner', async () => {
  const app = await leaveBeforeImporterLoads(`/${SHARE_HASH}`);
  await go('/');
  await waitFor(() => expect(app.preview()).toBe('Workbench'), { timeout: 5000 });
  await press(DISCARD);
  await waitFor(() => expect(app.preview()).toBeUndefined(), { timeout: 5000 });
  await settle();
  const id = app.openId();
  expect(window.location.pathname).toContain(`/l/${id}/`);
  await act(async () => window.history.go(-2));
  await settle();
  expect(app.preview()).toBeUndefined();
  expect(window.location.hash).toBe('');
  expect(window.location.pathname).toContain(`/l/${id}/`);
}, 30_000);

it('keeps a discarded link closed on a jump back to the same path, and opens it when pasted', async () => {
  const app = await leaveBeforeImporterLoads(`/${SHARE_HASH}`);
  await go('/');
  await waitFor(() => expect(app.preview()).toBe('Workbench'), { timeout: 5000 });
  await press(DISCARD);
  await waitFor(() => expect(app.preview()).toBeUndefined(), { timeout: 5000 });
  await settle();
  await go('/');
  expect(window.location.pathname).toBe('/');
  await act(async () => window.history.go(-3));
  await settle();
  expect(app.preview()).toBeUndefined();
  expect(window.location.hash).toBe('');
  await paste(SHARE_HASH);
  expect(app.preview()).toBe('Workbench');
}, 30_000);

it('opens a discarded share when the person opens its link again', async () => {
  const app = await openCloudShare();
  await press(DISCARD);
  await waitFor(() => expect(app.preview()).toBeUndefined(), { timeout: 5000 });
  cleanup();
  window.history.pushState(null, '', SHARE_PATH);
  const again = await loadApp();
  await waitFor(() => expect(again.preview()).toBe('Workbench'), { timeout: 5000 });
  await go('/designer');
  const back = await reload();
  await goBack();
  await waitFor(() => expect(back.preview()).toBe('Workbench'), { timeout: 5000 });
}, 30_000);

it('does not fetch a share that the person left after Back found it open', async () => {
  await openCloudShare();
  await go('/designer');
  const app = await reload();
  const { useSharedPreviewStore } = await import('@/core/store/sharedPreview');
  fetchShare.mockClear();
  act(() =>
    useSharedPreviewStore
      .getState()
      .setSharedLayoutPreview(shared, 'Workbench', 'Ann', SHARE_ID, 'view')
  );
  await goBack();
  window.history.replaceState(null, '', '/');
  await app.closePreview();
  await settle();
  expect(app.preview()).toBeUndefined();
  expect(fetchShare).not.toHaveBeenCalled();
}, 30_000);

async function openCloudShare() {
  const app = await openApp(`/l/${SHARE_ID}/workbench`);
  await waitFor(() => expect(app.preview()).toBe('Workbench'), { timeout: 5000 });
  await settle();
  return app;
}

it('keeps the address of an open cloud share when a damaged link comes after it', async () => {
  const app = await openCloudShare();
  await paste('#share=@@@');
  expect(app.toasts().join()).toMatch(/damaged/);
  expect(app.preview()).toBe('Workbench');
  expect(window.location.hash).toBe('');
  expect(window.location.pathname).toBe(`/l/${SHARE_ID}/workbench`);
}, 30_000);

it('keeps the address of an edited cloud share when the person keeps viewing it', async () => {
  const app = await openCloudShare();
  await app.renamePreview('Workbench, edited');
  await paste(linkTo('Second'));
  expect(app.isAsked()).toBe(true);
  await app.mayLeave(false);
  await settle();
  expect(app.openName()).toBe('Workbench, edited');
  expect(window.location.hash).toBe('');
  expect(window.location.pathname).toBe(`/l/${SHARE_ID}/workbench`);
}, 30_000);

it('does not open a pasted link when the person goes Back while it loads', async () => {
  const plan = Promise.withResolvers<object>();
  const importPlanLink = vi.fn(() => plan.promise);
  vi.doMock('@/core/storage/planLinkImport', () => ({ importPlanLink }));
  const app = await openFirstLink();
  await paste('#plan=v4.slow');
  await waitFor(() => expect(importPlanLink).toHaveBeenCalled(), { timeout: 5000 });
  await goBack();
  expect(window.location.hash).toBe('');
  await act(async () =>
    plan.resolve({ layout: createTestLayout({ name: 'Slow plan' }), errors: [] })
  );
  await settle();
  expect(app.preview()).toBe('First');
}, 30_000);

it('closes the question about a pasted link when the person goes Back', async () => {
  const app = await openFirstLink();
  await app.renamePreview('First, edited');
  await paste(linkTo('Second'));
  expect(app.isAsked()).toBe(true);
  await goBack();
  expect(app.isAsked()).toBe(false);
  expect(app.openName()).toBe('First, edited');
}, 30_000);

it.each([
  ['a pasted link that opened', linkTo('Second'), 'Second', '/'],
  ['the cloud share after a damaged link', '#share=@@@', 'Workbench', `/l/${SHARE_ID}/workbench`],
])(
  'shows %s when the cloud share arrives late',
  async (_name, hash, preview, address) => {
    const answer = Promise.withResolvers<object>();
    fetchShare.mockReturnValue(answer.promise);
    const app = await openApp(`/l/${SHARE_ID}/workbench`);
    await waitFor(() => expect(fetchShare).toHaveBeenCalled(), { timeout: 5000 });
    await paste(hash);
    await act(async () =>
      answer.resolve(ok({ layout: shared, metadata: { authorName: 'Ann', permission: 'view' } }))
    );
    await settle();
    expect(app.preview()).toBe(preview);
    expect(window.location.pathname).toBe(address);
    expect(window.location.hash).toBe('');
  },
  30_000
);

it('stops the reload for a newer link when another link takes its place', async () => {
  const importPlanLink = async () => ({ layout: null, errors: [], problem: 'newer-version' });
  vi.doMock('@/core/storage/planLinkImport', () => ({ importPlanLink }));
  const app = await openFirstLink();
  await paste('#plan=v99.abc');
  await waitFor(() => expect(recoverStaleBundle).toHaveBeenCalled(), { timeout: 5000 });
  const { isWanted } = recoverStaleBundle.mock.calls[0][1] as { isWanted: () => boolean };
  expect(isWanted()).toBe(true);
  await paste(linkTo('Second'));
  expect(app.preview()).toBe('Second');
  expect(isWanted()).toBe(false);
}, 30_000);

it('tells the reader of a layout link when another link takes its place', async () => {
  const importLayoutLink = vi.fn(
    (_link: string, _isWanted: () => boolean) => new Promise(() => {})
  );
  vi.doMock('@/core/storage/layoutLinkImport', () => ({ importLayoutLink }));
  await openFirstLink();
  await paste('#layout=v1.slow');
  await waitFor(() => expect(importLayoutLink).toHaveBeenCalled(), { timeout: 5000 });
  const isWanted = importLayoutLink.mock.calls[0][1];
  expect(isWanted()).toBe(true);
  await paste(linkTo('Second'));
  expect(isWanted()).toBe(false);
}, 30_000);

it('says that a link needs a newer app when a reload would lose the link', async () => {
  const app = await openApp('/designer#plan=v99.abc');
  await go('/');
  await waitFor(() => expect(app.toasts().join()).toMatch(/newer version/), { timeout: 5000 });
  expect(recoverStaleBundle).not.toHaveBeenCalled();
}, 30_000);

it('keeps the address of another page when a link does not open there', async () => {
  const link = Promise.withResolvers<object>();
  const importPlanLink = vi.fn(() => link.promise);
  vi.doMock('@/core/storage/planLinkImport', () => ({ importPlanLink }));
  const app = await openApp('/#plan=v4.bad');
  await waitFor(() => expect(importPlanLink).toHaveBeenCalled(), { timeout: 5000 });
  await go('/designer');
  await act(async () => link.resolve({ layout: null, errors: ['bad'], problem: 'malformed' }));
  vi.doUnmock('@/core/storage/planLinkImport');
  expect(app.toasts().join()).toMatch(/damaged/);
  expect(window.location.pathname).toBe('/designer');
}, 30_000);
