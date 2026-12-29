import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createDefaultLayout } from '@/core/constants';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { createLayoutEntry, loadLayoutAsync, loadSnapshots, restoreSnapshot } from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { useLayoutStore, useLibraryStore, useSnapshotStore, useToastStore } from '@/core/store';
import { layoutAdapter } from '@/core/sync/adapters/layoutAdapter';
import { LAYOUT_SCHEMA_VERSION } from '@/core/sync/payloadKey';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { useAutoSave } from '@/shared/hooks/useAutoSave';
import { useCrossTabSync } from '@/shared/hooks/useCrossTabSync';
import { saveEdits } from '@/shared/pwa/saveBeforeReload';
import { layoutCommands } from '@/test/layoutCommands';
import { expectOk, resetAllStores } from '@/test/testUtils';

const named = (name: string): Layout => ({ ...createDefaultLayout(), name });
const full = (): DOMException => new DOMException('full', 'QuotaExceededError');

async function snapshotNames(id: LayoutId): Promise<(string | undefined)[]> {
  const copies = await Promise.all(
    (await loadSnapshots(id)).map(({ id: s }) => restoreSnapshot(s))
  );
  return copies.map((layout) => layout?.name);
}

async function pull(id: LayoutId, payload: Layout): Promise<void> {
  await act(async () => {
    await layoutAdapter.applyRemote({
      id,
      payload,
      modifiedAt: Date.now() + 1000,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });
    await saveEdits();
  });
}

describe('a pull of the open layout', () => {
  let open: LayoutId;

  beforeEach(async () => {
    resetAllStores();
    useToastStore.setState({ toasts: [] });
    useSnapshotStore.setState({ snapshots: [] });
    await indexedDb.clearAllData();
    const empty: LayoutLibrary = {
      version: '1.0',
      activeLayoutId: toLayoutId(''),
      settings: {},
      entries: [],
    };
    const made = expectOk(await createLayoutEntry(named('Drawer'), empty, { activate: true }));
    open = toLayoutId(made.layoutId);
    useLibraryStore.getState().initLibrary(made.library);
    renderHook(() => {
      useAutoSave();
      useCrossTabSync();
    });
    const stored = await loadLayoutAsync(open);
    if (!stored) throw new Error('not stored');
    act(() => useLayoutStore.getState().importLayout(stored, open, 'init'));
  });
  afterEach(() => vi.restoreAllMocks());

  it('keeps an edit that is not saved in the version history', async () => {
    act(() => layoutCommands.setName('Edited here'));

    await pull(open, named('Other device'));

    expect(useLayoutStore.getState().layout.name).toBe('Other device');
    expect((await loadLayoutAsync(open))?.name).toBe('Other device');
    expect(await snapshotNames(open)).toEqual(['Edited here']);
    expect(useSnapshotStore.getState().snapshots).toHaveLength(1);
  });

  it('keeps an edit whose save storage refused', async () => {
    act(() => layoutCommands.setName('Edited here'));
    vi.spyOn(indexedDb, 'saveLayoutAndIndex').mockRejectedValueOnce(full());
    await act(async () => {
      expect(await saveEdits()).toBe(false);
    });

    await pull(open, named('Other device'));

    expect(await snapshotNames(open)).toEqual(['Edited here']);
  });

  it('offers to try again when the history refuses the edit', async () => {
    act(() => layoutCommands.setName('Edited here'));
    vi.spyOn(indexedDb, 'saveSnapshot').mockRejectedValueOnce(full());

    await pull(open, named('Other device'));

    expect(await snapshotNames(open)).toEqual([]);
    const [toast] = useToastStore.getState().toasts;
    expect(toast.message).toBe('Could not save your changes to Edited here.');
    await act(async () => {
      await toast.action?.onClick();
    });
    expect(await snapshotNames(open)).toEqual(['Edited here']);
  });

  it('adds nothing to the history when no edit waits', async () => {
    await pull(open, named('Other device'));

    expect(useLayoutStore.getState().layout.name).toBe('Other device');
    expect(await snapshotNames(open)).toEqual([]);
  });

  it('adds nothing to the history when the edit was undone', async () => {
    act(() => layoutCommands.setName('Edited here'));
    act(() => layoutCommands.setName('Drawer'));

    await pull(open, named('Other device'));

    expect(await snapshotNames(open)).toEqual([]);
  });

  it('adds nothing to the history when the pulled copy has the same edit', async () => {
    act(() => layoutCommands.setName('Edited here'));

    await pull(open, useLayoutStore.getState().layout);

    expect(await snapshotNames(open)).toEqual([]);
  });

  it('keeps the copy of another device when a person undoes after a pull', async () => {
    act(() => layoutCommands.setName('Edited here'));
    await act(async () => {
      await saveEdits();
    });
    await pull(open, named('Other device'));

    act(() => useHistoryStore.getState().undo());
    await act(async () => {
      await saveEdits();
    });

    expect(useLayoutStore.getState().layout.name).toBe('Other device');
    expect((await loadLayoutAsync(open))?.name).toBe('Other device');
  });

  it('drops the steps to redo with a pull', async () => {
    act(() => layoutCommands.setName('Edited here'));
    act(() => useHistoryStore.getState().undo());
    await act(async () => {
      await saveEdits();
    });
    await pull(open, named('Other device'));

    act(() => useHistoryStore.getState().redo());

    expect(useLayoutStore.getState().layout.name).toBe('Other device');
  });

  it('keeps the undo steps when the pulled copy is the same as the open layout', async () => {
    act(() => layoutCommands.setName('Edited here'));
    await act(async () => {
      await saveEdits();
    });
    await pull(open, structuredClone(useLayoutStore.getState().layout));

    act(() => useHistoryStore.getState().undo());

    expect(useLayoutStore.getState().layout.name).toBe('Drawer');
  });

  it('keeps the undo steps when only the folder of the open layout changed', async () => {
    const filed = { ...named('Drawer'), folderId: 'folder-1' };
    act(() => useLayoutStore.getState().importLayout(filed, open, 'init'));
    act(() => layoutCommands.setName('Edited here'));
    await act(async () => {
      await saveEdits();
    });
    const shown = useLayoutStore.getState().layout;
    expect(shown.folderId).toBe('folder-1');
    await pull(open, { ...structuredClone(shown), folderId: 'folder-2' });

    expect(useLibraryStore.getState().getEntry(open)?.folderId).toBe('folder-2');
    act(() => useHistoryStore.getState().undo());

    expect(useLayoutStore.getState().layout.name).toBe('Drawer');
  });

  it('keeps the undo steps of the open layout when another layout gets a pull', async () => {
    act(() => layoutCommands.setName('Edited here'));
    await act(async () => {
      await saveEdits();
    });
    await pull(toLayoutId('another-layout'), named('Other device'));

    act(() => useHistoryStore.getState().undo());

    expect(useLayoutStore.getState().layout.name).toBe('Drawer');
  });
});
