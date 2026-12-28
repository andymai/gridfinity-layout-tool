import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createDefaultLayout } from '@/core/constants';
import { createLayoutEntry, loadLayoutAsync } from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { useLayoutStore, useLibraryStore, useToastStore } from '@/core/store';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { useAutoSave } from '@/shared/hooks/useAutoSave';
import { saveEdits } from '@/shared/pwa/saveBeforeReload';
import { layoutCommands } from '@/test/layoutCommands';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { useLayoutRouting } from '@/features/layout-library/hooks/useLayoutRouting';

const named = (name: string): Layout => ({ ...createDefaultLayout(), name });

describe('an edit of a layout that closes', () => {
  let open: LayoutId;
  let other: LayoutId;

  beforeEach(async () => {
    resetAllStores();
    await indexedDb.clearAllData();
    let library: LayoutLibrary = {
      version: '1.0',
      activeLayoutId: toLayoutId(''),
      settings: {},
      entries: [],
    };
    const ids: LayoutId[] = [];
    for (const name of ['Drawer', 'Desk']) {
      const made = expectOk(
        await createLayoutEntry(named(name), library, { activate: ids.length === 0 })
      );
      library = made.library;
      ids.push(toLayoutId(made.layoutId));
    }
    [open, other] = ids;
    useLibraryStore.getState().initLibrary(library);
    const stored = await loadLayoutAsync(open);
    if (!stored) throw new Error('not stored');
    useLayoutStore.getState().importLayout(stored, open, 'init');
  });
  afterEach(() => vi.restoreAllMocks());

  it('is stored when the Back button opens another layout at once', async () => {
    renderHook(() => useAutoSave());
    renderHook(() => useLayoutRouting());
    act(() => layoutCommands.setName('Edited here'));
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { layoutId: other } }));
      await vi.waitFor(() => expect(useLayoutStore.getState().activeLayoutId).toBe(other));
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await saveEdits();
    });
    expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
  });

  it('does not save a layout that Back opened and nobody edited when Forward leaves it', async () => {
    const { result } = renderHook(() => useLayoutRouting());
    await act(async () => {
      expect(await result.current.navigateToLayout(other)).toBe(true);
    });
    const before = useLibraryStore.getState().getEntry(other)?.modifiedAt;
    await act(async () => {
      expect(await result.current.navigateToLayout(open)).toBe(true);
    });
    expect(useLibraryStore.getState().getEntry(other)?.modifiedAt).toBe(before);
  });

  it('keeps the edited layout open when its save fails', async () => {
    vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValue(
      new DOMException('full', 'QuotaExceededError')
    );
    renderHook(() => useLayoutRouting());
    act(() => layoutCommands.setName('Edited here'));
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { layoutId: other } }));
      await vi.waitFor(() =>
        expect(useToastStore.getState().toasts.map((toast) => toast.message)).toContain(
          'Failed to switch layout'
        )
      );
    });
    expect(useLayoutStore.getState().activeLayoutId).toBe(open);
    expect(useLayoutStore.getState().layout.name).toBe('Edited here');
  });
});
