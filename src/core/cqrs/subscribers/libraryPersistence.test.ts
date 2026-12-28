import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createEventBus } from '../bus/eventBus';
import type { EventBus } from '../bus/eventBus';
import type { DomainEvent } from '../events';
import { eventId, correlationId, commandId } from '../types';
import { useLibraryStore } from '@/core/store/library';
import { layoutId } from '@/core/types';
import type { CloudShareInfo, LayoutId, LayoutLibrary } from '@/core/types';
import { connectLibraryPersistence } from './libraryPersistence';
import { createLayoutEntry, loadLibraryAsync, saveLayoutWithMetadata } from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { ok } from '@/core/result';
import { createTestLayout, expectOk, resetLibraryStore } from '@/test/testUtils';

function makeEvent<T extends DomainEvent['type']>(
  type: T,
  payload: Extract<DomainEvent, { type: T }>['payload']
): DomainEvent {
  return {
    type,
    payload,
    meta: {
      id: eventId(`evt_${Math.random()}`),
      timestamp: Date.now(),
      correlationId: correlationId('cor_1'),
      commandId: commandId('cmd_1'),
      aggregateId: layoutId('layout_1'),
      version: 1,
      schemaVersion: 1,
    },
  } as DomainEvent;
}

function makeShareInfo(): CloudShareInfo {
  return {
    id: 'share-1',
    deleteToken: 'token-1',
    permission: 'view',
    sharedAt: Date.now(),
  };
}

describe('libraryPersistence subscriber', () => {
  let bus: EventBus;
  let unsubscribe: () => void;
  let id: LayoutId;
  /** What this tab read last: one layout. */
  let read: LayoutLibrary;

  beforeEach(async () => {
    resetLibraryStore();
    await indexedDb.clearAllData();
    const { library } = useLibraryStore.getState();
    const created = expectOk(
      await createLayoutEntry(createTestLayout(), { ...library, entries: [] }, { activate: true })
    );
    id = layoutId(created.layoutId);
    read = created.library;
    useLibraryStore.setState({ library: read, isLoaded: true });
    bus = createEventBus();
    unsubscribe = connectLibraryPersistence(bus);
  });

  afterEach(() => {
    unsubscribe();
    bus.clear();
    resetLibraryStore();
    vi.restoreAllMocks();
  });

  /** As the command does: the store has the share before the event is published. */
  function share(shareInfo: CloudShareInfo): void {
    useLibraryStore.getState().setCloudShare(id, shareInfo);
    bus.publish(makeEvent('library.cloudShareUpdated', { layoutId: id, shareInfo }));
  }

  function unshare(): void {
    useLibraryStore.getState().clearCloudShare(id);
    bus.publish(makeEvent('library.cloudShareCleared', { layoutId: id }));
  }

  const storedEntry = async (of: string = id) =>
    (await loadLibraryAsync())?.entries.find((entry) => entry.id === of);

  it('stores the share when library.cloudShareUpdated fires', async () => {
    const shareInfo = makeShareInfo();
    share(shareInfo);
    await vi.waitFor(async () => expect((await storedEntry())?.cloudShare).toEqual(shareInfo));
    expect(await loadLibraryAsync()).toEqual(useLibraryStore.getState().library);
  });

  it('removes the stored share when library.cloudShareCleared fires', async () => {
    share(makeShareInfo());
    await vi.waitFor(async () => expect((await storedEntry())?.cloudShare).toBeDefined());
    unshare();
    await vi.waitFor(async () => expect((await storedEntry())?.cloudShare).toBeUndefined());
  });

  it('stores the last of two changes that come one after the other', async () => {
    share(makeShareInfo());
    unshare();
    share({ ...makeShareInfo(), id: 'share-2' });
    await vi.waitFor(async () => expect((await storedEntry())?.cloudShare?.id).toBe('share-2'));
  });

  it('keeps a layout that another tab made, with the share or without it', async () => {
    const added = expectOk(await createLayoutEntry(createTestLayout({ name: 'Theirs' }), read));

    share(makeShareInfo());
    await vi.waitFor(async () => expect((await storedEntry())?.cloudShare).toBeDefined());
    expect(await storedEntry(added.layoutId)).toEqual(added.entry);

    unshare();
    await vi.waitFor(async () => expect((await storedEntry())?.cloudShare).toBeUndefined());
    expect(await storedEntry(added.layoutId)).toEqual(added.entry);
  });

  it('puts the share on a later save of the layout in another tab', async () => {
    const theirs = expectOk(
      await saveLayoutWithMetadata(id, createTestLayout({ name: 'Theirs' }), read)
    );
    const shareInfo = makeShareInfo();

    share(shareInfo);

    await vi.waitFor(async () =>
      expect(await storedEntry()).toEqual({ ...theirs.entry, cloudShare: shareInfo })
    );
  });

  it('warns when the share cannot be stored', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(indexedDb, 'updateLibraryIndex').mockRejectedValueOnce(new Error('closed'));

    share(makeShareInfo());

    await vi.waitFor(() =>
      expect(warn).toHaveBeenCalledWith(
        '[library] Background save failed:',
        'STORAGE_UNAVAILABLE',
        expect.any(String)
      )
    );
  });

  describe('a change that storage refuses', () => {
    /** The server uses the id of the layout, so a second link has the id of the first. */
    const link = (n: number, updated?: number): CloudShareInfo => ({
      id,
      deleteToken: `token-${n}`,
      permission: updated ? 'edit' : 'view',
      sharedAt: n,
      ...(updated ? { lastUpdatedAt: updated } : {}),
    });

    /** A tab with its own copy of the modules. The tabs have only storage in common. */
    async function openTab() {
      vi.resetModules();
      const { useLibraryStore: store } = await import('@/core/store/library');
      const storage = await import('@/core/storage');
      const db = await import('@/core/storage/backends/indexedDB');
      const clear = await import('@/core/storage/dataCleared');
      const { queueCatchUp: catchUp } = await import('@/shared/hooks/openLayoutCatchUp');
      const api = await import('@/core/api/share');
      const core = await import('@/core/store');
      const tabBus = createEventBus();
      (await import('./libraryPersistence')).connectLibraryPersistence(tabBus);
      store.setState({ library: read, isLoaded: true });
      const write = vi.spyOn(storage, 'saveLibraryOverStored');
      const library = () => store.getState().library;
      const show = (next: LayoutLibrary) => store.setState({ library: next });

      async function change(to: CloudShareInfo | undefined): Promise<void> {
        if (to) store.getState().setCloudShare(id, to);
        else store.getState().clearCloudShare(id);
        tabBus.publish(
          to
            ? makeEvent('library.cloudShareUpdated', { layoutId: id, shareInfo: to })
            : makeEvent('library.cloudShareCleared', { layoutId: id })
        );
        await write.mock.results.at(-1)?.value;
      }

      return {
        ...{ storage, db, clear, catchUp, api, library, show, change },
        refused: (to: CloudShareInfo | undefined): Promise<void> => {
          vi.spyOn(db, 'updateLibraryIndex').mockImplementationOnce(async (next) => {
            next(await db.loadLibraryIndex());
            throw new Error('closed');
          });
          return change(to);
        },
        link: () => library().entries.find((entry) => entry.id === id)?.cloudShare,
        save: async (): Promise<void> => {
          const saved = await storage.saveLayoutWithMetadata(id, createTestLayout(), library());
          show(expectOk(saved).library);
        },
        saveAs: async (name: string): Promise<void> => {
          const layout = createTestLayout({ name });
          show(expectOk(await storage.saveLayoutWithMetadata(id, layout, library())).library);
        },
        editOpenLayout: async (): Promise<void> => {
          const stored = await storage.loadLayoutAsync(id);
          if (!stored) throw new Error('the layout is not in storage');
          core.useLayoutStore.getState().importLayout(stored, id, 'init');
          const { layout } = core.useLayoutStore.getState();
          core.noteStoredCopy(id, layout);
          core.useLayoutStore.setState({ layout: { ...layout, name: 'Mine' } });
        },
      };
    }

    let mine: Awaited<ReturnType<typeof openTab>>;
    let theirs: typeof mine;

    beforeEach(async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      mine = await openTab();
      theirs = await openTab();
    });

    const storedLink = async () => (await storedEntry())?.cloudShare;

    async function bothHave(shared: CloudShareInfo | undefined): Promise<void> {
      if (shared) await theirs.change(shared);
      await mine.catchUp();
    }

    it.each([
      ['share', () => [undefined, link(1)]],
      ['removal', () => [link(1), undefined]],
      ['permission change', () => [link(1), link(1, 5)]],
    ])('stays in the tab, and the next write stores it: a %s', async (_kind, links) => {
      const [before, after] = links();
      await bothHave(before);
      await mine.refused(after);

      await theirs.save();
      await mine.catchUp();
      expect(mine.link()).toEqual(after);

      await mine.save();
      expect(await storedLink()).toEqual(after);
    });

    it('gives way to a later change in the same tab', async () => {
      await mine.refused(link(1));
      await mine.refused(undefined);
      await mine.refused(link(2));
      await mine.refused(link(2, 5));

      await mine.save();
      expect(await storedLink()).toEqual(link(2, 5));
    });

    it.each([
      ['permission change to a removal', () => [link(1), link(1, 5), undefined]],
      ['permission change to a new link', () => [link(1), link(1, 5), undefined, link(2)]],
      ['permission change to a later one', () => [link(1), link(1, 5), link(1, 6)]],
      ['removal to a new link', () => [link(1), undefined, undefined, link(2)]],
      ['share to a later share', () => [undefined, link(1), link(2)]],
      ['share, stored in spite of the error', () => [undefined, link(1), link(1), undefined]],
    ])('gives way to another tab: a %s', async (_kind, links) => {
      const [before, after, ...changes] = links();
      await bothHave(before);
      await mine.refused(after);
      for (const change of changes) {
        await theirs.change(change);
        await mine.catchUp();
        expect(mine.link()).toEqual(change);
      }

      await mine.save();
      expect(await storedLink()).toEqual(changes.at(-1));
    });

    it.each([
      ['a removal does not remove a new link', () => [link(1), undefined, undefined, link(2)]],
      ['a share replaces an older link', () => [undefined, link(2), link(1)]],
    ])('meets a link that this tab did not know: %s', async (_kind, links) => {
      const [before, after, ...changes] = links();
      await bothHave(before);
      for (const change of changes) await theirs.change(change);
      await mine.refused(after);

      await mine.save();
      expect(await storedLink()).toEqual(link(2));
    });

    const addOther = async () =>
      expectOk(await createLayoutEntry(createTestLayout(), read)).layoutId;

    async function take(of: string) {
      const { storage, library } = mine;
      const taken = expectOk(await storage.deleteLayoutToRestore(of, library(), () => true));
      if (!taken) throw new Error('kept');
      mine.show(taken.library);
      return taken;
    }

    let gone: Awaited<ReturnType<typeof take>>;

    it.each([
      ['save', () => mine.save()],
      ['folder change', () => mine.storage.changeStoredLibrary(mine.library(), ok)],
      ['delete', async () => take(await addOther())],
      ['restore', () => mine.storage.restoreLayout(gone.copy, gone.library)],
    ])('goes to storage with a %s, and does not come back later', async (_kind, write) => {
      gone = await take(await addOther());
      await mine.refused(link(1));
      await write();
      expect(await storedLink()).toEqual(link(1));
      await theirs.catchUp();
      await theirs.change(undefined);

      await mine.save();
      expect(await storedLink()).toBeUndefined();
    });

    it('goes with the copy of a deleted layout', async () => {
      await addOther();
      await mine.refused(link(1));
      expect((await take(id)).copy.entry.cloudShare).toEqual(link(1));
    });

    it('does not come to a layout that was deleted before it', async () => {
      await addOther();
      const { copy, library } = await take(id);
      await mine.change(link(1));
      mine.show(expectOk(await mine.storage.restoreLayout(copy, library)));

      await mine.save();
      expect(await storedLink()).toBeUndefined();
    });

    it('does not come back with a write that reads storage after its removal', async () => {
      const { updateLibraryIndex } = mine.db;
      vi.spyOn(mine.db, 'updateLibraryIndex').mockImplementationOnce(async (next) => {
        await Promise.resolve();
        await mine.change(undefined);
        return updateLibraryIndex(next);
      });

      await mine.change(link(1));
      expect(await storedLink()).toBeUndefined();
    });

    it('stays when it comes before the end of an earlier write', async () => {
      const { updateLibraryIndex } = mine.db;
      vi.spyOn(mine.db, 'updateLibraryIndex').mockImplementationOnce(async (next) => {
        const written = await updateLibraryIndex(next);
        await mine.refused(link(1, 5));
        return written;
      });
      await mine.change(link(1));

      await mine.save();
      expect(await storedLink()).toEqual(link(1, 5));
    });

    it('stays when a data clear that fails kept its write from storage', async () => {
      mine.clear.beginDataClear(false);
      await mine.change(link(1));
      mine.clear.endDataClear(false);
      expect(await storedLink()).toBeUndefined();

      await mine.save();
      expect(await storedLink()).toEqual(link(1));
    });

    describe('with a server that gives a taken id a new one', () => {
      type Tab = typeof mine;
      let server: Map<string, string>;
      let refusesDeletes: boolean;

      beforeEach(() => {
        server = new Map();
        refusesDeletes = false;
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
          if (refusesDeletes && init?.method === 'DELETE') {
            return Response.json({ error: 'Down', code: 'INTERNAL_ERROR' }, { status: 500 });
          }
          const shareId = (typeof input === 'string' ? input : '').split('/').at(-1) ?? '';
          if (init?.method === 'POST' && typeof init.body === 'string') {
            const body = JSON.parse(init.body) as { layoutId: string };
            if (server.has(body.layoutId)) {
              return Response.json({ error: 'Taken', code: 'CONFLICT' }, { status: 409 });
            }
            const deleteToken = `token-${server.size + 1}-${body.layoutId}`;
            server.set(body.layoutId, deleteToken);
            return Response.json({ id: body.layoutId, url: '', deleteToken, permission: 'view' });
          }
          const token = new Headers(init?.headers).get('X-Delete-Token');
          if (!server.has(shareId)) {
            return Response.json({ error: 'Gone', code: 'NOT_FOUND' }, { status: 404 });
          }
          if (server.get(shareId) !== token) {
            return Response.json({ error: 'No', code: 'FORBIDDEN' }, { status: 403 });
          }
          server.delete(shareId);
          return Response.json({ success: true, message: 'Deleted' });
        });
      });

      const upload = async (tab: Tab, sharedAt: number): Promise<CloudShareInfo> => {
        const made = expectOk(await tab.api.createShare(id, createTestLayout()));
        return { id: made.id, deleteToken: made.deleteToken, permission: 'view', sharedAt };
      };

      async function remove(tab: Tab): Promise<void> {
        const shown = tab.link();
        if (shown) await tab.api.deleteShare(shown.id, shown.deleteToken);
        await tab.change(undefined);
      }

      it('removes a share that storage refused, once a later one is stored', async () => {
        await mine.refused(await upload(mine, 1));
        await theirs.change(await upload(theirs, 2));
        await mine.catchUp();
        expect(mine.link()).toEqual(theirs.link());

        await remove(theirs);
        await vi.waitFor(() => expect([...server.keys()]).toEqual([]));
        expect(await storedLink()).toBeUndefined();
      });

      it('shows the later share in a tab that keeps unsaved edits', async () => {
        await mine.editOpenLayout();
        await mine.refused(await upload(mine, 1));
        await theirs.saveAs('Theirs');
        await theirs.change(await upload(theirs, 2));

        expect(await mine.catchUp()).toBe('conflict');
        expect(mine.link()).toEqual(theirs.link());

        await remove(theirs);
        await vi.waitFor(() => expect([...server.keys()]).toEqual([]));
      });

      it('warns when the server does not remove a replaced share', async () => {
        await mine.refused(await upload(mine, 1));
        await theirs.change(await upload(theirs, 2));
        refusesDeletes = true;

        await mine.catchUp();
        await vi.waitFor(() =>
          expect(console.warn).toHaveBeenCalledWith(
            '[share] Could not remove a replaced share:',
            expect.any(String),
            expect.any(String)
          )
        );
      });

      it.each([
        ['the later share is stored last', () => [mine, theirs]],
        ['the earlier share is stored last', () => [theirs, mine]],
      ])('leaves one share of two at the same time: %s', async (_kind, order) => {
        const [first, second] = order();
        const [early, late] = await Promise.all([upload(mine, 1), upload(theirs, 2)]);
        await (first === mine ? mine.change(early) : theirs.change(late));
        await (second === mine ? mine.change(early) : theirs.change(late));
        await vi.waitFor(() => expect(server.size).toBe(1));
        await first.catchUp();
        expect(mine.link()).toEqual(late);
        expect(theirs.link()).toEqual(late);
        expect(await storedLink()).toEqual(late);

        await remove(second);
        await vi.waitFor(() => expect([...server.keys()]).toEqual([]));
        expect(await storedLink()).toBeUndefined();
      });
    });
  });

  describe('writes nothing', () => {
    const writes = () => vi.spyOn(indexedDb, 'updateLibraryIndex');

    it('for unrelated events', () => {
      const write = writes();
      bus.publish(
        makeEvent('library.entryCreated', { layoutId: layoutId('layout-2'), name: 'Another' })
      );
      expect(write).not.toHaveBeenCalled();
    });

    it('after it is disconnected', () => {
      const write = writes();
      unsubscribe();
      share(makeShareInfo());
      expect(write).not.toHaveBeenCalled();
    });
  });
});
