import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createDefaultLayout, SHARED_PREVIEW_ID } from '@/core/constants';
import {
  createLayoutEntry,
  deleteLayoutWithEntry,
  loadLayoutAsync,
  loadLibraryAsync,
  loadSnapshots,
  renameLayoutEntry,
  restoreSnapshot,
  saveLayoutWithMetadata,
  saveLibraryOverStored,
} from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import {
  noteStoredCopy,
  queueLibraryWrite,
  saveOpenLayout,
  useLayoutStore,
  useLibraryStore,
  useToastStore,
} from '@/core/store';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { useAutoSave } from '@/shared/hooks/useAutoSave';
import { useCrossTabSync } from '@/shared/hooks/useCrossTabSync';
import { queueCatchUp } from '@/shared/hooks/openLayoutCatchUp';
import { saveEdits } from '@/shared/pwa/saveBeforeReload';
import { layoutCommands } from '@/test/layoutCommands';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { useLayoutRouting } from '@/features/layout-library/hooks/useLayoutRouting';

const named = (name: string): Layout => ({ ...createDefaultLayout(), name });

const press = (id: LayoutId): void => {
  window.history.replaceState({ layoutId: id }, '', `/l/${id}/pressed`);
  window.dispatchEvent(new PopStateEvent('popstate', { state: { layoutId: id } }));
};

/** Runs `other` once, just before the next save of a layout reaches storage. */
function beforeNextSave(other: () => Promise<void> | void): void {
  const save = indexedDb.saveLayoutAndIndex;
  const spy = vi.spyOn(indexedDb, 'saveLayoutAndIndex');
  spy.mockImplementationOnce(async (...args) => {
    await other();
    return save(...args);
  });
}

async function keptNames(id: LayoutId): Promise<(string | undefined)[]> {
  const snapshots = await loadSnapshots(id);
  const copies = await Promise.all(snapshots.map((snapshot) => restoreSnapshot(snapshot.id)));
  return copies.map((layout) => layout?.name);
}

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
    noteStoredCopy(open, useLayoutStore.getState().layout);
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

  it('opens the other layout and keeps the edit in the version history when another tab saved the layout', async () => {
    renderHook(() => useCrossTabSync());
    renderHook(() => useLayoutRouting());
    act(() => layoutCommands.setName('Edited here'));
    const stored = await loadLibraryAsync();
    if (!stored) throw new Error('not stored');
    expectOk(await saveLayoutWithMetadata(open, named('Other tab'), stored));
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { layoutId: other } }));
      await vi.waitFor(() => expect(useLayoutStore.getState().activeLayoutId).toBe(other));
    });
    await vi.waitFor(async () => expect(await keptNames(open)).toContain('Edited here'));
    expect((await loadLayoutAsync(open))?.name).toBe('Other tab');
  });

  it('is stored when another tab renamed the layout just before the press', async () => {
    renderHook(() => useCrossTabSync());
    renderHook(() => useLayoutRouting());
    act(() => layoutCommands.setName('Edited here'));
    const stored = await loadLibraryAsync();
    if (!stored) throw new Error('not stored');
    expectOk(await renameLayoutEntry(open, 'Other name', stored));
    await act(async () => {
      press(other);
      await vi.waitFor(() => expect(useLayoutStore.getState().activeLayoutId).toBe(other));
    });
    expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
  });

  it('opens the other layout and stores the edit when another tab deleted the edited layout', async () => {
    renderHook(() => useCrossTabSync());
    renderHook(() => useLayoutRouting());
    const stored = await loadLibraryAsync();
    if (!stored) throw new Error('not stored');
    expectOk(await deleteLayoutWithEntry(open, stored));
    await act(async () => {
      await queueCatchUp();
    });
    act(() => layoutCommands.setName('Edited here'));
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { layoutId: other } }));
      await vi.waitFor(() => expect(useLayoutStore.getState().activeLayoutId).toBe(other));
    });
    expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
    expect(useLibraryStore.getState().getEntry(open)?.name).toBe('Edited here');
  });

  it('keeps the edited layout open when its save fails', async () => {
    vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValue(
      new DOMException('full', 'QuotaExceededError')
    );
    const push = vi.spyOn(window.history, 'pushState');
    renderHook(() => useLayoutRouting());
    act(() => layoutCommands.setName('Edited here'));
    window.history.replaceState({ layoutId: other }, '', `/l/${other}/desk`);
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
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({ layoutId: open }),
      '',
      expect.stringContaining(open)
    );
  });

  it('shows the copy of another tab when that tab saves the other layout during the switch', async () => {
    renderHook(() => useCrossTabSync());
    renderHook(() => useLayoutRouting());
    act(() => layoutCommands.setName('Edited here'));
    beforeNextSave(async () => {
      const stored = await loadLibraryAsync();
      if (!stored) throw new Error('not stored');
      expectOk(await saveLayoutWithMetadata(other, named('Other tab'), stored));
    });
    await act(async () => {
      press(other);
      await vi.waitFor(() => expect(useLayoutStore.getState().activeLayoutId).toBe(other));
      await queueCatchUp();
    });
    expect(useLayoutStore.getState().layout.name).toBe('Other tab');
  });

  it('saves edits of the layout it opens when another tab took its entry out during the switch', async () => {
    renderHook(() => useLayoutRouting());
    act(() => layoutCommands.setName('Edited here'));
    beforeNextSave(async () => {
      const stored = await loadLibraryAsync();
      if (!stored) throw new Error('not stored');
      const left = stored.entries.filter(({ id }) => id !== other);
      expectOk(await saveLibraryOverStored(stored, (now) => ({ ...now, entries: left })));
    });
    await act(async () => {
      press(other);
      await vi.waitFor(() => expect(useLayoutStore.getState().activeLayoutId).toBe(other));
      layoutCommands.setName('Edited after');
      expectOk(await saveOpenLayout());
    });
    expect((await loadLayoutAsync(other))?.name).toBe('Edited after');
  });

  it('stays on the layout that the last press asks for', async () => {
    renderHook(() => useLayoutRouting());
    act(() => layoutCommands.setName('Edited here'));
    beforeNextSave(() => press(open));
    await act(async () => {
      press(other);
      await queueLibraryWrite(() => undefined);
    });
    expect(useLayoutStore.getState().activeLayoutId).toBe(open);
    expect(window.location.pathname).toContain(open);
    expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('closes a shared layout that opened while the press waited', async () => {
    renderHook(() => useLayoutRouting());
    await act(async () => {
      const shared = queueLibraryWrite(async () => {
        await loadLibraryAsync();
        useLayoutStore.getState().importLayout(named('Shared'), SHARED_PREVIEW_ID, 'init');
        useSharedPreviewStore
          .getState()
          .setSharedLayoutPreview(named('Shared'), 'Shared', undefined, 'AbCdEf123456', 'view');
      });
      press(other);
      await shared;
      await vi.waitFor(() => expect(useLayoutStore.getState().activeLayoutId).toBe(other));
    });
    expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
  });
});
