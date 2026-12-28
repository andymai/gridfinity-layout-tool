import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createDefaultLayout } from '@/core/constants';
import {
  createLayoutEntry,
  deleteLayoutWithEntry,
  loadLayoutAsync,
  loadLibraryAsync,
  loadSnapshots,
  restoreSnapshot,
  saveLayoutWithMetadata,
} from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { useLayoutStore, useLibraryStore, useToastStore } from '@/core/store';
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

  it('opens the other layout when another tab deleted the edited layout', async () => {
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
});
