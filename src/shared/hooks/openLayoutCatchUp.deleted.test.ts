import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  noteStoredCopy,
  saveOpenLayout,
  useLayoutConflictStore,
  useLayoutStore,
  useLibraryStore,
  useToastStore,
  writeLibrary,
} from '@/core/store';
import {
  createLayoutEntry,
  deleteLayoutToRestore,
  deleteLayoutWithEntry,
  loadLayoutAsync,
  loadLibraryAsync,
  restoreLayout,
  saveLayoutWithMetadata,
} from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { createDefaultLayout } from '@/core/constants';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { queueCatchUp, resolveLayoutConflict } from '@/shared/hooks/openLayoutCatchUp';
import { useAutoSave } from '@/shared/hooks/useAutoSave';
import { useCrossTabSync } from '@/shared/hooks/useCrossTabSync';
import { useLayoutSwitcher } from '@/shared/hooks/useLayoutSwitcher';
import { saveEdits } from '@/shared/pwa/saveBeforeReload';
import { layoutCommands } from '@/test/layoutCommands';
import { expectOk, resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/analytics/useMLTracking', () => ({
  mlTracking: {
    trackSnapshot: vi.fn(),
    trackQuality: vi.fn(),
    trackSession: vi.fn(),
    recordAction: vi.fn(),
    trackUndoOp: vi.fn(),
  },
}));

const DELETED =
  '"Beta" was deleted in another window. Any change you make to it here puts it back in the list.';

const KEPT =
  '"Beta edited" was deleted in another window. It stays in the list because you changed it here.';

const named = (name: string): Layout => ({ ...createDefaultLayout(), name });

async function storedLibrary(): Promise<LayoutLibrary> {
  const library = await loadLibraryAsync();
  if (!library) throw new Error('nothing is stored');
  return library;
}

async function storedNames(): Promise<string[]> {
  return (await storedLibrary()).entries.map(({ name }) => name).sort();
}

const listedNames = (): string[] =>
  useLibraryStore
    .getState()
    .library.entries.map(({ name }) => name)
    .sort();

const messages = (): string[] => useToastStore.getState().toasts.map(({ message }) => message);

describe('the open layout after another tab deletes it', () => {
  let alpha: LayoutId;
  let beta: LayoutId;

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
    for (const name of ['Alpha', 'Beta', 'Gamma']) {
      const made = expectOk(
        await createLayoutEntry(named(name), library, { activate: name === 'Beta' })
      );
      library = made.library;
      ids.push(toLayoutId(made.layoutId));
    }
    [alpha, beta] = ids;
    useLibraryStore.getState().initLibrary(library);
    const stored = await loadLayoutAsync(beta);
    if (!stored) throw new Error('not stored');
    useLayoutStore.getState().importLayout(stored, beta, 'init');
    noteStoredCopy(beta, useLayoutStore.getState().layout);
  });

  afterEach(() => vi.restoreAllMocks());

  async function otherTabDeletes(): Promise<void> {
    expectOk(await deleteLayoutWithEntry(beta, await storedLibrary()));
    await queueCatchUp();
  }

  it('says so, and stays out of the list while nobody edits it', async () => {
    renderHook(() => useAutoSave());
    await act(async () => {
      await otherTabDeletes();
      await saveEdits();
      await queueCatchUp();
    });

    expect(messages()).toEqual([DELETED]);
    expect(useLayoutStore.getState().activeLayoutId).toBe(beta);
    expect(listedNames()).toEqual(['Alpha', 'Gamma']);
    expect(await storedNames()).toEqual(['Alpha', 'Gamma']);
  });

  it('comes back, and takes the message away, when the autosave stores a later edit', async () => {
    renderHook(() => useCrossTabSync());
    renderHook(() => useAutoSave());
    await act(async () => {
      await otherTabDeletes();
      layoutCommands.setName('Beta edited');
      await saveEdits();
    });

    expect((await loadLayoutAsync(beta))?.name).toBe('Beta edited');
    expect(await storedNames()).toEqual(['Alpha', 'Beta edited', 'Gamma']);
    expect(listedNames()).toEqual(['Alpha', 'Beta edited', 'Gamma']);
    await act(() => vi.waitFor(() => expect(messages()).toEqual([])));
  });

  it('comes back with an edit from before the delete', async () => {
    layoutCommands.setName('Beta edited');
    await otherTabDeletes();

    expect(messages()).toEqual([KEPT]);
    expectOk(await saveOpenLayout());
    await queueCatchUp();
    expect(messages()).toEqual([KEPT]);
    expect((await loadLayoutAsync(beta))?.name).toBe('Beta edited');
    expect(await storedNames()).toEqual(['Alpha', 'Beta edited', 'Gamma']);
  });

  async function deleteAfterUndoThenRedo(): Promise<void> {
    layoutCommands.setName('Beta edited');
    await saveEdits();
    expect((await loadLayoutAsync(beta))?.name).toBe('Beta edited');
    useHistoryStore.getState().undo();
    await otherTabDeletes();
    await queueCatchUp();
    expect(messages()).toContain(KEPT.replace('Beta edited', 'Beta'));
    useHistoryStore.getState().redo();
    expect(useLayoutStore.getState().layout.name).toBe('Beta edited');
  }

  it('is stored again by the autosave after a redo to the copy that the other tab deleted', async () => {
    renderHook(() => useAutoSave());
    await act(async () => {
      await deleteAfterUndoThenRedo();
      await saveEdits();
    });

    expect(await storedNames()).toEqual(['Alpha', 'Beta edited', 'Gamma']);
    expect((await loadLayoutAsync(beta))?.name).toBe('Beta edited');
  });

  it('asks before the tab closes after such a redo, until storage has the layout again', async () => {
    const unloadIsBlocked = (): boolean => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    renderHook(() => useAutoSave());
    await act(deleteAfterUndoThenRedo);
    expect(unloadIsBlocked()).toBe(true);

    const write = vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValue(new Error('full'));
    await act(async () => {
      expect(await saveEdits()).toBe(false);
    });
    expect(unloadIsBlocked()).toBe(true);

    write.mockRestore();
    await act(async () => {
      expect(await saveEdits()).toBe(true);
    });
    expect(unloadIsBlocked()).toBe(false);
    expect((await loadLayoutAsync(beta))?.name).toBe('Beta edited');
  });

  it('opens again with the redone name after a switch to another layout', async () => {
    renderHook(() => useAutoSave());
    const { result } = renderHook(() => useLayoutSwitcher());
    await act(async () => {
      await deleteAfterUndoThenRedo();
      expectOk(await result.current.switchLayout(alpha));
    });
    expect(useLayoutStore.getState().activeLayoutId).toBe(alpha);
    expect(listedNames()).toEqual(['Alpha', 'Beta edited', 'Gamma']);

    await act(async () => {
      expectOk(await result.current.switchLayout(beta));
    });
    expect(useLayoutStore.getState().activeLayoutId).toBe(beta);
    expect(useLayoutStore.getState().layout.name).toBe('Beta edited');
  });

  it('is stored again after a redo when the other tab deleted it during a conflict', async () => {
    layoutCommands.setName('Beta edited');
    expectOk(await saveOpenLayout());
    useHistoryStore.getState().undo();
    expectOk(await saveLayoutWithMetadata(beta, named('Theirs'), await storedLibrary()));
    expect(await queueCatchUp()).toBe('conflict');
    expectOk(await deleteLayoutWithEntry(beta, await storedLibrary()));
    expectOk(await resolveLayoutConflict('mine', 'Other copy'));
    useHistoryStore.getState().redo();
    expectOk(await saveOpenLayout());

    expect(await storedNames()).toEqual(['Alpha', 'Beta edited', 'Gamma']);
    expect((await loadLayoutAsync(beta))?.name).toBe('Beta edited');
  });

  it.each([
    ['with an edit', true, ['Alpha', 'Beta edited', 'Gamma', 'New']],
    ['without an edit', false, ['Alpha', 'Gamma', 'New']],
  ])('lets a new layout open %s', async (_, isEdited, names) => {
    const { result } = renderHook(() => useLayoutSwitcher());
    await act(async () => {
      await otherTabDeletes();
      if (isEdited) layoutCommands.setName('Beta edited');
      expectOk(await result.current.createNewLayout('New'));
    });

    expect(useLayoutStore.getState().layout.name).toBe('New');
    expect(await storedNames()).toEqual(names);
  });

  it('keeps an edit when another layout opens from the list, and takes the message away', async () => {
    renderHook(() => useCrossTabSync());
    const { result } = renderHook(() => useLayoutSwitcher());
    await act(async () => {
      await otherTabDeletes();
      layoutCommands.setName('Beta edited');
      expectOk(await result.current.switchLayout(alpha));
    });

    expect(useLayoutStore.getState().activeLayoutId).toBe(alpha);
    expect((await loadLayoutAsync(beta))?.name).toBe('Beta edited');
    expect(listedNames()).toEqual(['Alpha', 'Beta edited', 'Gamma']);
    expect(messages()).toEqual([]);
  });

  it('keeps an edit that lands while another layout opens', async () => {
    const { result } = renderHook(() => useLayoutSwitcher());
    await otherTabDeletes();
    const write = indexedDb.updateLibraryIndex;
    vi.spyOn(indexedDb, 'updateLibraryIndex').mockImplementationOnce(async (next) => {
      const written = await write(next);
      layoutCommands.setName('Late edit');
      return written;
    });
    await act(async () => {
      expectOk(await result.current.switchLayout(alpha));
    });

    expect(useLayoutStore.getState().activeLayoutId).toBe(alpha);
    expect((await loadLayoutAsync(beta))?.name).toBe('Late edit');
    expect(await storedNames()).toEqual(['Alpha', 'Gamma', 'Late edit']);
  });

  it('asks about an edit when the other tab restored the layout and changed it', async () => {
    const deleted = expectOk(await deleteLayoutToRestore(beta, await storedLibrary(), () => true));
    if (!deleted) throw new Error('not deleted');
    await queueCatchUp();
    const restored = expectOk(await restoreLayout(deleted.copy, deleted.library));
    expectOk(await saveLayoutWithMetadata(beta, named('Theirs'), restored));
    layoutCommands.setName('Mine');

    expect(await queueCatchUp()).toBe('conflict');
    expect(useLayoutConflictStore.getState().layoutId).toBe(beta);
    expect((await loadLayoutAsync(beta))?.name).toBe('Theirs');
  });

  it('stays gone, with no message, when this tab deletes it after an edit brought it back', async () => {
    await otherTabDeletes();
    layoutCommands.setName('Beta edited');
    expectOk(await saveOpenLayout());
    useToastStore.setState({ toasts: [] });
    layoutCommands.setName('Edited again');

    expectOk(await writeLibrary((library) => deleteLayoutWithEntry(beta, library)));
    await queueCatchUp();
    const { result } = renderHook(() => useLayoutSwitcher());
    await act(async () => {
      expectOk(await result.current.switchLayout(alpha));
    });

    expect(messages()).toEqual([]);
    expect(await storedNames()).toEqual(['Alpha', 'Gamma']);
  });
});
