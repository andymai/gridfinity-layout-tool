import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  isStoredCopy,
  noteOpenLayoutWrite,
  noteRoomLayout,
  noteStoredCopy,
  readOpenLayout,
  saveOpenLayout,
  useLayoutConflictStore,
  useLayoutStore,
  useLibraryStore,
  useSelectionStore,
  useSnapshotStore,
  useToastStore,
} from '@/core/store';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import {
  createLayoutEntry,
  createSnapshot,
  deleteLayoutWithEntry,
  loadLayoutAsync,
  loadLibraryAsync,
  loadSnapshots,
  restoreSnapshot,
  saveLayoutAsync,
  saveLayoutWithMetadata,
  switchActiveLayout,
} from '@/core/storage';
import type * as Storage from '@/core/storage';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { createDefaultLayout } from '@/core/constants';
import { layoutAdapter } from '@/core/sync/adapters/layoutAdapter';
import { binId, layoutId as toLayoutId } from '@/core/types';
import type { Bin, Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { createTestBin, expectErr, expectOk, resetAllStores } from '@/test/testUtils';
import * as dataCleared from '@/core/storage/dataCleared';
import type { Toast } from '@/core/store/toast';
import { _resetSaversForTests, saveEdits } from '@/shared/pwa/saveBeforeReload';
import {
  catchUpOpenLayout,
  keepClosedCopyAside,
  queueCatchUp,
  resolveLayoutConflict,
} from '@/shared/hooks/openLayoutCatchUp';
import { useCrossTabSync } from './useCrossTabSync';
import { layoutCommands } from '@/test/layoutCommands';

const snapshotFailures = vi.hoisted(() => ({ left: 0 }));
vi.mock('@/core/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof Storage>();
  return {
    ...actual,
    createSnapshot: vi.fn(async (...args: Parameters<typeof actual.createSnapshot>) => {
      if (snapshotFailures.left > 0) {
        snapshotFailures.left -= 1;
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      }
      return actual.createSnapshot(...args);
    }),
  };
});

const EMPTY: LayoutLibrary = {
  version: '1.0',
  activeLayoutId: toLayoutId(''),
  settings: {},
  entries: [],
};

function binIn(layout: Layout, id: string, x: number): Bin {
  return createTestBin({
    id: binId(id),
    x: x as Bin['x'],
    layerId: layout.layers[0].id,
    category: layout.categories[0].id,
  });
}

interface OpenTab {
  id: LayoutId;
  /** The library and layout as another tab read them when this one did. */
  other: { library: LayoutLibrary; layout: Layout };
}

/** Opens a stored layout in this tab, as the app does at boot. */
async function openStored(shape: (layout: Layout) => Layout = (l) => l): Promise<OpenTab> {
  const created = expectOk(
    await createLayoutEntry(shape(createDefaultLayout()), EMPTY, { activate: true })
  );
  const id = toLayoutId(created.layoutId);
  const stored = await loadLayoutAsync(id);
  if (!stored) throw new Error('the created layout is not in storage');
  useLibraryStore.getState().initLibrary(created.library);
  useLayoutStore.getState().importLayout(stored, id, 'init');
  noteStoredCopy(id, useLayoutStore.getState().layout);
  return { id, other: { library: created.library, layout: stored } };
}

async function otherTabSaves(tab: OpenTab, edit: (layout: Layout) => Layout): Promise<number> {
  const saved = expectOk(
    await saveLayoutWithMetadata(tab.id, edit(tab.other.layout), tab.other.library)
  );
  return saved.entry.modifiedAt;
}

function openEntry(id: LayoutId) {
  return useLibraryStore.getState().library.entries.find((e) => e.id === id);
}

describe('catching up to another tab that saved the open layout', () => {
  beforeEach(async () => {
    resetAllStores();
    _resetSaversForTests();
    vi.mocked(createSnapshot).mockClear();
    await clearAllData();
    snapshotFailures.left = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    noteRoomLayout(null);
  });

  it('changes nothing while storage holds the save this tab started from', async () => {
    await openStored();
    const before = useLayoutStore.getState().layout;

    expect(await queueCatchUp()).toBe('current');
    expect(useLayoutStore.getState().layout).toBe(before);
  });

  describe('with no unsaved edits', () => {
    it('reloads the copy in place, keeps the selection it can, and clears the undo history', async () => {
      const tab = await openStored((l) => ({
        ...l,
        bins: [binIn(l, 'kept', 0), binIn(l, 'gone', 2)],
      }));
      useSelectionStore.getState().setSelectedBins([binId('kept'), binId('gone')]);
      useHistoryStore.getState().push(useLayoutStore.getState().layout, 'bin.add');
      const theirStamp = await otherTabSaves(tab, (l) => ({
        ...l,
        bins: [l.bins[0], binIn(l, 'theirs', 4)],
      }));

      expect(await queueCatchUp()).toBe('reloaded');

      const open = useLayoutStore.getState();
      expect(open.layout.bins.map((b) => b.id)).toEqual(['kept', 'theirs']);
      expect(open.lastEditSource).toBe('remote');
      expect(useSelectionStore.getState().selectedBinIds).toEqual(['kept']);
      const history = useHistoryStore.getState();
      expect(history.past).toEqual([]);
      expect(history.future).toEqual([]);
      expect(openEntry(tab.id)?.modifiedAt).toBe(theirStamp);
      // The autosave sees the reloaded copy as stored, and does not write it back.
      expect(isStoredCopy(readOpenLayout())).toBe(true);
    });

    it('keeps this tab on its own open layout when the other tab opened another one', async () => {
      const tab = await openStored();
      const elsewhere = expectOk(
        await createLayoutEntry(createDefaultLayout(), tab.other.library, { activate: true })
      );
      await otherTabSaves({ ...tab, other: { ...tab.other, library: elsewhere.library } }, (l) => ({
        ...l,
        name: 'Theirs',
      }));
      expect((await loadLibraryAsync())?.activeLayoutId).toBe(elsewhere.layoutId);

      await queueCatchUp();

      expect(useLibraryStore.getState().library.activeLayoutId).toBe(tab.id);
    });
  });

  describe('with unsaved edits', () => {
    it('keeps the edits, raises the conflict, and still refuses to write over the other save', async () => {
      const tab = await openStored();
      const base = openEntry(tab.id)?.modifiedAt;
      layoutCommands.setName('Mine');
      await otherTabSaves(tab, (l) => ({ ...l, name: 'Theirs' }));

      expect(await queueCatchUp()).toBe('conflict');

      expect(useLayoutStore.getState().layout.name).toBe('Mine');
      expect(useLayoutConflictStore.getState().layoutId).toBe(tab.id);
      expect(openEntry(tab.id)?.modifiedAt).toBe(base);
      const refused = expectErr(
        await saveLayoutWithMetadata(
          tab.id,
          useLayoutStore.getState().layout,
          useLibraryStore.getState().library
        )
      );
      expect(refused.code).toBe('STORAGE_NEWER_COPY');
      expect((await loadLayoutAsync(tab.id))?.name).toBe('Theirs');
    });

    it('goes on from a save that holds the same layout, as from a tab that only opened it', async () => {
      const tab = await openStored();
      layoutCommands.setName('Mine');
      const theirStamp = await otherTabSaves(tab, (l) => l);

      expect(await queueCatchUp()).toBe('adopted');

      expect(useLayoutStore.getState().layout.name).toBe('Mine');
      expect(useLayoutConflictStore.getState().layoutId).toBeNull();
      expect(openEntry(tab.id)?.modifiedAt).toBe(theirStamp);
      expectOk(
        await saveLayoutWithMetadata(
          tab.id,
          useLayoutStore.getState().layout,
          useLibraryStore.getState().library
        )
      );
      expect((await loadLayoutAsync(tab.id))?.name).toBe('Mine');
    });

    it('goes on from every save while a joined collab room holds the layout', async () => {
      const tab = await openStored();
      noteRoomLayout(tab.id);
      layoutCommands.setName('Mine');
      await otherTabSaves(tab, (l) => ({ ...l, name: 'Room copy' }));

      expect(await queueCatchUp()).toBe('adopted');
      expect(useLayoutConflictStore.getState().layoutId).toBeNull();
      expect(useLayoutStore.getState().layout.name).toBe('Mine');
    });

    it('asks as for any layout when an edit share has no joined room', async () => {
      const tab = await openStored();
      const shared: LayoutLibrary = {
        ...tab.other.library,
        entries: tab.other.library.entries.map((e) => ({
          ...e,
          cloudShare: { id: 'share123456a', deleteToken: 't', sharedAt: 1, permission: 'edit' },
        })),
      };
      useLibraryStore.getState().setLibrary(shared);
      layoutCommands.setName('Mine');
      await otherTabSaves({ ...tab, other: { ...tab.other, library: shared } }, (l) => ({
        ...l,
        name: 'Theirs',
      }));

      expect(await queueCatchUp()).toBe('conflict');
      expect(useLayoutStore.getState().layout.name).toBe('Mine');
    });
  });

  describe('ending a conflict', () => {
    async function conflicted(): Promise<OpenTab> {
      const tab = await openStored();
      layoutCommands.setName('Mine');
      await otherTabSaves(tab, (l) => ({ ...l, name: 'Theirs' }));
      expect(await queueCatchUp()).toBe('conflict');
      return tab;
    }

    async function snapshotNames(id: LayoutId, label = 'Kept aside'): Promise<string[]> {
      const snapshots = await loadSnapshots(id);
      const names: string[] = [];
      for (const snapshot of snapshots) {
        expect(snapshot.label).toBe(label);
        names.push((await restoreSnapshot(snapshot.id))?.name ?? '');
      }
      return names;
    }

    it('closes when a later save holds this tab base copy again', async () => {
      const tab = await conflicted();
      const stored = await loadLibraryAsync();
      if (!stored) throw new Error('no library in storage');
      expectOk(await saveLayoutWithMetadata(tab.id, tab.other.layout, stored));

      expect(await queueCatchUp()).toBe('adopted');

      expect(useLayoutConflictStore.getState().layoutId).toBeNull();
      expect(useLayoutStore.getState().layout.name).toBe('Mine');
    });

    it('keeps the waiting edits as a snapshot when the browser opens another layout', async () => {
      const tab = await conflicted();
      renderHook(() => useCrossTabSync());
      await queueCatchUp();
      const next = expectOk(
        await createLayoutEntry(createDefaultLayout(), useLibraryStore.getState().library)
      );

      act(() => {
        useLayoutStore.getState().importLayout(next.layout, toLayoutId(next.layoutId), 'init');
      });

      expect(useLayoutConflictStore.getState().layoutId).toBeNull();
      await vi.waitFor(async () => {
        expect(await snapshotNames(tab.id, 'Not kept (changed in two windows)')).toEqual(['Mine']);
      });
    });

    it('holds the waiting edits in an error toast with a retry when the snapshot fails', async () => {
      const tab = await conflicted();
      renderHook(() => useCrossTabSync());
      await queueCatchUp();
      const next = expectOk(
        await createLayoutEntry(createDefaultLayout(), useLibraryStore.getState().library)
      );
      snapshotFailures.left = 1;

      act(() => {
        useLayoutStore.getState().importLayout(next.layout, toLayoutId(next.layoutId), 'init');
      });

      await vi.waitFor(() => {
        expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([
          'Could not save your changes to Mine.',
        ]);
      });
      const [toast] = useToastStore.getState().toasts;
      expect(toast.type).toBe('error');
      expect(toast.duration).toBe(0);
      expect(toast.action?.label).toBe('Try again');

      await act(async () => {
        await toast.action?.onClick();
      });

      expect(await snapshotNames(tab.id, 'Not kept (changed in two windows)')).toEqual(['Mine']);
      expect(useToastStore.getState().toasts).toEqual([]);
    });

    it('keeps the waiting edits when another tab deletes the layout, and the next save writes it back', async () => {
      const tab = await conflicted();
      const stored = await loadLibraryAsync();
      if (!stored) throw new Error('no library in storage');
      const kept = expectOk(await createLayoutEntry(createDefaultLayout(), stored));
      expectOk(await deleteLayoutWithEntry(tab.id, kept.library));

      expect(await queueCatchUp()).toBe('adopted');

      expect(useLayoutConflictStore.getState().layoutId).toBeNull();
      expect(openEntry(tab.id)).toBeDefined();
      expectOk(
        await saveLayoutWithMetadata(
          tab.id,
          useLayoutStore.getState().layout,
          useLibraryStore.getState().library
        )
      );
      expect((await loadLayoutAsync(tab.id))?.name).toBe('Mine');
      expect((await loadLibraryAsync())?.entries.some((e) => e.id === tab.id)).toBe(true);
    });

    it('takes the other copy, and keeps this tab copy as a snapshot', async () => {
      const tab = await conflicted();

      expectOk(await resolveLayoutConflict('theirs', 'Kept aside'));

      expect(useLayoutStore.getState().layout.name).toBe('Theirs');
      expect(useHistoryStore.getState().past).toEqual([]);
      expect(useLayoutConflictStore.getState().layoutId).toBeNull();
      expect(await snapshotNames(tab.id)).toEqual(['Mine']);
      // An open History panel lists the snapshot without a reload.
      expect(useSnapshotStore.getState().snapshots.map((snapshot) => snapshot.label)).toEqual([
        'Kept aside',
      ]);
    });

    it('keeps this tab copy, keeps the other copy as a snapshot, and lets the next save write', async () => {
      const tab = await conflicted();

      expectOk(await resolveLayoutConflict('mine', 'Kept aside'));

      expect(useLayoutStore.getState().layout.name).toBe('Mine');
      expect(useHistoryStore.getState().past).toHaveLength(1);
      expect(useLayoutConflictStore.getState().layoutId).toBeNull();
      expect(await snapshotNames(tab.id)).toEqual(['Theirs']);
      expectOk(
        await saveLayoutWithMetadata(
          tab.id,
          useLayoutStore.getState().layout,
          useLibraryStore.getState().library
        )
      );
      expect((await loadLayoutAsync(tab.id))?.name).toBe('Mine');
    });
  });

  describe('a copy that only a message holds', () => {
    const asksBeforeUnload = (): boolean => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    async function failToKeep(name: string): Promise<{ id: LayoutId; toast: Toast }> {
      const { id } = await openStored();
      snapshotFailures.left = 1;
      await keepClosedCopyAside(id, { ...createDefaultLayout(), name });
      const toast = useToastStore.getState().toasts.at(-1);
      if (!toast) throw new Error('no message shows');
      expect(asksBeforeUnload()).toBe(true);
      expect(await saveEdits()).toBe(false);
      return { id, toast };
    }

    it('lets the page go once the person dismisses the message', async () => {
      const { toast } = await failToKeep('Mine');

      useToastStore.getState().removeToast(toast.id);

      expect(asksBeforeUnload()).toBe(false);
      expect(await saveEdits()).toBe(true);
    });

    it('lets the page go once a retry stored the copy', async () => {
      const { id, toast } = await failToKeep('Mine');

      await toast.action?.onClick();

      expect(await loadSnapshots(id)).toHaveLength(1);
      expect(asksBeforeUnload()).toBe(false);
      expect(await saveEdits()).toBe(true);
    });

    it('still asks when the message closes during a retry that then fails', async () => {
      const { toast } = await failToKeep('Mine');
      let fail = (): void => undefined;
      vi.mocked(createSnapshot).mockImplementationOnce(
        () => new Promise((_, reject) => (fail = () => reject(new Error('full'))))
      );

      const retry = toast.action?.onClick();
      await vi.waitFor(() => expect(createSnapshot).toHaveBeenCalledTimes(2));
      useToastStore.getState().removeToast(toast.id);
      expect(asksBeforeUnload()).toBe(true);

      fail();
      await retry;
      expect(useToastStore.getState().toasts).toHaveLength(1);
      expect(asksBeforeUnload()).toBe(true);
      expect(await saveEdits()).toBe(false);
    });

    it('asks until the last of two copies is dismissed', async () => {
      const first = await failToKeep('First');
      const second = await failToKeep('Second');

      useToastStore.getState().removeToast(first.toast.id);
      expect(asksBeforeUnload()).toBe(true);
      expect(await saveEdits()).toBe(false);

      useToastStore.getState().removeToast(second.toast.id);
      expect(asksBeforeUnload()).toBe(false);
      expect(await saveEdits()).toBe(true);
    });

    it('keeps the message and the question when later messages arrive', async () => {
      const { toast } = await failToKeep('Mine');
      for (const message of ['a', 'b', 'c', 'd']) {
        useToastStore.getState().addToast({
          message,
          type: 'info',
          duration: 0,
          action: { label: 'Reload', onClick: () => undefined },
        });
      }

      expect(useToastStore.getState().toasts).toContainEqual(toast);
      expect(asksBeforeUnload()).toBe(true);
      expect(await saveEdits()).toBe(false);
    });

    it('does not ask after the data of the app was cleared', async () => {
      const isCleared = vi.spyOn(dataCleared, 'isAppDataCleared').mockReturnValue(false);
      await failToKeep('Mine');
      isCleared.mockReturnValue(true);

      expect(asksBeforeUnload()).toBe(false);
    });
  });

  describe('what sync hears about it', () => {
    let changes: string[];
    let stop: () => void;

    const listen = (): void => {
      changes = [];
      stop = layoutAdapter.subscribe(({ kind, id }) => changes.push(`${kind} ${id}`));
    };

    afterEach(() => stop());

    it('is the delete of another tab, and not its save and its new layout', async () => {
      const tab = await openStored();
      const added = expectOk(await createLayoutEntry(createDefaultLayout(), tab.other.library));
      useLibraryStore.getState().setLibrary(added.library);
      listen();
      const saved = expectOk(
        await saveLayoutWithMetadata(tab.id, { ...tab.other.layout, name: 'Theirs' }, added.library)
      );
      const gone = expectOk(await deleteLayoutWithEntry(added.layoutId, saved.library));
      const made = expectOk(await createLayoutEntry(createDefaultLayout(), gone.library));

      expect(await queueCatchUp()).toBe('reloaded');

      expect(useLibraryStore.getState().library.entries.map(({ id }) => id)).toEqual([
        tab.id,
        made.layoutId,
      ]);
      expect(changes).toEqual([`delete ${added.layoutId}`]);
    });

    it('is the edit that this tab saves right after it', async () => {
      const tab = await openStored();
      listen();
      await otherTabSaves(tab, (l) => ({ ...l, name: 'Theirs' }));
      await queueCatchUp();

      layoutCommands.setName('Mine');
      expectOk(await saveOpenLayout());

      expect(changes).toEqual([`put ${tab.id}`]);
    });

    /** The switch saves the open layout, and then cannot read the one to open. */
    async function savedInFailedSwitch(): Promise<OpenTab> {
      const tab = await openStored();
      const broken = expectOk(await createLayoutEntry(createDefaultLayout(), tab.other.library));
      useLibraryStore.getState().setLibrary(broken.library);
      expectOk(await saveLayoutAsync(broken.layoutId, {} as Layout));
      listen();
      layoutCommands.setName('Mine');
      const open = readOpenLayout();
      noteOpenLayoutWrite(open);
      expectErr(
        await switchActiveLayout(
          { id: tab.id, layout: open.layout },
          broken.layoutId,
          useLibraryStore.getState().library
        )
      );
      expect((await loadLayoutAsync(tab.id))?.name).toBe('Mine');
      return tab;
    }

    it('is a save of this tab that landed in a switch that then failed', async () => {
      const tab = await savedInFailedSwitch();

      expect(await queueCatchUp()).toBe('adopted');

      // Storage holds the edit now, so the autosave does not save and send it again.
      expect(isStoredCopy(readOpenLayout())).toBe(true);
      expect(changes).toEqual([`put ${tab.id}`]);
    });

    it('is that save also when it wins over a later edit in the conflict dialog', async () => {
      const tab = await savedInFailedSwitch();
      layoutCommands.setName('Mine, later');
      expect(await queueCatchUp()).toBe('conflict');
      expect(changes).toEqual([]);

      expectOk(await resolveLayoutConflict('theirs', 'Kept aside'));

      expect(isStoredCopy(readOpenLayout())).toBe(true);
      expect(changes).toEqual([`put ${tab.id}`]);
    });

    it('is that save also when another layout opens during the catch-up', async () => {
      const tab = await savedInFailedSwitch();
      const stored = await loadLibraryAsync();

      const caught = catchUpOpenLayout(stored);
      useLayoutStore
        .getState()
        .importLayout(createDefaultLayout(), toLayoutId('another-layout'), 'init');

      expect(await caught).toBe('current');
      expect(changes).toEqual([`put ${tab.id}`]);
    });

    it('is a save of this tab that landed although it failed, also after an undo of the edit', async () => {
      const tab = await openStored();
      listen();
      noteOpenLayoutWrite(readOpenLayout());
      await otherTabSaves(tab, (l) => ({ ...l, name: 'Mine' }));

      expect(await queueCatchUp()).toBe('reloaded');

      expect(changes).toEqual([`put ${tab.id}`]);
    });
  });
});
