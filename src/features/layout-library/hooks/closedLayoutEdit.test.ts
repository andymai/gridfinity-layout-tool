import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createDefaultLayout, SHARED_PREVIEW_ID } from '@/core/constants';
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
import {
  leaveOpenLayout,
  queueLibraryWrite,
  useLayoutConflictStore,
  useLayoutStore,
  useLibraryStore,
  useToastStore,
} from '@/core/store';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { useAutoSave } from '@/shared/hooks/useAutoSave';
import { useCrossTabSync } from '@/shared/hooks/useCrossTabSync';
import { layoutAdapter } from '@/core/sync/adapters/layoutAdapter';
import { LAYOUT_SCHEMA_VERSION } from '@/core/sync/payloadKey';
import { saveEdits } from '@/shared/pwa/saveBeforeReload';
import { layoutCommands } from '@/test/layoutCommands';
import { expectOk, resetAllStores } from '@/test/testUtils';

const named = (name: string): Layout => ({ ...createDefaultLayout(), name });
const openPreview = (): void =>
  useLayoutStore.getState().importLayout(named('Shared'), SHARED_PREVIEW_ID, 'init');
const full = (): DOMException => new DOMException('full', 'QuotaExceededError');
const saveLayoutAndIndex = indexedDb.saveLayoutAndIndex;

async function flush(): Promise<boolean> {
  let isStored = false;
  await act(async () => {
    isStored = await saveEdits();
  });
  return isStored;
}

function asksBeforeUnload(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

async function openStored(id: LayoutId): Promise<void> {
  await act(() =>
    queueLibraryWrite(async () => {
      const stored = await loadLayoutAsync(id);
      if (!stored) throw new Error('not stored');
      useLayoutStore.getState().importLayout(stored, id, 'init');
    })
  );
}

async function keptNames(id: LayoutId): Promise<(string | undefined)[]> {
  const snapshots = await loadSnapshots(id);
  const copies = await Promise.all(snapshots.map((snapshot) => restoreSnapshot(snapshot.id)));
  return [await loadLayoutAsync(id), ...copies].map((layout) => layout?.name);
}

/** Starts a save and stops it in storage until the returned function ends it. */
async function holdSave(end: 'lands' | 'fails'): Promise<() => Promise<void>> {
  const reached = Promise.withResolvers<undefined>();
  const gate = Promise.withResolvers<undefined>();
  vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockImplementationOnce(async (...args) => {
    reached.resolve(undefined);
    await gate.promise;
    if (end === 'fails') throw full();
    return saveLayoutAndIndex(...args);
  });
  const saving = saveEdits();
  await act(() => reached.promise);
  return async () => {
    await act(async () => {
      gate.resolve(undefined);
      await saving;
    });
  };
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

  it('is stored after storage refused it several times', async () => {
    renderHook(() => useAutoSave());
    act(() => layoutCommands.setName('Edited here'));
    vi.spyOn(indexedDb, 'saveLayoutAndIndex')
      .mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'))
      .mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'))
      .mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
    await act(async () => {
      await saveEdits();
    });
    act(openPreview);
    for (let tries = 0; tries < 3; tries += 1) {
      await act(async () => {
        await saveEdits();
      });
    }
    expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
  });

  it('stores the last edit made before the layout closed', async () => {
    renderHook(() => useAutoSave());
    act(() => layoutCommands.setName('First edit'));
    vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValueOnce(
      new DOMException('full', 'QuotaExceededError')
    );
    await act(async () => {
      await saveEdits();
    });
    act(() => layoutCommands.setName('Last edit'));
    act(openPreview);
    await act(async () => {
      await saveEdits();
    });
    expect((await loadLayoutAsync(open))?.name).toBe('Last edit');
  });

  it('stores the edit of each closed layout while storage refuses the first one', async () => {
    renderHook(() => useAutoSave());
    act(() => layoutCommands.setName('Edited here'));
    const refuse = vi
      .spyOn(indexedDb, 'saveLayoutAndIndex')
      .mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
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
    act(openPreview);
    refuse.mockRestore();
    await act(async () => {
      await saveEdits();
    });
    expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
    expect((await loadLayoutAsync(other))?.name).toBe('Desk edited');
  });

  it('keeps the edit in the version history when the layout opens again before a save lands', async () => {
    renderHook(() => useAutoSave());
    act(() => layoutCommands.setName('Edited here'));
    vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValueOnce(
      new DOMException('full', 'QuotaExceededError')
    );
    await act(async () => {
      await saveEdits();
    });
    act(openPreview);
    const stored = await loadLayoutAsync(open);
    if (!stored) throw new Error('not stored');
    act(() => useLayoutStore.getState().importLayout(stored, open, 'init'));
    await act(async () => {
      await saveEdits();
    });
    const snapshots = await loadSnapshots(open);
    const names = await Promise.all(
      snapshots.map(async (snapshot) => (await restoreSnapshot(snapshot.id))?.name)
    );
    expect(names).toContain('Edited here');
  });

  it('blocks a reload while the edit of a closed layout is not stored', async () => {
    renderHook(() => useAutoSave());
    act(() => layoutCommands.setName('Edited here'));
    vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValueOnce(
      new DOMException('full', 'QuotaExceededError')
    );
    await act(async () => {
      await saveEdits();
    });
    act(openPreview);
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  describe('at an awkward moment', () => {
    async function failSaveOf(name: string): Promise<void> {
      act(() => layoutCommands.setName(name));
      const refuse = vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValue(full());
      await flush();
      refuse.mockRestore();
    }

    async function startAutoSave(): Promise<() => string> {
      const { result } = renderHook(() => {
        const status = useAutoSave();
        useCrossTabSync();
        return status;
      });
      await openStored(open);
      await flush();
      return () => result.current;
    }

    it('is stored when a preview opens during the write of another closed layout', async () => {
      await startAutoSave();
      await failSaveOf('Edited here');
      await openStored(other);
      act(() => layoutCommands.setName('Desk edited'));
      const end = await holdSave('lands');
      act(openPreview);
      await end();
      expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
      expect((await loadLayoutAsync(other))?.name).toBe('Desk edited');
    });

    it('is stored when it was made during a retry that fails too', async () => {
      await startAutoSave();
      await failSaveOf('First edit');
      const end = await holdSave('fails');
      act(() => layoutCommands.setName('Last edit'));
      act(openPreview);
      await end();
      await flush();
      expect((await loadLayoutAsync(open))?.name).toBe('Last edit');
    });

    it('is stored when it was made during a retry that lands, and the error ends', async () => {
      const status = await startAutoSave();
      await failSaveOf('First edit');
      const end = await holdSave('lands');
      act(() => layoutCommands.setName('Last edit'));
      act(openPreview);
      await end();
      expect(await keptNames(open)).toEqual(['Last edit']);
      expect(status()).toBe('idle');
      expect(asksBeforeUnload()).toBe(false);
    });

    it('is kept when the layout opens again while the write of its copy waits', async () => {
      await startAutoSave();
      await failSaveOf('Edited here');
      act(openPreview);
      const opened = openStored(open);
      window.dispatchEvent(new Event('focus'));
      await opened;
      await flush();
      expect(await keptNames(open)).toContain('Edited here');
    });

    it('waits for storage when the version history refuses it too', async () => {
      const status = await startAutoSave();
      await failSaveOf('Edited here');
      act(openPreview);
      await openStored(open);
      const refuse = vi.spyOn(indexedDb, 'saveSnapshot').mockRejectedValue(full());
      expect(await flush()).toBe(false);
      expect(status()).toBe('error');
      expect(asksBeforeUnload()).toBe(true);

      refuse.mockRestore();
      expect(await flush()).toBe(true);
      expect(await keptNames(open)).toEqual(['Drawer', 'Edited here']);
      expect(asksBeforeUnload()).toBe(false);
    });

    it('waits for storage when another tab saved the layout and the version history refuses it', async () => {
      await startAutoSave();
      await failSaveOf('Edited here');
      act(openPreview);
      const library = await loadLibraryAsync();
      if (!library) throw new Error('not stored');
      expectOk(await saveLayoutWithMetadata(open, named('Other tab'), library));
      const refuse = vi.spyOn(indexedDb, 'saveSnapshot').mockRejectedValue(full());
      expect(await flush()).toBe(false);
      expect(asksBeforeUnload()).toBe(true);

      refuse.mockRestore();
      expect(await flush()).toBe(true);
      expect(await keptNames(open)).toEqual(['Other tab', 'Edited here']);
      expect(asksBeforeUnload()).toBe(false);
    });

    it('is kept beside a later edit when the layout opens and closes again before a retry', async () => {
      await startAutoSave();
      await failSaveOf('First edit');
      act(openPreview);
      await openStored(open);
      act(() => layoutCommands.setName('Last edit'));
      await act(async () => {
        expectOk(await leaveOpenLayout(openPreview));
      });
      await flush();
      expect(await keptNames(open)).toEqual(['Last edit', 'First edit']);
    });

    it('goes when the layout is deleted after it opened again', async () => {
      await startAutoSave();
      await failSaveOf('Edited here');
      act(openPreview);
      await openStored(open);
      await openStored(other);
      await act(() =>
        queueLibraryWrite(async (library) => {
          const deleted = expectOk(await deleteLayoutWithEntry(open, library));
          useLibraryStore.getState().setLibrary(deleted.library);
        })
      );
      await flush();
      expect(await loadSnapshots(open)).toEqual([]);
      expect((await loadLibraryAsync())?.entries.map((entry) => entry.name)).toEqual(['Desk']);
    });

    it('does not block a reload of a preview once a conflict put it in the version history', async () => {
      await startAutoSave();
      act(() => layoutCommands.setName('Edited here'));
      const library = await loadLibraryAsync();
      if (!library) throw new Error('not stored');
      expectOk(await saveLayoutWithMetadata(open, named('Other tab'), library));
      await flush();
      expect(useLayoutConflictStore.getState().layoutId).toBe(open);

      act(openPreview);
      await flush();
      expect(await keptNames(open)).toEqual(['Other tab', 'Edited here']);
      expect(asksBeforeUnload()).toBe(false);
    });

    it('goes into the version history once when a conflict came up after its save failed', async () => {
      await startAutoSave();
      await failSaveOf('Edited here');
      const library = await loadLibraryAsync();
      if (!library) throw new Error('not stored');
      expectOk(await saveLayoutWithMetadata(open, named('Other tab'), library));
      await act(() =>
        vi.waitFor(() => expect(useLayoutConflictStore.getState().layoutId).toBe(open))
      );

      act(openPreview);
      await flush();
      expect(await keptNames(open)).toEqual(['Other tab', 'Edited here']);
    });

    it('takes its error message away once the version history has it', async () => {
      await startAutoSave();
      await failSaveOf('Edited here');
      const library = await loadLibraryAsync();
      if (!library) throw new Error('not stored');
      expectOk(await saveLayoutWithMetadata(open, named('Other tab'), library));
      await act(() =>
        vi.waitFor(() => expect(useLayoutConflictStore.getState().layoutId).toBe(open))
      );

      const refuse = vi.spyOn(indexedDb, 'saveSnapshot').mockRejectedValue(full());
      act(openPreview);
      expect(await flush()).toBe(false);
      expect(useToastStore.getState().toasts).not.toEqual([]);

      refuse.mockRestore();
      expect(await flush()).toBe(true);
      expect(await keptNames(open)).toEqual(['Other tab', 'Edited here']);
      expect(useToastStore.getState().toasts).toEqual([]);
    });

    it('leaves the message about a later copy of the same layout when the history takes an earlier one', async () => {
      await startAutoSave();
      await failSaveOf('First edit');
      act(openPreview);
      await openStored(open);
      const library = await loadLibraryAsync();
      if (!library) throw new Error('not stored');
      const refuse = vi.spyOn(indexedDb, 'saveSnapshot').mockRejectedValue(full());
      act(() => layoutCommands.setName('Last edit'));
      expectOk(await saveLayoutWithMetadata(open, named('Other tab'), library));
      await flush();
      expect(useLayoutConflictStore.getState().layoutId).toBe(open);
      act(openPreview);
      const holdsCopy = (): (() => unknown) | undefined =>
        useToastStore.getState().toasts.find((toast) => toast.action)?.action?.onClick;
      await act(() => vi.waitFor(() => expect(holdsCopy()).toBeDefined()));

      refuse.mockRestore();
      await flush();
      expect(await keptNames(open)).toEqual(['Other tab', 'First edit']);
      await act(async () => {
        await holdsCopy()?.();
      });
      expect(await keptNames(open)).toEqual(
        expect.arrayContaining(['Other tab', 'First edit', 'Last edit'])
      );
      expect(holdsCopy()).toBeUndefined();
    });

    it('is stored when a preview opens in the moment that a retry starts', async () => {
      await startAutoSave();
      await failSaveOf('Edited here');
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        openPreview();
        await vi.waitFor(async () =>
          expect((await loadLayoutAsync(open))?.name).toBe('Edited here')
        );
      });
    });

    it.each([
      ['before the layout closed', -1],
      ['after the layout closed', 60_000],
    ])('goes into the version history when sync pulls a copy from %s', async (_when, offset) => {
      await startAutoSave();
      await failSaveOf('Edited here');
      const pulledAt = Date.now() + offset;
      await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
      act(openPreview);
      await act(() =>
        layoutAdapter.applyRemote({
          id: open,
          payload: named('Other device'),
          modifiedAt: pulledAt,
          schemaVersion: LAYOUT_SCHEMA_VERSION,
        })
      );
      expect((await loadLayoutAsync(open))?.name).toBe('Other device');
      expect(await flush()).toBe(true);
      expect(await keptNames(open)).toEqual(['Other device', 'Edited here']);
    });

    it('waits for storage when sync pulled a copy and the version history refuses it', async () => {
      const status = await startAutoSave();
      await failSaveOf('Edited here');
      act(openPreview);
      await act(() =>
        layoutAdapter.applyRemote({
          id: open,
          payload: named('Other device'),
          modifiedAt: Date.now() + 60_000,
          schemaVersion: LAYOUT_SCHEMA_VERSION,
        })
      );
      const refuse = vi.spyOn(indexedDb, 'saveSnapshot').mockRejectedValue(full());
      expect(await flush()).toBe(false);
      expect(status()).toBe('error');
      expect(asksBeforeUnload()).toBe(true);

      refuse.mockRestore();
      expect(await flush()).toBe(true);
      expect(await keptNames(open)).toEqual(['Other device', 'Edited here']);
      expect(asksBeforeUnload()).toBe(false);
    });

    it('has its own message for each copy of one layout that the version history refuses', async () => {
      await startAutoSave();
      const refuse = vi.spyOn(indexedDb, 'saveSnapshot').mockRejectedValue(full());
      const retries = (): (() => unknown)[] =>
        useToastStore.getState().toasts.flatMap(({ action }) => (action ? [action.onClick] : []));
      for (const [index, name] of ['First edit', 'Last edit'].entries()) {
        await openStored(open);
        await flush();
        act(() => layoutCommands.setName(name));
        const library = await loadLibraryAsync();
        if (!library) throw new Error('not stored');
        expectOk(await saveLayoutWithMetadata(open, named(`Other tab ${index}`), library));
        await flush();
        expect(useLayoutConflictStore.getState().layoutId).toBe(open);
        act(openPreview);
        await act(() => vi.waitFor(() => expect(retries()).toHaveLength(index + 1)));
      }

      refuse.mockRestore();
      for (const retry of retries()) {
        await act(async () => {
          await retry();
        });
      }
      expect(await keptNames(open)).toEqual(
        expect.arrayContaining(['Other tab 1', 'First edit', 'Last edit'])
      );
      expect(retries()).toEqual([]);
    });

    it('is stored when its layout opened during the retry of another one, and closes during its own save', async () => {
      await startAutoSave();
      await failSaveOf('Edited here');
      act(openPreview);
      const desk = await loadLayoutAsync(other);
      if (!desk) throw new Error('not stored');
      const end = await holdSave('lands');
      act(() => useLayoutStore.getState().importLayout(desk, other, 'init'));
      act(() => layoutCommands.setName('Desk edited'));
      vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockImplementationOnce(() => {
        openPreview();
        return Promise.reject(full());
      });
      await end();
      await flush();
      expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
      expect((await loadLayoutAsync(other))?.name).toBe('Desk edited');
    });

    it('stores the next closed layout while storage refuses only the first one', async () => {
      await startAutoSave();
      await failSaveOf('Edited here');
      await openStored(other);
      await failSaveOf('Desk edited');
      act(openPreview);
      vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockImplementation((key, ...rest) =>
        key.endsWith(open) ? Promise.reject(full()) : saveLayoutAndIndex(key, ...rest)
      );
      expect(await flush()).toBe(false);
      expect((await loadLayoutAsync(other))?.name).toBe('Desk edited');
      expect(asksBeforeUnload()).toBe(true);
    });

    it('makes no version of a copy that the switch to another layout stored', async () => {
      await startAutoSave();
      await failSaveOf('Edited here');
      await act(async () => {
        expectOk(await leaveOpenLayout(openPreview));
      });
      await openStored(open);
      await flush();
      expect(await keptNames(open)).toEqual(['Edited here']);
    });

    it('is kept beside a later edit when both go into the version history at once', async () => {
      await startAutoSave();
      await failSaveOf('First edit');
      act(openPreview);
      await openStored(open);
      const refuse = vi.spyOn(indexedDb, 'saveSnapshot').mockRejectedValue(full());
      act(() => layoutCommands.setName('Last edit'));
      const library = await loadLibraryAsync();
      if (!library) throw new Error('not stored');
      expectOk(await saveLayoutWithMetadata(open, named('Other tab'), library));
      await flush();
      expect(useLayoutConflictStore.getState().layoutId).toBe(open);

      refuse.mockRestore();
      vi.spyOn(Date, 'now').mockReturnValue(Date.now());
      act(openPreview);
      await flush();
      expect(await keptNames(open)).toEqual(
        expect.arrayContaining(['Other tab', 'First edit', 'Last edit'])
      );
    });

    it('ends the error when a preview opens during a conflict', async () => {
      const status = await startAutoSave();
      act(() => layoutCommands.setName('Edited here'));
      const library = await loadLibraryAsync();
      if (!library) throw new Error('not stored');
      expectOk(await saveLayoutWithMetadata(open, named('Other tab'), library));
      await flush();
      expect(status()).toBe('error');
      act(openPreview);
      await act(() =>
        vi.waitFor(async () => expect(await keptNames(open)).toEqual(['Other tab', 'Edited here']))
      );
      expect(status()).toBe('idle');
    });

    it('goes into the version history when another tab saves after the save that it was made during', async () => {
      renderHook(() => useAutoSave());
      act(() => layoutCommands.setName('First edit'));
      const endSave = await holdSave('lands');
      act(() => layoutCommands.setName('Last edit'));
      act(openPreview);
      vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValueOnce(full());
      await endSave();
      const stored = await loadLibraryAsync();
      if (!stored) throw new Error('not stored');
      expectOk(await saveLayoutWithMetadata(open, named('Other tab'), stored));
      await flush();
      expect(await keptNames(open)).toEqual(['Other tab', 'Last edit']);
    });

    it('blocks a reload of a preview until the save under way and the one behind it end', async () => {
      await startAutoSave();
      const gates = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
      const save = vi.spyOn(indexedDb, 'saveLayoutAndIndex');
      for (const gate of gates) {
        save.mockImplementationOnce(async (...args) => {
          await gate.promise;
          return saveLayoutAndIndex(...args);
        });
      }
      const saves = (count: number): Promise<void> =>
        act(() => vi.waitFor(() => expect(save).toHaveBeenCalledTimes(count), { timeout: 5000 }));

      act(() => layoutCommands.setName('First edit'));
      await saves(1);
      act(() => layoutCommands.setName('Last edit'));
      act(openPreview);
      expect(asksBeforeUnload()).toBe(true);

      gates[0].resolve(undefined);
      await saves(2);
      expect(asksBeforeUnload()).toBe(true);

      gates[1].resolve(undefined);
      await act(() => vi.waitFor(() => expect(asksBeforeUnload()).toBe(false)));
      expect(await keptNames(open)).toContain('Last edit');
    });
  });
});
