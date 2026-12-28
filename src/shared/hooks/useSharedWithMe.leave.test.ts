import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { fetchShare } from '@/core/api/share';
import { ok } from '@/core/result';
import {
  createLayoutEntry,
  deleteLayoutWithEntry,
  initializeLayoutLibrary,
  loadLayoutAsync,
} from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useSharedWithMeStore } from '@/core/store/sharedWithMe';
import { useToastStore } from '@/core/store/toast';
import type { SharedWithMeEntry } from '@/core/types';
import { useAutoSave } from '@/shared/hooks/useAutoSave';
import { queueCatchUp } from '@/shared/hooks/openLayoutCatchUp';
import { useSharedWithMe } from '@/shared/hooks/useSharedWithMe';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';

vi.mock('@/core/api/share', () => ({ fetchShare: vi.fn() }));

beforeEach(async () => {
  resetAllStores();
  localStorage.clear();
  await indexedDb.clearAllData();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function listSharedLayout(): SharedWithMeEntry {
  vi.mocked(fetchShare).mockResolvedValue(
    ok({
      layout: createTestLayout({ name: 'Shared' }),
      metadata: { authorName: 'Ann', permission: 'view' },
    } as never)
  );
  useSharedWithMeStore.getState().init([]);
  useSharedWithMeStore
    .getState()
    .add({ sourceShareId: 'AbCdEf123456', name: 'Shared', permission: 'view' } as never);
  return useSharedWithMeStore.getState().entries[0];
}

it('stores an edit from just before a shared layout opens from the list', async () => {
  const { library, activeLayout } = await initializeLayoutLibrary();
  const own = library.activeLayoutId;
  useLibraryStore.getState().initLibrary(library);
  const { importLayout } = useLayoutStore.getState();
  importLayout(activeLayout, own, 'init');
  const entry = listSharedLayout();
  const { result } = renderHook(() => {
    useAutoSave();
    return useSharedWithMe();
  });

  await act(async () => importLayout({ ...activeLayout, name: 'Edited' }, own, 'local'));
  await act(async () => void (await result.current.openSharedLayout(entry)));
  expect(useLayoutStore.getState().layout.name).toBe('Shared');
  await act(async () => void (await new Promise((r) => setTimeout(r, 4000))));

  expect((await loadLayoutAsync(own))?.name).toBe('Edited');
}, 20_000);

it('opens a shared layout when another tab deleted the edited layout', async () => {
  const { library: first, activeLayout } = await initializeLayoutLibrary();
  const own = first.activeLayoutId;
  const { library } = expectOk(await createLayoutEntry(createTestLayout(), first));
  useLibraryStore.getState().initLibrary(library);
  const { importLayout } = useLayoutStore.getState();
  importLayout(activeLayout, own, 'init');
  const entry = listSharedLayout();
  const { result } = renderHook(() => useSharedWithMe());

  expectOk(await deleteLayoutWithEntry(own, library));
  await act(async () => void (await queueCatchUp()));
  await act(async () => importLayout({ ...activeLayout, name: 'Edited' }, own, 'local'));
  await act(async () => void (await result.current.openSharedLayout(entry)));

  expect(useLayoutStore.getState().layout.name).toBe('Shared');
});

it('keeps the edited layout open and the list entry as it is when the save fails', async () => {
  const { library, activeLayout } = await initializeLayoutLibrary();
  const own = library.activeLayoutId;
  useLibraryStore.getState().initLibrary(library);
  const { importLayout } = useLayoutStore.getState();
  importLayout({ ...activeLayout, name: 'Edited' }, own, 'local');
  const entry = listSharedLayout();
  const { result } = renderHook(() => useSharedWithMe());
  vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValueOnce(
    new DOMException('full', 'QuotaExceededError')
  );

  let opened: boolean | undefined;
  await act(async () => {
    opened = await result.current.openSharedLayout(entry);
  });

  expect(opened).toBe(false);
  expect(useLayoutStore.getState().layout.name).toBe('Edited');
  expect(useSharedWithMeStore.getState().entries[0]).toEqual(entry);
  expect(useToastStore.getState().toasts).toHaveLength(1);
});
