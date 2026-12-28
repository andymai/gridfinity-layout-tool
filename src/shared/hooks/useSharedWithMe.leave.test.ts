import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { fetchShare } from '@/core/api/share';
import { ok } from '@/core/result';
import { initializeLayoutLibrary, loadLayoutAsync } from '@/core/storage';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useSharedWithMeStore } from '@/core/store/sharedWithMe';
import { useAutoSave } from '@/shared/hooks/useAutoSave';
import { useSharedWithMe } from '@/shared/hooks/useSharedWithMe';
import { createTestLayout, resetAllStores } from '@/test/testUtils';

vi.mock('@/core/api/share', () => ({ fetchShare: vi.fn() }));

beforeEach(async () => {
  resetAllStores();
  localStorage.clear();
  await clearAllData();
});

afterEach(() => {
  vi.clearAllMocks();
});

it('stores an edit from just before a shared layout opens from the list', async () => {
  const { library, activeLayout } = await initializeLayoutLibrary();
  const own = library.activeLayoutId;
  useLibraryStore.getState().initLibrary(library);
  const { importLayout } = useLayoutStore.getState();
  importLayout(activeLayout, own, 'init');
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
  const entry = useSharedWithMeStore.getState().entries[0];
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
