import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createEventBus } from '../bus/eventBus';
import type { EventBus } from '../bus/eventBus';
import type { DomainEvent } from '../events';
import { eventId, correlationId, commandId } from '../types';
import { useLibraryStore } from '@/core/store/library';
import { layoutId } from '@/core/types';
import type { CloudShareInfo, LayoutId, LayoutLibrary } from '@/core/types';
import { connectLibraryPersistence } from './libraryPersistence';
import {
  _resetHeldShares,
  createLayoutEntry,
  loadLibraryAsync,
  saveLayoutWithMetadata,
} from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { queueCatchUp } from '@/shared/hooks/openLayoutCatchUp';
import { createTestLayout, expectOk, resetLayoutStore, resetLibraryStore } from '@/test/testUtils';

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
    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      resetLayoutStore();
      warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      _resetHeldShares();
    });

    async function refused(change: () => void): Promise<void> {
      const calls = warn.mock.calls.length;
      vi.spyOn(indexedDb, 'updateLibraryIndex').mockRejectedValueOnce(new Error('closed'));
      change();
      await vi.waitFor(() => expect(warn.mock.calls.length).toBe(calls + 1));
    }

    async function anotherTabSavesThenCatchUp(): Promise<void> {
      expectOk(await createLayoutEntry(createTestLayout({ name: 'Shelf' }), read));
      await queueCatchUp();
      expect(useLibraryStore.getState().library.entries.map((entry) => entry.name)).toContain(
        'Shelf'
      );
    }

    const shareInStore = () =>
      useLibraryStore.getState().library.entries.find((entry) => entry.id === id)?.cloudShare;

    async function nextWrite(): Promise<void> {
      expectOk(
        await saveLayoutWithMetadata(
          id,
          createTestLayout({ name: 'Mine' }),
          useLibraryStore.getState().library
        )
      );
    }

    it('keeps a refused share in the store, and the next write stores it', async () => {
      const shareInfo = makeShareInfo();
      await refused(() => share(shareInfo));

      await anotherTabSavesThenCatchUp();
      expect(shareInStore()).toEqual(shareInfo);

      await nextWrite();
      expect((await storedEntry())?.cloudShare).toEqual(shareInfo);
    });

    it('keeps a refused removal, and the next write removes the stored link', async () => {
      share(makeShareInfo());
      await vi.waitFor(async () => expect((await storedEntry())?.cloudShare).toBeDefined());
      await refused(unshare);

      await anotherTabSavesThenCatchUp();
      expect(shareInStore()).toBeUndefined();

      await nextWrite();
      expect((await storedEntry())?.cloudShare).toBeUndefined();
    });

    it('lets a newer refused share replace the refused one', async () => {
      await refused(() => share(makeShareInfo()));
      const newer = { ...makeShareInfo(), id: 'share-2', deleteToken: 'token-2' };
      await refused(() => share(newer));

      await anotherTabSavesThenCatchUp();
      expect(shareInStore()).toEqual(newer);

      await nextWrite();
      expect((await storedEntry())?.cloudShare).toEqual(newer);
    });

    it.each([
      ['removal', () => unshare()],
      ['share', () => share(makeShareInfo())],
    ])('lets a newer link from another tab win over a refused %s', async (_kind, change) => {
      share(makeShareInfo());
      await vi.waitFor(async () => expect((await storedEntry())?.cloudShare).toBeDefined());
      await refused(change);
      const theirs = { ...makeShareInfo(), id: 'share-2', sharedAt: Date.now() + 1000 };
      await indexedDb.updateLibraryIndex((stored) => ({
        ...(stored ?? read),
        entries: (stored ?? read).entries.map((entry) =>
          entry.id === id ? { ...entry, cloudShare: theirs } : entry
        ),
      }));

      await anotherTabSavesThenCatchUp();
      expect(shareInStore()).toEqual(theirs);

      await nextWrite();
      expect((await storedEntry())?.cloudShare).toEqual(theirs);
    });

    it('lets a stored removal replace a refused share', async () => {
      await refused(() => share(makeShareInfo()));
      unshare();
      await vi.waitFor(() => expect(indexedDb.updateLibraryIndex).toHaveBeenCalledTimes(2));

      await anotherTabSavesThenCatchUp();
      expect(shareInStore()).toBeUndefined();

      await nextWrite();
      expect((await storedEntry())?.cloudShare).toBeUndefined();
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
