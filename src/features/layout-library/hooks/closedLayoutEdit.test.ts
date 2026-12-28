import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createDefaultLayout, SHARED_PREVIEW_ID } from '@/core/constants';
import { createLayoutEntry, loadLayoutAsync } from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { useAutoSave } from '@/shared/hooks/useAutoSave';
import { saveEdits } from '@/shared/pwa/saveBeforeReload';
import { layoutCommands } from '@/test/layoutCommands';
import { expectOk, resetAllStores } from '@/test/testUtils';

const named = (name: string): Layout => ({ ...createDefaultLayout(), name });
const openPreview = (): void =>
  useLayoutStore.getState().importLayout(named('Shared'), SHARED_PREVIEW_ID, 'init');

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

  it('is stored when storage refused the first save and a preview opened', async () => {
    renderHook(() => useAutoSave());
    act(() => layoutCommands.setName('Edited here'));
    vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValueOnce(
      new DOMException('full', 'QuotaExceededError')
    );
    await act(async () => {
      await saveEdits();
    });
    act(openPreview);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await saveEdits();
    });
    expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
  });

  it('is stored when a preview opened while storage refused the save', async () => {
    renderHook(() => useAutoSave());
    act(() => layoutCommands.setName('Edited here'));
    vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockImplementationOnce(() => {
      openPreview();
      return Promise.reject(new DOMException('full', 'QuotaExceededError'));
    });
    await act(async () => {
      await saveEdits();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await saveEdits();
    });
    expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
  });

  it('stores the edit of the next open layout after the closed one', async () => {
    renderHook(() => useAutoSave());
    act(() => layoutCommands.setName('Edited here'));
    vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValueOnce(
      new DOMException('full', 'QuotaExceededError')
    );
    await act(async () => {
      await saveEdits();
    });
    const desk = await loadLayoutAsync(other);
    if (!desk) throw new Error('not stored');
    act(() => useLayoutStore.getState().importLayout(desk, other, 'init'));
    act(() => layoutCommands.setName('Desk edited'));
    await act(async () => {
      await saveEdits();
    });
    expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
    expect((await loadLayoutAsync(other))?.name).toBe('Desk edited');
  });
});
