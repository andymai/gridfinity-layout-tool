// @vitest-environment jsdom
/**
 * Tests for the sync engine. The engine talks to outbox (real, IDB-backed)
 * + apiFetch (mocked) + adapters (mocked). We exercise the core push
 * paths: success, 409, 410, 413, 5xx, and the in-flight serialization.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useSyncStatusStore } from './status';
import {
  __resetForTests as resetFirewallChallenge,
  noteFirewallChallenge,
} from './firewallChallenge';
import { noteServedKinds, resetServedKinds } from './servedKinds';
import {
  __resetForTests as resetOutbox,
  getAll as outboxGetAll,
  clearAll as clearOutbox,
  enqueue as outboxEnqueue,
  markFailure as outboxMarkFailure,
  rescheduleWithoutAttempt as outboxReschedule,
  MAX_ATTEMPTS,
} from './outbox';
import type {
  AdapterChange,
  PushPlan,
  SyncAdapter,
  SyncAdapters,
  LayoutAdapter,
  DesignAdapter,
  BaseplateAdapter,
  DesignVersionAdapter,
  FolderAdapter,
} from './adapters/types';

const fetchMock = vi.fn();

vi.mock('./apiFetch', async () => {
  const { noteFirewallChallenge } = await import('./firewallChallenge');
  const { noteNetworkFailure } = await import('./networkFailure');
  return {
    apiFetch: async (url: string, init?: RequestInit) => {
      const res: unknown = await fetchMock(url, init).catch((error: unknown) => {
        noteNetworkFailure(error);
        throw error;
      });
      if (res instanceof Response) noteFirewallChallenge(res);
      return res;
    },
  };
});

import * as engine from './engine';
import { __resetForTests as resetPulls, pullNow } from './poller';
import { pullState } from './pullState';
import { useSessionStore } from './session/useSession';
import { clearLastSignedInUserId, persistLastSignedInUserId } from './lastSignedInUser';
import {
  ACCOUNT_MISMATCH_CODE,
  DESIGN_SCHEMA_VERSION,
  LAYOUT_SCHEMA_VERSION,
  SYNC_ACCOUNT_HEADER,
} from '@/core/sync/payloadKey';
import { layoutAdapter } from './adapters/layoutAdapter';
import { createDefaultLayout } from '@/core/constants';
import {
  createLayoutEntry,
  loadLayoutAsync,
  loadLibraryAsync,
  saveLayoutAsync,
  saveLayoutWithMetadata,
} from '@/core/storage';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { saveOpenLayout, useLayoutStore, useLibraryStore } from '@/core/store';
import { layoutId } from '@/core/types';
import type { Layout, LayoutId } from '@/core/types';
import { queueCatchUp } from '@/shared/hooks/openLayoutCatchUp';
import { expectOk, resetAllStores } from '@/test/testUtils';

interface MockAdapter extends SyncAdapter {
  triggerChange: (change: AdapterChange) => void;
}

function makeMockAdapter(): MockAdapter {
  let listener: ((c: AdapterChange) => void) | null = null;
  const items = new Map<string, { id: string; payload: unknown; modifiedAt: number }>();
  const adapter: MockAdapter = {
    list: vi.fn(async () => Array.from(items.values())),
    get: vi.fn(async (id: string) => items.get(id) ?? null),
    applyRemote: vi.fn(async (item) => {
      items.set(item.id, item);
    }),
    applyRemoteDelete: vi.fn(async (id: string) => {
      items.delete(id);
    }),
    subscribe: vi.fn((cb) => {
      listener = cb;
      return () => {
        listener = null;
      };
    }),
    triggerChange: (change) => {
      if (change.kind === 'put') {
        items.set(change.id, { id: change.id, payload: { v: 1 }, modifiedAt: change.modifiedAt });
      } else {
        items.delete(change.id);
      }
      listener?.(change);
    },
  };
  return adapter;
}

let layoutsAdapter: MockAdapter;
let designsAdapter: MockAdapter;
let baseplatesAdapter: MockAdapter;
let cutoutItemsAdapter: MockAdapter;
let adapters: SyncAdapters;

beforeEach(async () => {
  resetOutbox();
  resetFirewallChallenge();
  try {
    await clearOutbox();
  } catch {
    /* first test of the file — DB not yet open */
  }
  // resetAllMocks (not clearAllMocks): it also empties mockImplementationOnce
  // queues, so a test that primes a hanging fetch and fails before consuming it
  // can't leak that implementation into the next test as a 30s timeout. The
  // adapter mocks are recreated below, and fetchMock is re-primed after.
  vi.resetAllMocks();
  useSyncStatusStore.getState().reset();
  layoutsAdapter = makeMockAdapter();
  designsAdapter = makeMockAdapter();
  baseplatesAdapter = makeMockAdapter();
  cutoutItemsAdapter = makeMockAdapter();
  // MockAdapter's payload is deliberately untyped (`unknown`) — the engine
  // never inspects payload shape, only `id`/`modifiedAt`. SyncAdapter<Layout
  // |DesignSyncPayload|BaseplatePayload> is assignable to SyncAdapter<unknown>
  // (the concrete payload is assignable to `unknown`), so the reverse cast
  // here is sound, not a type-safety bypass.
  adapters = {
    layouts: layoutsAdapter as LayoutAdapter,
    designs: designsAdapter as DesignAdapter,
    baseplates: baseplatesAdapter as BaseplateAdapter,
    designVersions: baseplatesAdapter as unknown as DesignVersionAdapter,
    folders: baseplatesAdapter as unknown as FolderAdapter,
    cutoutItems: cutoutItemsAdapter as unknown as SyncAdapters['cutoutItems'],
    cutoutFolders: makeMockAdapter() as unknown as SyncAdapters['cutoutFolders'],
    settings: makeMockAdapter() as unknown as SyncAdapters['settings'],
  };
  // Default: every fetch resolves with 200 + empty body.
  fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
});

afterEach(() => {
  engine.stop();
  resetOutbox();
});

async function flush(): Promise<void> {
  // Multiple microtask flushes to settle scheduleDrain → drain → pushOne.
  await new Promise((r) => setTimeout(r, 10));
  await engine.flushNow();
  await new Promise((r) => setTimeout(r, 10));
}

describe('a burst of local changes', () => {
  it('writes the burst together, and reads the outbox a few times for it, not once per write', async () => {
    // Pushes never finish, so only the enqueue path reads the count.
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
    engine.start(adapters);
    await new Promise((r) => setTimeout(r, 10));
    // Every outbox read: the count's, and the drain's look for due entries.
    const reads = vi.spyOn(IDBObjectStore.prototype, 'getAll');

    for (let i = 0; i < 200; i++) {
      layoutsAdapter.triggerChange({ kind: 'put', id: `lay-${i}`, modifiedAt: 1000 + i });
    }

    await vi.waitFor(() => expect(useSyncStatusStore.getState().pendingCount).toBe(200));
    await new Promise((r) => setTimeout(r, 10));
    const readsForBurst = reads.mock.calls.length;
    reads.mockRestore();
    expect(await outboxGetAll()).toHaveLength(200);
    expect(readsForBurst).toBeLessThanOrEqual(3);
  });

  it('settles to idle with nothing pending once every push of a burst succeeds', async () => {
    engine.start(adapters);
    for (let i = 0; i < 40; i++) {
      layoutsAdapter.triggerChange({ kind: 'put', id: `lay-${i}`, modifiedAt: 1000 + i });
    }
    await flush();
    await vi.waitFor(() => expect(useSyncStatusStore.getState().state).toBe('idle'));
    expect(useSyncStatusStore.getState().pendingCount).toBe(0);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(40);
    expect(await outboxGetAll()).toEqual([]);
  });
});

describe('engine.start / stop', () => {
  it('subscribes to every adapter on start', () => {
    engine.start(adapters);
    expect(layoutsAdapter.subscribe).toHaveBeenCalledTimes(1);
    expect(designsAdapter.subscribe).toHaveBeenCalledTimes(1);
  });

  it('start is idempotent', () => {
    engine.start(adapters);
    engine.start(adapters);
    expect(layoutsAdapter.subscribe).toHaveBeenCalledTimes(1);
  });

  it('stop unsubscribes and resets the status store', async () => {
    engine.start(adapters);
    useSyncStatusStore.getState().reportError('boom');
    engine.stop();
    expect(useSyncStatusStore.getState().state).toBe('idle');
    expect(useSyncStatusStore.getState().lastError).toBeUndefined();
  });

  it('stop resets the status left by a sign-in claim before any engine started', () => {
    useSyncStatusStore.getState().beginSync();
    engine.stop();
    expect(useSyncStatusStore.getState().state).toBe('idle');
  });
});

describe('push: PUT happy path', () => {
  it('on local change, sends PUT and clears the outbox on success', async () => {
    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sync/layouts/lay-1',
      expect.objectContaining({ method: 'PUT' })
    );
    const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(body).toEqual({
      layout: { v: 1 },
      modifiedAt: 1000,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });
    expect(await outboxGetAll()).toEqual([]);
  });

  it('uses the design body shape for design adapters', async () => {
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
    await flush();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sync/designs/des-1',
      expect.objectContaining({ method: 'PUT' })
    );
    const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(body).toEqual({
      design: { v: 1 },
      modifiedAt: 2000,
      schemaVersion: DESIGN_SCHEMA_VERSION,
    });
  });

  it('after success, status returns to idle and lastSyncedAt is set', async () => {
    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();
    const s = useSyncStatusStore.getState();
    expect(s.state).toBe('idle');
    expect(s.pendingCount).toBe(0);
    expect(s.lastSyncedAt).toBeGreaterThan(0);
  });

  it.each(['put', 'delete'] as const)(
    'a %s does not hide that this device is short of an item',
    async (kind) => {
      const lastError = { kind: 'baseplates', isDeviceFull: false } as const;
      useSyncStatusStore.getState().reportError(lastError);
      engine.start(adapters);
      layoutsAdapter.triggerChange({ kind, id: 'lay-1', modifiedAt: 1000 });
      await flush();

      expect(await outboxGetAll()).toEqual([]);
      expect(useSyncStatusStore.getState()).toMatchObject({ state: 'error', lastError });
    }
  );

  it('sends a newer snapshot than the entry once, then clears the entry', async () => {
    // The sign-in claim queues an item before the engine subscribes, so a save
    // landing in between moves the item past its entry without a re-enqueue.
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 2000 });
    await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });

    engine.start(adapters);
    await flush();

    const puts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(JSON.parse(puts[0][1].body as string).modifiedAt).toBe(2000);
    expect(await outboxGetAll()).toEqual([]);
  });
});

describe('push: a gated kind', () => {
  it('holds the entry, unsent, while the manifest leaves its kind out', async () => {
    engine.start(adapters);
    cutoutItemsAdapter.triggerChange({ kind: 'put', id: 'clib_1', modifiedAt: 1000 });
    await flush();

    expect(fetchMock).not.toHaveBeenCalled();
    const [entry] = await outboxGetAll();
    expect(entry).toMatchObject({ kind: 'cutoutItems', id: 'clib_1', attempts: 0 });
  });

  it('leaves the sync status idle while it holds the entry', async () => {
    engine.start(adapters);
    cutoutItemsAdapter.triggerChange({ kind: 'put', id: 'clib_1', modifiedAt: 1000 });
    await flush();

    const status = useSyncStatusStore.getState();
    expect(status.pendingCount).toBe(0);
    expect(status.state).not.toBe('syncing');
  });

  it('sends it once a manifest lists the kind', async () => {
    noteServedKinds({ cutoutItems: {}, cutoutFolders: {} });
    engine.start(adapters);
    cutoutItemsAdapter.triggerChange({ kind: 'put', id: 'clib_1', modifiedAt: 1000 });
    await flush();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sync/cutoutItems/clib_1',
      expect.objectContaining({ method: 'PUT' })
    );
    resetServedKinds();
  });
});

describe('push: DELETE', () => {
  it('sends DELETE and treats 404 / 410 as idempotent success', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'delete', id: 'lay-1', modifiedAt: 5000 });
    await flush();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sync/layouts/lay-1',
      expect.objectContaining({ method: 'DELETE' })
    );
    expect(await outboxGetAll()).toEqual([]);
  });

  it('sends the time of a delete that was queued before a reload', async () => {
    await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 5000, op: 'delete' });
    engine.start(adapters);
    await flush();

    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe('DELETE');
    expect(new Headers(init.headers).get('X-Sync-Deleted-At')).toBe('5000');
  });

  describe('that the account refuses for a later edit', () => {
    const stored = { layout: { v: 99 }, modifiedAt: 9000, schemaVersion: 1 };
    const refusal = (body: object) => Response.json(body, { status: 409 });

    it('writes the stored copy to the device, and says nothing', async () => {
      fetchMock.mockResolvedValueOnce(refusal({ stored }));
      engine.start(adapters);
      const events: engine.EngineEvent[] = [];
      engine.onEngineEvent((e) => events.push(e));
      layoutsAdapter.triggerChange({ kind: 'delete', id: 'lay-1', modifiedAt: 5000 });
      await flush();

      const copy = { id: 'lay-1', payload: { v: 99 }, modifiedAt: 9000, schemaVersion: 1 };
      expect(await layoutsAdapter.get('lay-1')).toEqual(copy);
      expect(await outboxGetAll()).toEqual([]);
      expect(events).toEqual([]);
      expect(useSyncStatusStore.getState().state).toBe('idle');
    });

    it('leaves the item to the next pull when the answer has no copy', async () => {
      pullState.lastIndexUpdatedAt = 1000;
      fetchMock.mockResolvedValueOnce(refusal({ stored: null }));
      engine.start(adapters);
      layoutsAdapter.triggerChange({ kind: 'delete', id: 'lay-1', modifiedAt: 5000 });
      await flush();

      expect(await outboxGetAll()).toEqual([]);
      expect(pullState.lastIndexUpdatedAt).toBe(0);
    });
  });
});

describe('items that a pull queues', () => {
  it('go out at once, with no edit to start them', async () => {
    useSessionStore.setState({ status: 'authenticated' });
    await layoutsAdapter.applyRemote({ id: 'mine', payload: { v: 1 }, modifiedAt: 1000 });
    engine.start(adapters);
    await flush();
    pullState.unqueued.add('layouts');
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/sync/manifest'
        ? Response.json({ layouts: {}, indexUpdatedAt: 1000 })
        : Response.json({})
    );

    expect((await pullNow(adapters)).status).toBe('applied');

    await vi.waitFor(async () => expect(await outboxGetAll()).toEqual([]));
    expect(fetchMock).toHaveBeenCalledWith('/api/sync/layouts/mine', expect.anything());
    await vi.waitFor(() =>
      expect(useSyncStatusStore.getState()).toMatchObject({ state: 'idle', pendingCount: 0 })
    );
  });
});

describe('push: 409 conflict', () => {
  it('pulls the stored envelope, applies via adapter, and emits remote-replaced-local', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          stored: { layout: { v: 99 }, modifiedAt: 9000, schemaVersion: 1 },
          indexEntry: { modifiedAt: 9000, sizeBytes: 0 },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } }
      )
    );

    engine.start(adapters);
    const events: engine.EngineEvent[] = [];
    engine.onEngineEvent((e) => events.push(e));

    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    expect(vi.mocked(layoutsAdapter.applyRemote).mock.calls[0][0]).toEqual({
      id: 'lay-1',
      payload: { v: 99 },
      modifiedAt: 9000,
      schemaVersion: 1,
    });
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'remote-replaced-local', kind: 'layouts', id: 'lay-1' })
    );
    expect(await outboxGetAll()).toEqual([]);
  });

  // Opened without its baseplate, a layout loses the link, and with an old one it
  // takes the old settings. Either goes to the account.
  describe('for a layout that names a baseplate', () => {
    beforeEach(() => {
      resetPulls();
      useSessionStore.setState({ status: 'authenticated' });
    });

    interface Account {
      /** The baseplates of the manifest; null for a manifest that cannot be read. */
      baseplates?: Record<string, object> | null;
      layouts?: Record<string, object>;
      layoutTime?: number;
    }

    const serve = ({ baseplates = {}, layouts = {}, layoutTime = 9000 }: Account = {}): void => {
      const layout = { activeBaseplateId: 'bp-1' };
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.startsWith('/api/sync/layouts/') && init?.method === undefined) {
          return Response.json({ envelope: { layout, modifiedAt: layoutTime, schemaVersion: 1 } });
        }
        if (url === '/api/sync/manifest') {
          return baseplates === null
            ? new Response(null, { status: 503 })
            : Response.json({ baseplates, layouts, indexUpdatedAt: 1000 });
        }
        return url.startsWith('/api/sync/baseplates/')
          ? Response.json({ envelope: { baseplate: { v: 2 }, modifiedAt: 800, schemaVersion: 1 } })
          : Response.json(
              { stored: { layout, modifiedAt: layoutTime, schemaVersion: 1 } },
              { status: 409 }
            );
      });
    };
    const conflict = async (
      account?: Account,
      kind: AdapterChange['kind'] = 'put'
    ): Promise<engine.EngineEvent[]> => {
      serve(account);
      engine.start(adapters);
      const events: engine.EngineEvent[] = [];
      engine.onEngineEvent((e) => events.push(e));
      layoutsAdapter.triggerChange({ kind, id: 'lay-1', modifiedAt: 1000 });
      await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(1));
      await flush();
      return events;
    };
    const holdBaseplate = () =>
      baseplatesAdapter.applyRemote({ id: 'bp-1', payload: { v: 1 }, modifiedAt: 500 });
    const cannotStore = () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      vi.mocked(baseplatesAdapter.applyRemote).mockRejectedValue(new Error('cannot store'));
    };
    const inAccount = { 'bp-1': { modifiedAt: 800 } };
    const taken = [{ type: 'remote-replaced-local', id: 'lay-1' }];

    it.each<{ baseplate: string; isHere: boolean; baseplates: Record<string, object> }>([
      { baseplate: 'is current here', isHere: true, baseplates: { 'bp-1': { modifiedAt: 500 } } },
      { baseplate: 'is not in the account either', isHere: false, baseplates: {} },
    ])('takes the layout when the baseplate $baseplate', async ({ isHere, baseplates }) => {
      if (isHere) await holdBaseplate();

      expect(await conflict({ baseplates })).toMatchObject(taken);
      expect(layoutsAdapter.applyRemote).toHaveBeenCalledOnce();
    });

    it('writes a layout that the pull has brought already only once', async () => {
      const layouts = { 'lay-1': { modifiedAt: 9000 } };

      // An edit made between the two writes is not saved yet, so a second one would replace it.
      expect(await conflict({ layouts })).toMatchObject(taken);
      expect(layoutsAdapter.applyRemote).toHaveBeenCalledOnce();
      expect(await outboxGetAll()).toEqual([]);
    });

    it('does not bring back a layout that was deleted after the copy of the answer', async () => {
      const layouts = { 'lay-1': { modifiedAt: 9500, deletedAt: 9500 } };

      expect(await conflict({ layouts })).toEqual([]);
      expect(layoutsAdapter.applyRemoteDelete).toHaveBeenCalledOnce();
      expect(await layoutsAdapter.get('lay-1')).toBeNull();
      expect(await outboxGetAll()).toEqual([]);
    });

    it.each([
      { when: 'after', deletedAt: 9500 },
      { when: 'at the time of', deletedAt: 9000 },
    ])(
      'does not bring back a layout after a refused delete when another device deleted it $when the copy of the answer',
      async ({ deletedAt }) => {
        const layouts = { 'lay-1': { modifiedAt: deletedAt, deletedAt } };

        expect(await conflict({ layouts }, 'delete')).toEqual([]);
        expect(layoutsAdapter.applyRemote).not.toHaveBeenCalled();
        expect(await layoutsAdapter.get('lay-1')).toBeNull();
        expect(await outboxGetAll()).toEqual([]);
      }
    );

    it.each([
      { account: 'still has the layout', entry: { modifiedAt: 9000 } },
      { account: 'has only an older delete', entry: { modifiedAt: 8500, deletedAt: 8500 } },
    ])(
      'brings back the later copy after a refused delete when the account $account',
      async (given) => {
        await conflict({ layouts: { 'lay-1': given.entry } }, 'delete');

        expect(layoutsAdapter.applyRemote).toHaveBeenCalledOnce();
        expect(await layoutsAdapter.get('lay-1')).toMatchObject({ modifiedAt: 9000 });
        expect(await outboxGetAll()).toEqual([]);
      }
    );

    it.each([
      { op: 'put', baseplate: 'is missing here', isHere: false, events: taken },
      { op: 'put', baseplate: 'is older here than in the account', isHere: true, events: taken },
      { op: 'delete', baseplate: 'is missing here', isHere: false, events: [] },
    ] as const)('first gets the baseplate for a $op when it $baseplate', async (given) => {
      const { op, isHere, events } = given;
      if (isHere) await holdBaseplate();
      const heldAtWrite: unknown[] = [];
      vi.mocked(layoutsAdapter.applyRemote).mockImplementation(async () => {
        heldAtWrite.push((await baseplatesAdapter.get('bp-1'))?.payload);
      });

      expect(await conflict({ baseplates: inAccount }, op)).toMatchObject(events);
      expect(heldAtWrite).toEqual([{ v: 2 }]);
      expect(await outboxGetAll()).toEqual([]);
    });

    const cannotBring = [
      {
        why: 'cannot be stored',
        arrange: async () => cannotStore(),
        account: { baseplates: inAccount },
      },
      {
        why: 'cannot be looked up',
        arrange: async () => {
          vi.spyOn(console, 'warn').mockImplementation(() => undefined);
          vi.mocked(baseplatesAdapter.list).mockRejectedValue(new Error('read failed'));
        },
        account: { baseplates: inAccount },
      },
      {
        why: 'may be newer in an account that cannot be read',
        arrange: holdBaseplate,
        account: { baseplates: null },
      },
    ];

    it.each(cannotBring)(
      'leaves the layout to a later pull when the baseplate $why',
      async ({ arrange, account }) => {
        await arrange();

        expect(await conflict(account)).toEqual([]);
        expect(layoutsAdapter.applyRemote).not.toHaveBeenCalled();
        expect(await outboxGetAll()).toEqual([]);
      }
    );

    it('brings back a deleted layout with a later pull when the baseplate cannot be stored', async () => {
      const store = vi.mocked(baseplatesAdapter.applyRemote).getMockImplementation();
      cannotStore();
      const layouts = { 'lay-1': { modifiedAt: 9000 } };
      await conflict({ baseplates: inAccount, layouts }, 'delete');
      expect(layoutsAdapter.applyRemote).not.toHaveBeenCalled();
      expect(await outboxGetAll()).toEqual([]);

      if (store) vi.mocked(baseplatesAdapter.applyRemote).mockImplementation(store);
      await pullNow(adapters);

      expect(await baseplatesAdapter.get('bp-1')).toMatchObject({ payload: { v: 2 } });
      expect(await layoutsAdapter.get('lay-1')).toMatchObject({ modifiedAt: 9000 });
    });

    describe('with the time of the copy here, which a pull skips', () => {
      it.each(cannotBring)(
        'keeps the layout due when the baseplate $why',
        async ({ arrange, account }) => {
          await arrange();

          expect(await conflict({ ...account, layoutTime: 1000 })).toEqual([]);
          expect(layoutsAdapter.applyRemote).not.toHaveBeenCalled();
          expect(await outboxGetAll()).toMatchObject([{ id: 'lay-1', attempts: 0 }]);
        }
      );

      it('takes the layout however often it had to wait, once the baseplate lands', async () => {
        const store = vi.mocked(baseplatesAdapter.applyRemote).getMockImplementation();
        cannotStore();
        const events = await conflict({ baseplates: inAccount, layoutTime: 1000 });
        for (let i = 0; i < MAX_ATTEMPTS; i++) {
          await outboxReschedule('layouts', 'lay-1', 0);
          await flush();
        }
        expect(events).toEqual([]);
        expect(useSyncStatusStore.getState().lastError).toMatchObject({ kind: 'baseplates' });

        if (store) vi.mocked(baseplatesAdapter.applyRemote).mockImplementation(store);
        await outboxReschedule('layouts', 'lay-1', 0);
        await flush();
        expect(events).toMatchObject(taken);
        expect(await outboxGetAll()).toEqual([]);
      });
    });

    it('keeps a delete that is made while a pull reads the list to queue', async () => {
      serve();
      pullState.unqueued.add('layouts');
      // The item has its time from a device whose clock is ahead of this one.
      const item = { id: 'lay-1', payload: {}, modifiedAt: 9000 };
      vi.mocked(layoutsAdapter.list).mockImplementation(async () => {
        await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'delete' });
        return [item];
      });

      await pullNow(adapters);

      expect(await outboxGetAll()).toMatchObject([{ id: 'lay-1', op: 'delete' }]);
    });

    it('goes back to what the pull could not store once the conflict is settled', async () => {
      cannotStore();

      await conflict({ baseplates: inAccount });

      expect(useSyncStatusStore.getState()).toMatchObject({
        state: 'error',
        lastError: { kind: 'baseplates', isDeviceFull: false },
      });
    });
  });

  it.each(['put', 'delete'] as const)('keeps a delete made during the push of a %s', async (op) => {
    const stored = { layout: { v: 99 }, modifiedAt: 2000, schemaVersion: 1 };
    fetchMock.mockImplementationOnce(async () => {
      layoutsAdapter.triggerChange({ kind: 'delete', id: 'lay-1', modifiedAt: 3000 });
      await vi.waitFor(async () =>
        expect(await outboxGetAll()).toMatchObject([{ op: 'delete', modifiedAt: 3000 }])
      );
      return Response.json({ stored }, { status: 409 });
    });
    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: op, id: 'lay-1', modifiedAt: 1000 });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await flush();
    expect(layoutsAdapter.applyRemote).not.toHaveBeenCalled();
    expect(await outboxGetAll()).toEqual([]);
  });

  it('takes the copy of the account for a design whose mesh files are missing here', async () => {
    const mine = { id: 'des-1', payload: { v: 1 }, modifiedAt: 1000 };
    // The push sends references to files that the server has. To read the design, this device needs them.
    designsAdapter.preparePush = async () => ({ status: 'send', item: mine });
    vi.mocked(designsAdapter.get).mockResolvedValue(null);
    const stored = { design: { v: 99 }, modifiedAt: 2000, schemaVersion: 1 };
    fetchMock.mockResolvedValueOnce(Response.json({ stored }, { status: 409 }));
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 1000 });

    await vi.waitFor(() => expect(designsAdapter.applyRemote).toHaveBeenCalledOnce());
    await vi.waitFor(async () => expect(await outboxGetAll()).toEqual([]));
  });

  it('keeps the entry of a later save that the push did not carry, and sends it again', async () => {
    const stored = { layout: { v: 99 }, modifiedAt: 2000, schemaVersion: 1 };
    fetchMock.mockResolvedValueOnce(Response.json({ stored }, { status: 409 }));
    const stale = { id: 'lay-1', payload: { v: 1 }, modifiedAt: 1000 };
    vi.mocked(layoutsAdapter.get).mockResolvedValueOnce(stale);
    vi.mocked(layoutsAdapter.applyRemote).mockImplementationOnce(async (_item, onKeptLocal) =>
      onKeptLocal?.()
    );
    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 3000 });
    await flush();

    expect(await outboxGetAll()).toMatchObject([{ id: 'lay-1', modifiedAt: 3000 }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.waitFor(async () => expect(await outboxGetAll()).toEqual([]), { timeout: 3000 });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string).modifiedAt).toBe(3000);
  });
});

describe('push: 409 after a later local save, with the real layout adapter and storage', () => {
  const [FIRST, BETWEEN, LAST] = [1_000_000, 2_000_000, 3_000_000];
  const named = (name: string): Layout => ({ ...createDefaultLayout(), name });
  let id: LayoutId;
  let events: engine.EngineEvent[];
  /** The server's copy. As on the real server, an older one never replaces it. */
  let server: { name: string; modifiedAt: number };
  let answerPuts: () => void;

  const sentBy = (init: RequestInit): typeof server => {
    const body = JSON.parse(init.body as string);
    return { name: body.layout.name, modifiedAt: body.modifiedAt };
  };
  const puts = (): (typeof server)[] =>
    fetchMock.mock.calls
      .filter(([, init]) => init?.method === 'PUT')
      .map(([, init]) => sentBy(init));

  async function saveAt(name: string, time: number): Promise<void> {
    vi.setSystemTime(time);
    useLayoutStore.getState().importLayout(named(name), id, 'init');
    expectOk(await saveOpenLayout());
  }

  async function expectEverywhere(name: string, modifiedAt: number, open = name): Promise<void> {
    expect(useLayoutStore.getState().layout.name).toBe(open);
    expect((await loadLayoutAsync(id))?.name).toBe(name);
    const entries = (await loadLibraryAsync())?.entries;
    expect(entries?.find((entry) => entry.id === id)?.modifiedAt).toBe(modifiedAt);
  }

  beforeEach(async () => {
    resetAllStores();
    await clearAllData();
    vi.useFakeTimers({ toFake: ['Date'], now: FIRST - 1 });
    const library = useLibraryStore.getState().library;
    const created = expectOk(await createLayoutEntry(named('new'), library, { activate: true }));
    id = layoutId(created.layoutId);
    useLibraryStore.getState().initLibrary(created.library);
    server = { name: 'other device', modifiedAt: BETWEEN };
    const answered = new Promise<void>((resolve) => {
      answerPuts = resolve;
    });
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      await answered;
      const sent = sentBy(init);
      if (sent.modifiedAt < server.modifiedAt) {
        const { name, modifiedAt } = server;
        const stored = { layout: named(name), modifiedAt, schemaVersion: LAYOUT_SCHEMA_VERSION };
        return Response.json({ stored }, { status: 409 });
      }
      server = sent;
      return new Response(null, { status: 200 });
    });
    engine.start({ ...adapters, layouts: layoutAdapter });
    events = [];
    engine.onEngineEvent((e) => events.push(e));
    await saveAt('local-1', FIRST);
    await vi.waitFor(() => expect(puts()).toHaveLength(1));
  });

  afterEach(() => {
    vi.useRealTimers();
    useSessionStore.setState({ status: 'unknown' });
  });

  it('keeps a save made during the upload, and uploads it next', async () => {
    await saveAt('local-2', LAST);
    answerPuts();
    await vi.waitFor(() => expect(puts()).toHaveLength(2));
    await flush();

    await expectEverywhere('local-2', LAST);
    expect(server).toEqual({ name: 'local-2', modifiedAt: LAST });
    expect(events).toEqual([]);
    expect(await outboxGetAll()).toEqual([]);
  });

  it.each([
    { reads: 'has read', open: 'other tab', caughtUp: ['reloaded', 'current'] },
    { reads: 'has not read', open: 'other tab', caughtUp: [null, 'reloaded'] },
    { reads: 'cannot open yet', open: 'unsaved edit', caughtUp: ['conflict', 'conflict'] },
  ])(
    'keeps a save of another tab that this tab $reads, and uploads it next',
    async ({ open, caughtUp: [before, after] }) => {
      if (open === 'unsaved edit') useLayoutStore.getState().importLayout(named(open), id, 'init');
      vi.setSystemTime(LAST);
      const library = useLibraryStore.getState().library;
      expectOk(await saveLayoutWithMetadata(id, named('other tab'), library));
      await outboxEnqueue({ kind: 'layouts', id, modifiedAt: LAST, op: 'put' });
      if (before) expect(await queueCatchUp()).toBe(before);
      answerPuts();

      await vi.waitFor(() => expect(server).toEqual({ name: 'other tab', modifiedAt: LAST }));
      expect(puts()[1]).toEqual(server);
      expect(await queueCatchUp()).toBe(after);
      await expectEverywhere('other tab', LAST, open);
      expect(events).toEqual([]);
      await flush();
      expect(await outboxGetAll()).toEqual([]);
    }
  );

  /** Pulls the server's copy, and runs `meanwhile` while it downloads. */
  async function pullOlderCopy(meanwhile?: () => Promise<void>): Promise<void> {
    resetPulls();
    useSessionStore.setState({ status: 'authenticated' });
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return new Response(null, { status: 200 });
      const times = { modifiedAt: BETWEEN, indexUpdatedAt: BETWEEN };
      if (url === '/api/sync/manifest')
        return Response.json({ layouts: { [id]: times }, ...times });
      await meanwhile?.();
      const envelope = { layout: named('other device'), schemaVersion: LAYOUT_SCHEMA_VERSION };
      return Response.json({ envelope: { ...envelope, ...times } });
    });
    await engine.pullServerChanges();
    expect(fetchMock.mock.lastCall?.[0]).toBe(`/api/sync/layouts/${id}`);
  }

  it('keeps a save made while a pull downloads an older copy', async () => {
    await pullOlderCopy(() => saveAt('local-2', LAST));

    await expectEverywhere('local-2', LAST);
  });

  describe('with a stored document that cannot be read, under a later library time', () => {
    beforeEach(async () => {
      await saveAt('local-2', LAST);
      expectOk(await saveLayoutAsync(id, {} as Layout));
      expect(await loadLayoutAsync(id)).toBeNull();
    });

    it('restores a closed layout from the account', async () => {
      useLayoutStore.getState().importLayout(named('open'), layoutId('open'), 'init');
      await pullOlderCopy();

      await expectEverywhere('other device', BETWEEN, 'open');
    });

    it('keeps the copy in the editor when the layout is open', async () => {
      await pullOlderCopy();

      expect(useLayoutStore.getState().layout.name).toBe('local-2');
    });
  });

  it('still takes a copy that is newer than every local save, and says so', async () => {
    answerPuts();
    await vi.waitFor(() => expect(events).toHaveLength(1));

    expect(events[0]).toEqual({ type: 'remote-replaced-local', kind: 'layouts', id });
    await expectEverywhere('other device', BETWEEN);
    expect(await outboxGetAll()).toEqual([]);
  });
});

describe('push: 410 stale-resurrect blocked', () => {
  it('emits sync-error reason=deleted-elsewhere and clears the outbox entry', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 410 }));

    engine.start(adapters);
    const events: engine.EngineEvent[] = [];
    engine.onEngineEvent((e) => events.push(e));

    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    expect(events).toContainEqual(
      expect.objectContaining({ type: 'sync-error', reason: 'deleted-elsewhere' })
    );
    expect(await outboxGetAll()).toEqual([]);
  });
});

describe('push: 413 quota exceeded', () => {
  it('emits sync-error reason=quota and reports error in status store', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Quota exceeded (count): 101 of 100.' }), {
        status: 413,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    engine.start(adapters);
    const events: engine.EngineEvent[] = [];
    engine.onEngineEvent((e) => events.push(e));

    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    expect(events).toContainEqual(expect.objectContaining({ type: 'sync-error', reason: 'quota' }));
    expect(useSyncStatusStore.getState().state).toBe('error');
  });
});

describe('push: uncaught rejections in fire-and-forget paths', () => {
  it('counts a request that never reached the server as offline', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await new Promise((r) => setTimeout(r, 50));

    expect(useSyncStatusStore.getState().state).toBe('offline');
    expect(useSyncStatusStore.getState().lastError).toContain('Failed to fetch');
  });

  it.each(['put', 'delete'] as const)(
    'sends a %s again by itself once the network is back',
    async (op) => {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      engine.start(adapters);
      layoutsAdapter.triggerChange({ kind: op, id: 'lay-1', modifiedAt: 1000 });
      await vi.waitFor(() => expect(useSyncStatusStore.getState().state).toBe('offline'));

      await vi.waitFor(() => expect(useSyncStatusStore.getState().state).toBe('idle'), {
        timeout: 4_000,
        interval: 50,
      });
      expect(await outboxGetAll()).toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
    10_000
  );

  it('keeps an edit through an outage longer than the attempt budget', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    engine.start(adapters);
    await flush();
    const events: engine.EngineEvent[] = [];
    engine.onEngineEvent((e) => events.push(e));
    await layoutsAdapter.applyRemote({ id: 'lay-1', payload: { v: 1 }, modifiedAt: 1000 });
    await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });

    vi.useFakeTimers({ toFake: ['Date'] });
    const waits: number[] = [];
    try {
      for (let i = 0; i <= MAX_ATTEMPTS; i++) {
        await engine.flushNow();
        const [entry] = await outboxGetAll();
        waits.push(entry.nextAttemptAt - Date.now());
        vi.setSystemTime(entry.nextAttemptAt);
      }
    } finally {
      vi.useRealTimers();
    }

    expect(fetchMock).toHaveBeenCalledTimes(MAX_ATTEMPTS + 1);
    expect(events).toEqual([]);
    expect(waits[0]).toBeLessThan(2_000);
    expect(waits.at(-1)).toBeGreaterThanOrEqual(30_000);
  });

  it('sends the other edits when one cannot be read here, and tries that one again', async () => {
    fetchMock.mockImplementation(async () => new Response('{}', { status: 200 }));
    vi.mocked(designsAdapter.get).mockRejectedValueOnce(new Error('idb closed'));
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 1000 });
    await vi.waitFor(() => expect(useSyncStatusStore.getState().state).toBe('error'));
    expect(useSyncStatusStore.getState().lastError).toContain('idb closed');
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();
    expect((await outboxGetAll()).map((entry) => entry.id)).toEqual(['des-1']);

    await vi.waitFor(() => expect(useSyncStatusStore.getState().state).toBe('idle'), {
      timeout: 4_000,
      interval: 50,
    });
    expect(await outboxGetAll()).toEqual([]);
  }, 10_000);

  it.each([
    new TypeError("Cannot read properties of undefined (reading 'cells')"),
    new DOMException('The transaction was aborted', 'AbortError'),
  ])('does not call a failure on this device offline: %s', async (failure) => {
    vi.mocked(designsAdapter.get).mockRejectedValueOnce(failure);
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 1000 });

    await vi.waitFor(() =>
      expect(useSyncStatusStore.getState()).toMatchObject({
        state: 'error',
        lastError: expect.stringMatching(
          `^Push failed: .*${failure.name === 'TypeError' ? 'cells' : 'aborted'}`
        ),
      })
    );
  });

  it('waits longer each time for a copy of the account that this device cannot store', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({ stored: { layout: { v: 99 }, modifiedAt: 9000 } }, { status: 409 })
    );
    engine.start(adapters);
    await flush();
    await layoutsAdapter.applyRemote({ id: 'lay-1', payload: { v: 1 }, modifiedAt: 1000 });
    vi.mocked(layoutsAdapter.applyRemote).mockRejectedValue(new Error('device full'));
    await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });

    vi.useFakeTimers({ toFake: ['Date'] });
    const waits: number[] = [];
    try {
      for (let i = 0; i < 4; i++) {
        await engine.flushNow();
        const [entry] = await outboxGetAll();
        waits.push(entry.nextAttemptAt - Date.now());
        vi.setSystemTime(entry.nextAttemptAt);
      }
    } finally {
      vi.useRealTimers();
    }

    expect(waits[3]).toBeGreaterThan(waits[0] * 4);
  });

  it('sends an edit by itself after the queue could not be written', async () => {
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    fetchMock.mockImplementation(async () => {
      put.mockImplementation(() => {
        throw new Error('idb closed');
      });
      throw new TypeError('Failed to fetch');
    });
    engine.start(adapters);
    const timers = vi.spyOn(globalThis, 'setTimeout');
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await vi.waitFor(() => expect(useSyncStatusStore.getState().lastError).toContain('idb closed'));
    expect(await outboxGetAll()).toHaveLength(1);

    useSyncStatusStore.setState({ lastError: undefined });
    await expect(engine.flushNow()).resolves.toBeUndefined();
    expect(useSyncStatusStore.getState().lastError).toMatch(/^drain: .*idb closed/);

    put.mockRestore();
    fetchMock.mockImplementation(async () => new Response(null, { status: 200 }));
    const nextLook = timers.mock.calls.find(([, wait]) => Number(wait) >= 1_000)?.[0];
    timers.mockRestore();
    nextLook?.();
    await vi.waitFor(async () => expect(await outboxGetAll()).toEqual([]));
  });

  describe('when the queue does not take an edit', () => {
    const refuseWrites = () =>
      vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
        throw new Error('idb closed');
      });
    const sent = () => fetchMock.mock.calls.map(([url, init]) => [init?.method ?? 'GET', url]);
    /** Makes the edit while the queue refuses writes, and gives the timer that looks again. */
    async function edit(change: AdapterChange): Promise<() => void> {
      const timers = vi.spyOn(globalThis, 'setTimeout');
      const put = refuseWrites();
      layoutsAdapter.triggerChange(change);
      const nextLook = await vi.waitFor(() => {
        const late = timers.mock.calls.find(([, wait]) => Number(wait) >= 1_000)?.[0];
        if (!late) throw new Error('nothing looks at the queue again');
        return late;
      });
      put.mockRestore();
      timers.mockRestore();
      return nextLook;
    }

    beforeEach(async () => {
      fetchMock.mockImplementation(async () => new Response(null, { status: 200 }));
      engine.start(adapters);
      await layoutsAdapter.applyRemote({ id: 'lay-1', payload: { v: 1 }, modifiedAt: 1000 });
      await flush();
    });
    afterEach(() => vi.restoreAllMocks());

    it('sends a save once the queue takes it', async () => {
      const nextLook = await edit({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      expect(useSyncStatusStore.getState().lastError).toContain('idb closed');
      expect(await outboxGetAll()).toEqual([]);

      nextLook();
      await vi.waitFor(() => expect(sent()).toEqual([['PUT', '/api/sync/layouts/lay-1']]));
      await vi.waitFor(() => expect(useSyncStatusStore.getState().state).toBe('idle'));
      expect(useSyncStatusStore.getState().lastError).toBeUndefined();

      await engine.flushNow();
      expect(sent()).toHaveLength(1);
    });

    it('queues an edit once when the queue takes it at once', async () => {
      const put = vi.spyOn(IDBObjectStore.prototype, 'put');
      layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      await vi.waitFor(() => expect(sent()).toHaveLength(1));
      await flush();
      expect(put).toHaveBeenCalledOnce();
    });

    it('reports a deletion, and does not send it later', async () => {
      const nextLook = await edit({ kind: 'delete', id: 'lay-1', modifiedAt: 1000 });
      expect(useSyncStatusStore.getState().lastError).toContain('idb closed');
      expect(await engine.getPendingEntries()).toEqual([]);

      nextLook();
      await engine.flushNow();
      expect(sent()).toEqual([]);
    });

    it('holds back an older deletion of the item, and sends the save over it', async () => {
      await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 900, op: 'delete' });
      await edit({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      const put = refuseWrites();
      const timers = vi.spyOn(globalThis, 'setTimeout');
      await engine.flushNow();
      expect(sent()).toEqual([]);
      // It would be due at once, over and over.
      expect(timers.mock.calls.filter(([, wait]) => Number(wait) < 1_000)).toEqual([]);

      put.mockRestore();
      await engine.flushNow();
      expect(sent()).toEqual([['PUT', '/api/sync/layouts/lay-1']]);
    });

    it('holds back a deletion that is due when the save comes in the same round', async () => {
      await outboxEnqueue({ kind: 'cutoutItems', id: 'cut-1', modifiedAt: 900, op: 'put' });
      await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 900, op: 'delete' });
      const { put } = IDBObjectStore.prototype;
      const write = refuseWrites();
      // The round first puts off the kind that the server does not list.
      write.mockImplementationOnce(function (this: IDBObjectStore, ...args) {
        layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
        return put.apply(this, args);
      });
      await engine.flushNow();
      expect(write).toHaveBeenCalled();
      expect(sent()).toEqual([]);

      write.mockRestore();
      await engine.flushNow();
      expect(sent()).toEqual([['PUT', '/api/sync/layouts/lay-1']]);
    });

    it('keeps it while the queue still refuses it', async () => {
      await edit({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      const put = refuseWrites();
      await engine.flushNow();
      expect(sent()).toEqual([]);
      put.mockRestore();
      await engine.flushNow();
      expect(sent()).toEqual([['PUT', '/api/sync/layouts/lay-1']]);
    });

    it('still sends what is queued already, and looks again', async () => {
      await edit({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      await outboxEnqueue({ kind: 'layouts', id: 'lay-2', modifiedAt: 1000, op: 'delete' });
      const put = refuseWrites();
      await engine.flushNow();
      expect(sent()).toEqual([['DELETE', '/api/sync/layouts/lay-2']]);
      expect(useSyncStatusStore.getState().lastError).toMatch(/^drain: .*idb closed/);

      put.mockRestore();
      await engine.flushNow();
      expect(sent()).toContainEqual(['PUT', '/api/sync/layouts/lay-1']);
    });

    it('sends the item with an older save of it that the queue holds', async () => {
      await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 900, op: 'put' });
      await edit({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      const put = refuseWrites();
      await engine.flushNow();
      expect(sent()).toEqual([['PUT', '/api/sync/layouts/lay-1']]);
      put.mockRestore();
    });

    it('counts as pending until it is sent, in place of the older entry of the item', async () => {
      const pending = async () => (await engine.getPendingEntries()).map(({ id, op }) => [id, op]);
      await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 900, op: 'delete' });
      await edit({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      expect(await pending()).toEqual([['lay-1', 'put']]);
      await engine.flushNow();
      expect(await pending()).toEqual([]);
    });

    it('gives way to a newer edit of the item that the queue takes', async () => {
      await edit({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      fetchMock.mockReturnValue(new Promise(() => undefined));
      layoutsAdapter.triggerChange({ kind: 'delete', id: 'lay-1', modifiedAt: 2000 });
      await vi.waitFor(() => expect(sent()).toEqual([['DELETE', '/api/sync/layouts/lay-1']]));
      expect(await engine.getPendingEntries()).toMatchObject([{ id: 'lay-1', op: 'delete' }]);
    });

    it('gives way to a deletion that the queue takes within the same millisecond', async () => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.now());
      // Another device's clock was ahead when it saved the item.
      await edit({ kind: 'put', id: 'lay-1', modifiedAt: 9_000 });
      layoutsAdapter.triggerChange({ kind: 'delete', id: 'lay-1', modifiedAt: 2000 });
      await layoutsAdapter.applyRemoteDelete('lay-1');
      await vi.waitFor(() => expect(sent()).toEqual([['DELETE', '/api/sync/layouts/lay-1']]));
      expect(await engine.getPendingEntries()).toEqual([]);
    });

    it('sends nothing with the next session when this one ends while the queue is read', async () => {
      await edit({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      const { getAll } = IDBObjectStore.prototype;
      vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementationOnce(function (
        this: IDBObjectStore
      ) {
        void engine.stop();
        return getAll.call(this);
      });
      await engine.flushNow();
      expect(sent()).toEqual([]);
      expect(useSyncStatusStore.getState().state).toBe('idle');
    });

    it('leaves a newer change of the item alone', async () => {
      await edit({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      layoutsAdapter.triggerChange({ kind: 'delete', id: 'lay-1', modifiedAt: 2000 });
      await vi.waitFor(() => expect(sent()).toHaveLength(1));
      await engine.flushNow();
      await flush();
      expect(sent()).toEqual([['DELETE', '/api/sync/layouts/lay-1']]);
    });

    it('leaves a change alone that another tab queued since', async () => {
      await edit({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 900, op: 'delete' });
      await engine.flushNow();
      expect(sent()).toEqual([['DELETE', '/api/sync/layouts/lay-1']]);
    });

    it('does not carry it into the next session', async () => {
      await edit({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      await engine.stop();
      engine.start(adapters);
      await engine.flushNow();
      await flush();
      expect(await outboxGetAll()).toEqual([]);
      expect(sent()).toEqual([]);
    });
  });

  describe('when the session ends while a refusal is handled', () => {
    async function pushing(): Promise<(answer: Response) => void> {
      const { promise, resolve } = Promise.withResolvers<Response>();
      fetchMock.mockReturnValue(promise);
      engine.start(adapters);
      layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
      return resolve;
    }
    afterEach(() => {
      vi.restoreAllMocks();
      expect(useSyncStatusStore.getState()).toMatchObject({ state: 'idle', pendingCount: 0 });
      expect(useSyncStatusStore.getState().lastError).toBeUndefined();
    });

    it('leaves the status and the queue alone when the reason is read after it', async () => {
      const answer = await pushing();
      const refusal = new Response(null, { status: 400 });
      vi.spyOn(refusal, 'json').mockImplementation(async () => {
        await engine.stop();
        return { error: 'bad id' };
      });
      answer(refusal);
      await flush();
      expect(refusal.json).toHaveBeenCalled();
      expect(await outboxGetAll()).toHaveLength(1);
    });

    it.each([400, 429, 500])(
      'leaves the status alone while the queue notes a %i',
      async (status) => {
        const answer = await pushing();
        const { get } = IDBObjectStore.prototype;
        const read = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementationOnce(function (
          this: IDBObjectStore,
          key: IDBKeyRange | IDBValidKey
        ) {
          void engine.stop();
          return get.call(this, key);
        });
        answer(Response.json({ error: 'refused' }, { status }));
        await vi.waitFor(() => expect(read).toHaveBeenCalled());
        await flush();
      }
    );
  });

  it.each([
    ['at the start of the engine', true],
    ['after an edit', false],
  ])('looks at the queue again when it could not be counted %s', async (_, isQueuedBefore) => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 200 }));
    const edit = { kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'delete' } as const;
    if (isQueuedBefore) await outboxEnqueue(edit);
    else {
      engine.start(adapters);
      await flush();
    }
    const timers = vi.spyOn(globalThis, 'setTimeout');
    const read = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(() => {
      throw new Error('idb closed');
    });
    if (isQueuedBefore) engine.start(adapters);
    else layoutsAdapter.triggerChange({ kind: 'delete', id: 'lay-1', modifiedAt: 1000 });
    const nextLook = await vi.waitFor(() => {
      const late = timers.mock.calls.find(([, wait]) => Number(wait) >= 1_000)?.[0];
      expect(late).toBeDefined();
      return late;
    });

    read.mockRestore();
    timers.mockRestore();
    expect(await outboxGetAll()).toHaveLength(1);
    nextLook?.();
    await vi.waitFor(async () => expect(await outboxGetAll()).toEqual([]));
  });

  it('ends in an error when the server refuses the edit for good', async () => {
    fetchMock.mockImplementation(async () => Response.json({ error: 'bad id' }, { status: 400 }));
    engine.start(adapters);
    await layoutsAdapter.applyRemote({ id: 'lay-1', payload: { v: 1 }, modifiedAt: 1000 });
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });

    await vi.waitFor(async () => expect(await outboxGetAll()).toEqual([]));
    await flush();
    expect(useSyncStatusStore.getState()).toMatchObject({
      state: 'error',
      lastError: 'Push failed: bad id',
    });
  });

  it('leaves the status to a pull that is still under way', async () => {
    useSessionStore.setState({ status: 'authenticated' });
    let answer: (res: Response) => void = () => undefined;
    fetchMock.mockImplementation((url: string) =>
      url === '/api/sync/manifest'
        ? new Promise((resolve) => (answer = resolve))
        : Promise.resolve(new Response(null, { status: 410 }))
    );
    engine.start(adapters);
    const pull = pullNow(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await flush();
    expect(await outboxGetAll()).toEqual([]);
    expect(useSyncStatusStore.getState().state).toBe('syncing');

    answer(new Response(null, { status: 304 }));
    await pull;
    expect(useSyncStatusStore.getState().state).toBe('idle');
  });

  it('leaves the status and the queue alone when a request fails after the session ended', async () => {
    let lose: (error: Error) => void = () => undefined;
    fetchMock.mockImplementation(() => new Promise((_, reject) => (lose = reject)));
    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const queued = await outboxGetAll();
    await engine.stop();
    lose(new TypeError('Failed to fetch'));
    await flush();

    expect(await outboxGetAll()).toEqual(queued);
    expect(useSyncStatusStore.getState()).toMatchObject({ state: 'idle', pendingCount: 0 });
    expect(useSyncStatusStore.getState().lastError).toBeUndefined();
  });

  it('settles to idle after a push of an item that another device deleted', async () => {
    fetchMock.mockImplementation(async () => new Response('{}', { status: 410 }));
    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await flush();

    expect(await outboxGetAll()).toEqual([]);
    expect(useSyncStatusStore.getState().state).toBe('idle');
  });

  it('flushNow resolves instead of rejecting when a push fails at the network layer', async () => {
    // useDebouncedPush and useVisibilityFlush call `void flushNow()`, so a
    // drain rejection that flushNow doesn't catch escapes as an unhandled
    // promise rejection.
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    engine.start(adapters);
    // Let the start-time rehydrate drain the (empty) outbox, then seed a due
    // entry directly. Enqueuing off-engine means no scheduled drain competes,
    // so flushNow is the only path that attempts — and fails — this push.
    await new Promise((r) => setTimeout(r, 10));
    await layoutsAdapter.applyRemote({ id: 'lay-1', payload: { v: 1 }, modifiedAt: 1000 });
    await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });

    await expect(engine.flushNow()).resolves.toBeUndefined();
    expect(useSyncStatusStore.getState().lastError).toContain('Failed to fetch');
  });
});

describe('push: firewall challenge', () => {
  it('stops pushing until the page reloads, and keeps every entry queued', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('<html>', { status: 429, headers: { 'x-vercel-mitigated': 'challenge' } })
    );

    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-2', modifiedAt: 1001 });
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const entries = await outboxGetAll();
    expect(entries.map((e) => e.id).sort()).toEqual(['lay-1', 'lay-2']);
    expect(entries.every((e) => e.attempts === 0)).toBe(true);
    expect(useSyncStatusStore.getState().state).toBe('offline');
  });

  it('reports offline when the challenge comes during planning', async () => {
    layoutsAdapter.preparePush = vi.fn(async (id: string) => {
      noteFirewallChallenge(
        new Response('<html>', { status: 429, headers: { 'x-vercel-mitigated': 'challenge' } })
      );
      return { status: 'send' as const, item: { id, payload: { v: 1 }, modifiedAt: 1000 } };
    });

    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await outboxGetAll()).toHaveLength(1);
    expect(useSyncStatusStore.getState().state).toBe('offline');
  });
});

describe('push: 429 rate-limited', () => {
  it('reschedules without bumping attempts, reports offline, and does not give up', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Too many requests' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '5' },
      })
    );

    engine.start(adapters);
    const events: engine.EngineEvent[] = [];
    engine.onEngineEvent((e) => events.push(e));

    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    const entries = await outboxGetAll();
    expect(entries).toHaveLength(1);
    expect(entries[0].attempts).toBe(0);
    expect(entries[0].nextAttemptAt).toBeGreaterThan(Date.now() + 3_000);
    expect(useSyncStatusStore.getState().state).toBe('offline');
    expect(events.filter((e) => e.type === 'sync-error' && e.reason === 'gave-up')).toEqual([]);
  });

  it('falls back to exponential backoff when Retry-After is absent', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 429 }));

    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    const entries = await outboxGetAll();
    expect(entries).toHaveLength(1);
    expect(entries[0].attempts).toBe(0);
    expect(entries[0].nextAttemptAt).toBeGreaterThanOrEqual(Date.now() + 900);
    expect(entries[0].nextAttemptAt).toBeLessThan(Date.now() + 2_000);
  });

  it('bumps the per-(kind,id) rate-limit counter so backoff actually escalates', async () => {
    // Regression: previous impl passed `entry.attempts` to
    // `rateLimitedBackoffMs`, but `rescheduleWithoutAttempt` keeps attempts
    // at 0 — so every 429 retried at ~1s forever. Engine now tracks a
    // separate counter that drives the exponent.
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 429 }));

    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    const counter = engine.__getEngineStateForTests()?.unspentRetries.get('layouts:lay-1');
    expect(counter).toBe(1);
  });

  it('resets the rate-limit counter when a push succeeds', async () => {
    // Seed a counter as if we'd hit several 429s already, then have the
    // next push return 200 and assert the counter is cleared. Easier
    // than chaining 429-then-200 through the real backoff timer.
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    engine.start(adapters);
    engine.__getEngineStateForTests()?.unspentRetries.set('layouts:lay-1', 3);

    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    expect(engine.__getEngineStateForTests()?.unspentRetries.get('layouts:lay-1')).toBeUndefined();
  });

  it('falls back to backoff when Retry-After is 0 (no immediate-retry loop)', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { 'Retry-After': '0' } })
    );

    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    const entries = await outboxGetAll();
    expect(entries).toHaveLength(1);
    expect(entries[0].nextAttemptAt).toBeGreaterThanOrEqual(Date.now() + 900);
  });
});

describe('push: 5xx / network failure', () => {
  it('reschedules with backoff and reports offline', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));

    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    const entries = await outboxGetAll();
    expect(entries).toHaveLength(1);
    expect(entries[0].attempts).toBe(1);
    expect(useSyncStatusStore.getState().state).toBe('offline');
  });
});

describe('push: in-flight serialization', () => {
  it('does not double-send the same item if it is already being pushed', async () => {
    // A plain no-op default (not `null`) sidesteps a tsgo control-flow quirk:
    // narrowing this to a nullable type collapses to `never` at the call
    // site below, since the real reassignment only happens inside the
    // executor closure, which flow analysis can't see as "reachable".
    let resolveFirst: () => void = () => {};
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFirst = () => resolve(new Response(null, { status: 200 }));
        })
    );

    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    // Trigger another change for the same id while the first push is in flight.
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 2000 });

    // Wait until the first push has actually started (a fixed sleep raced the
    // drain timer on loaded CI workers), then give the engine time to wrongly
    // start a second one — it can't, because the first never resolves until we
    // release it below.
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    await new Promise((r) => setTimeout(r, 25));
    // Only the first push should be in flight; second is queued.
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFirst();
    await flush();

    // After the first resolves, the queued change pushes (now with mtime=2000).
    const lastCall = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
    const lastBody = JSON.parse((lastCall[1] as RequestInit).body as string);
    expect(lastBody.modifiedAt).toBe(2000);
  });
});

describe('push: get returns null', () => {
  it('drops the outbox entry when the item disappeared locally before push', async () => {
    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'gone', modifiedAt: 1000 });
    // Simulate the item being deleted between enqueue and drain.
    layoutsAdapter.triggerChange({ kind: 'delete', id: 'gone', modifiedAt: 1001 });
    // Now mock get returning null for `gone`.
    (layoutsAdapter.get as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    await flush();
    // No PUT goes out for the deleted-then-gone item; only the DELETE.
    const puts = fetchMock.mock.calls.filter(
      ([, init]) => (init as RequestInit | undefined)?.method === 'PUT'
    );
    expect(puts.length).toBe(0);
  });
});

describe('push: preparePush', () => {
  function puts(): RequestInit[] {
    return fetchMock.mock.calls
      .map(([, init]) => init as RequestInit)
      .filter((init) => init.method === 'PUT');
  }

  it('sends the item the plan settles on, not the one get reads', async () => {
    designsAdapter.preparePush = vi.fn(async (id: string) => ({
      status: 'send' as const,
      item: { id, payload: { planned: true }, modifiedAt: 2000 },
    }));
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
    await flush();

    expect(JSON.parse(puts()[0].body as string)).toEqual({
      design: { planned: true },
      modifiedAt: 2000,
      schemaVersion: DESIGN_SCHEMA_VERSION,
    });
    expect(designsAdapter.get).not.toHaveBeenCalled();
    expect(await outboxGetAll()).toEqual([]);
  });

  it('sends nothing for a plan that settles after the engine stopped', async () => {
    let settle = (_plan: PushPlan<unknown>): void => undefined;
    designsAdapter.preparePush = vi.fn<NonNullable<SyncAdapter['preparePush']>>(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        })
    );
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
    await vi.waitFor(() => expect(designsAdapter.preparePush).toHaveBeenCalled());

    engine.stop();
    settle({ status: 'send', item: { id: 'des-1', payload: {}, modifiedAt: 2000 } });
    await flush();

    expect(puts()).toEqual([]);
  });

  it('reports nothing for a plan that fails after the engine stopped', async () => {
    let fail = (): void => undefined;
    designsAdapter.preparePush = vi.fn<NonNullable<SyncAdapter['preparePush']>>(
      () =>
        new Promise((_, reject) => {
          fail = () => reject(new Error('mesh upload: session ended'));
        })
    );
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
    await vi.waitFor(() => expect(designsAdapter.preparePush).toHaveBeenCalled());

    engine.stop();
    fail();
    await flush();

    expect(useSyncStatusStore.getState().lastError).toBeUndefined();
    expect(puts()).toEqual([]);
  });

  it('handles no reply that lands after the engine stopped', async () => {
    let answer = (_res: Response): void => undefined;
    fetchMock.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? new Promise<Response>((resolve) => {
            answer = resolve;
          })
        : Promise.resolve(new Response(null, { status: 200 }))
    );
    designsAdapter.preparePush = vi.fn(async (id: string) => ({
      status: 'send' as const,
      item: { id, payload: { v: 1 }, modifiedAt: 2000 },
    }));
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
    await vi.waitFor(() => expect(puts()).toHaveLength(1));

    engine.stop();
    answer(
      new Response(JSON.stringify({ stored: { design: { v: 9 }, modifiedAt: 3000 } }), {
        status: 409,
      })
    );
    await flush();

    expect(designsAdapter.applyRemote).not.toHaveBeenCalled();
  });

  describe('a conflict around the stop', () => {
    const conflictBody = { stored: { design: { v: 9 }, modifiedAt: 3000 } };

    beforeEach(() => {
      designsAdapter.preparePush = vi.fn(async (id: string) => ({
        status: 'send' as const,
        item: { id, payload: { v: 1 }, modifiedAt: 2000 },
      }));
    });

    it('writes nothing for a 409 whose body is read after the stop', async () => {
      let readBody = (): void => undefined;
      fetchMock.mockImplementation((_url: string, init?: RequestInit) =>
        Promise.resolve(
          init?.method === 'PUT'
            ? ({
                ok: false,
                status: 409,
                json: () =>
                  new Promise((resolve) => {
                    readBody = () => resolve(conflictBody);
                  }),
              } as unknown as Response)
            : new Response(null, { status: 200 })
        )
      );
      engine.start(adapters);
      designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
      await vi.waitFor(() => expect(puts()).toHaveLength(1));

      void engine.stop();
      readBody();
      await flush();

      expect(designsAdapter.applyRemote).not.toHaveBeenCalled();
    });

    it('settles a stop once a conflict write already under way has landed', async () => {
      fetchMock.mockImplementation((_url: string, init?: RequestInit) =>
        Promise.resolve(
          new Response(init?.method === 'PUT' ? JSON.stringify(conflictBody) : null, {
            status: init?.method === 'PUT' ? 409 : 200,
          })
        )
      );
      let landWrite = (): void => undefined;
      designsAdapter.applyRemote = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            landWrite = resolve;
          })
      );
      engine.start(adapters);
      designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
      await vi.waitFor(() => expect(designsAdapter.applyRemote).toHaveBeenCalled());

      let settled = false;
      const stopping = engine.stop().then(() => {
        settled = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(settled).toBe(false);

      landWrite();
      await stopping;
    });

    it('reports nothing when the local copy is kept after the stop', async () => {
      fetchMock.mockImplementation(async () => Response.json(conflictBody, { status: 409 }));
      let keepLocal = (): void => undefined;
      designsAdapter.applyRemote = vi.fn<SyncAdapter['applyRemote']>(
        (_item, onKeptLocal) =>
          new Promise((resolve) => {
            keepLocal = () => {
              onKeptLocal?.();
              resolve();
            };
          })
      );
      engine.start(adapters);
      designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 4000 });
      await vi.waitFor(() => expect(designsAdapter.applyRemote).toHaveBeenCalled());

      void engine.stop();
      keepLocal();
      await flush();

      expect(useSyncStatusStore.getState().state).toBe('idle');
    });
  });

  it('still reports a plan that fails while the engine runs', async () => {
    designsAdapter.preparePush = vi.fn<NonNullable<SyncAdapter['preparePush']>>(async () => {
      throw new Error('idb closed');
    });
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
    await flush();

    expect(useSyncStatusStore.getState().lastError).toContain('idb closed');
  });

  it('drops the entry when the plan skips it', async () => {
    designsAdapter.preparePush = vi.fn(async () => ({ status: 'skip' as const }));
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
    await flush();

    expect(puts()).toEqual([]);
    expect(await outboxGetAll()).toEqual([]);
  });

  it('keeps a deferred entry under the failure backoff, then sends it on a later drain', async () => {
    const preparePush = vi
      .fn<NonNullable<SyncAdapter['preparePush']>>()
      .mockResolvedValueOnce({ status: 'defer', reason: 'mesh upload: HTTP 500' })
      .mockImplementation(async (id) => ({
        status: 'send',
        item: { id, payload: { v: 2 }, modifiedAt: 2000 },
      }));
    designsAdapter.preparePush = preparePush;
    engine.start(adapters);
    const events: engine.EngineEvent[] = [];
    engine.onEngineEvent((e) => events.push(e));
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
    await flush();

    expect(puts()).toEqual([]);
    const [entry] = await outboxGetAll();
    expect(entry.attempts).toBe(1);
    expect(entry.nextAttemptAt).toBeGreaterThan(Date.now());
    expect(useSyncStatusStore.getState().state).toBe('offline');
    expect(useSyncStatusStore.getState().lastError).toContain('mesh upload: HTTP 500');
    expect(events).toEqual([]);

    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(entry.nextAttemptAt + 1);
      await engine.flushNow();
    } finally {
      vi.useRealTimers();
    }

    expect(preparePush).toHaveBeenCalledTimes(2);
    expect(puts()).toHaveLength(1);
    expect(await outboxGetAll()).toEqual([]);
  });

  it('wakes for a deferred entry when its backoff ends, not only on the next edit', async () => {
    const preparePush = vi
      .fn<NonNullable<SyncAdapter['preparePush']>>()
      .mockResolvedValueOnce({ status: 'defer', reason: 'mesh upload: HTTP 500' })
      .mockResolvedValueOnce({ status: 'defer', reason: 'mesh upload: HTTP 500' })
      .mockImplementation(async (id) => ({
        status: 'send',
        item: { id, payload: { v: 2 }, modifiedAt: 2000 },
      }));
    designsAdapter.preparePush = preparePush;
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });

    await vi.waitFor(() => expect(puts()).toHaveLength(1), { timeout: 6_000, interval: 50 });
    expect(preparePush).toHaveBeenCalledTimes(3);
  }, 10_000);

  it('waits out a throttled push without spending an attempt', async () => {
    designsAdapter.preparePush = vi.fn(async () => ({
      status: 'throttle' as const,
      retryAfterMs: 30_000,
    }));
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
    await flush();

    expect(puts()).toEqual([]);
    const [entry] = await outboxGetAll();
    expect(entry.attempts).toBe(0);
    expect(entry.nextAttemptAt).toBeGreaterThanOrEqual(Date.now() + 29_000);
    expect(useSyncStatusStore.getState().lastError).toContain('Rate limited');
  });

  it('gives up on a push deferred past the attempt budget, like any failure', async () => {
    designsAdapter.preparePush = vi.fn(async () => ({
      status: 'defer' as const,
      reason: 'mesh upload: HTTP 500',
    }));
    engine.start(adapters);
    await new Promise((r) => setTimeout(r, 10));
    const events: engine.EngineEvent[] = [];
    engine.onEngineEvent((e) => events.push(e));
    await outboxEnqueue({ kind: 'designs', id: 'des-1', modifiedAt: 2000, op: 'put' });

    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        vi.setSystemTime(Date.now() + 10 * 60 * 1000);
        await engine.flushNow();
      }
    } finally {
      vi.useRealTimers();
    }

    expect(events).toContainEqual(
      expect.objectContaining({ type: 'sync-error', reason: 'gave-up', id: 'des-1' })
    );
    expect(await outboxGetAll()).toEqual([]);
  });
});

describe('drain timer', () => {
  function putsTo(id: string): unknown[] {
    return fetchMock.mock.calls.filter(
      ([url, init]) =>
        (url as string).endsWith(`/${id}`) && (init as RequestInit | undefined)?.method === 'PUT'
    );
  }

  async function waitingIds(): Promise<string[]> {
    return (await outboxGetAll()).map((entry) => entry.id).sort();
  }

  it("keeps an entry's earlier retry when a throttle asks for a later drain", async () => {
    let failingStatus = 503;
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/throttled')) {
        await vi.waitFor(async () => {
          const failing = (await outboxGetAll()).find((entry) => entry.id === 'failing');
          expect(failing?.attempts).toBe(1);
        });
        return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
      }
      return new Response(null, { status: failingStatus });
    });
    engine.start(adapters);

    layoutsAdapter.triggerChange({ kind: 'put', id: 'failing', modifiedAt: 1000 });
    layoutsAdapter.triggerChange({ kind: 'put', id: 'throttled', modifiedAt: 1000 });
    await vi.waitFor(async () => {
      const throttled = (await outboxGetAll()).find((entry) => entry.id === 'throttled');
      expect(throttled?.nextAttemptAt).toBeGreaterThan(Date.now() + 50_000);
    });
    failingStatus = 200;

    await vi.waitFor(async () => expect(await waitingIds()).toEqual(['throttled']), {
      timeout: 4_000,
      interval: 50,
    });
    expect(putsTo('failing')).toHaveLength(2);
  }, 10_000);

  it('wakes for an entry due before the drain already waiting', async () => {
    designsAdapter.preparePush = vi.fn(async () => ({
      status: 'throttle' as const,
      retryAfterMs: 60_000,
    }));
    engine.start(adapters);
    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
    await vi.waitFor(async () => {
      const [entry] = await outboxGetAll();
      expect(entry?.nextAttemptAt).toBeGreaterThan(Date.now() + 50_000);
    });

    vi.mocked(layoutsAdapter.get).mockImplementation(async (id) => ({
      id,
      payload: { v: 1 },
      modifiedAt: 1000,
    }));
    await outboxEnqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    await outboxMarkFailure('layouts', 'lay-1');
    await engine.flushNow();

    await vi.waitFor(() => expect(putsTo('lay-1')).toHaveLength(1), {
      timeout: 4_000,
      interval: 50,
    });
    expect(await waitingIds()).toEqual(['des-1']);
  }, 10_000);
});

describe('push: 424 missing dependency', () => {
  function missingResponse(missing: unknown): Response {
    return new Response(JSON.stringify({ error: 'missing', code: 'MESH_MISSING', missing }), {
      status: 424,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  it('hands the adapter what is missing and keeps the entry for a retry', async () => {
    const onMissing = vi.fn();
    designsAdapter.onMissing = onMissing;
    fetchMock.mockResolvedValueOnce(missingResponse(['a'.repeat(64), 7]));
    engine.start(adapters);
    const events: engine.EngineEvent[] = [];
    engine.onEngineEvent((e) => events.push(e));

    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 2000 });
    await flush();

    expect(onMissing).toHaveBeenCalledWith(['a'.repeat(64)]);
    expect(designsAdapter.applyRemote).not.toHaveBeenCalled();
    const entries = await outboxGetAll();
    expect(entries).toHaveLength(1);
    expect(entries[0].attempts).toBe(1);
    expect(events).toEqual([]);
    expect(useSyncStatusStore.getState().state).toBe('offline');
  });

  it('retries an adapter without the hook all the same', async () => {
    fetchMock.mockResolvedValueOnce(missingResponse('not a list'));
    engine.start(adapters);

    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 2000 });
    await flush();

    expect(await outboxGetAll()).toHaveLength(1);
  });
});

describe('pullServerChanges', () => {
  const manifestCalls = (): unknown[][] =>
    fetchMock.mock.calls.filter(([url]) => url === '/api/sync/manifest');

  beforeEach(() => {
    resetPulls();
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', email: 'maker@example.com', provider: 'google' },
    });
  });

  afterEach(() => {
    useSessionStore.setState({ status: 'unknown', user: null });
  });

  it('reads the manifest through the adapters of the engine', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 304 }));
    engine.start(adapters);
    await flush();
    fetchMock.mockClear();

    await engine.pullServerChanges();

    expect(manifestCalls()).toHaveLength(1);
    expect(useSyncStatusStore.getState().state).toBe('idle');
  });

  it('pulls again after a pull that was in flight', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 304 }));
    engine.start(adapters);
    await flush();
    fetchMock.mockClear();

    const earlier = pullNow(adapters);
    await engine.pullServerChanges();
    await earlier;

    expect(manifestCalls()).toHaveLength(2);
  });

  it('does nothing while the engine is off', async () => {
    await engine.pullServerChanges();

    expect(manifestCalls()).toHaveLength(0);
  });

  it('resolves when the manifest fetch fails', async () => {
    engine.start(adapters);
    await flush();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(engine.pullServerChanges()).resolves.toBeUndefined();
    expect(useSyncStatusStore.getState().state).toBe('offline');
  });
});

describe('push: the account of the page', () => {
  const refresh = vi.fn(async () => {});
  const originalRefresh = useSessionStore.getState().refresh;

  beforeEach(() => {
    persistLastSignedInUserId('user-a');
    useSessionStore.setState({ refresh });
  });

  afterEach(() => {
    clearLastSignedInUserId();
    useSessionStore.setState({ refresh: originalRefresh });
  });

  const mismatch = (): Response =>
    new Response(
      JSON.stringify({ error: 'Another account is signed in now.', code: ACCOUNT_MISMATCH_CODE }),
      { status: 409, headers: { 'Content-Type': 'application/json' } }
    );

  const accountOf = (init: unknown): string | null =>
    new Headers((init as RequestInit | undefined)?.headers).get(SYNC_ACCOUNT_HEADER);

  const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT');

  it('names the account in each PUT and DELETE', async () => {
    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    designsAdapter.triggerChange({ kind: 'delete', id: 'des-1', modifiedAt: 1000 });
    await flush();

    const writes = fetchMock.mock.calls.filter(
      ([, init]) => init?.method === 'PUT' || init?.method === 'DELETE'
    );
    expect(writes).toHaveLength(2);
    expect(writes.map(([, init]) => accountOf(init))).toEqual(['user-a', 'user-a']);
  });

  it('keeps a refused PUT in the outbox, spends no attempt, and asks who is signed in', async () => {
    fetchMock.mockResolvedValueOnce(mismatch());
    engine.start(adapters);
    const events: engine.EngineEvent[] = [];
    engine.onEngineEvent((e) => events.push(e));

    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    const entries = await outboxGetAll();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: 'lay-1', op: 'put', attempts: 0 });
    expect(layoutsAdapter.applyRemote).not.toHaveBeenCalled();
    expect(events).toEqual([]);
    expect(refresh).toHaveBeenCalled();
  });

  it('keeps a refused DELETE in the outbox and asks who is signed in', async () => {
    fetchMock.mockResolvedValueOnce(mismatch());
    engine.start(adapters);
    const events: engine.EngineEvent[] = [];
    engine.onEngineEvent((e) => events.push(e));

    layoutsAdapter.triggerChange({ kind: 'delete', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    const entries = await outboxGetAll();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: 'lay-1', op: 'delete', attempts: 0 });
    expect(events).toEqual([]);
    expect(refresh).toHaveBeenCalled();
  });

  it('keeps a design whose mesh upload was refused, and asks who is signed in', async () => {
    designsAdapter.preparePush = vi.fn(async () => ({ status: 'other-account' as const }));
    engine.start(adapters);
    const events: engine.EngineEvent[] = [];
    engine.onEngineEvent((e) => events.push(e));

    designsAdapter.triggerChange({ kind: 'put', id: 'des-1', modifiedAt: 1000 });
    await flush();

    const entries = await outboxGetAll();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: 'des-1', op: 'put', attempts: 0 });
    expect(entries[0].nextAttemptAt).toBeGreaterThan(Date.now());
    expect(puts()).toEqual([]);
    expect(events).toEqual([]);
    expect(refresh).toHaveBeenCalled();
  });

  it('shows the upload as waiting after a refusal', async () => {
    fetchMock.mockResolvedValueOnce(mismatch());
    engine.start(adapters);

    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    expect(useSyncStatusStore.getState().state).toBe('offline');
  });

  it('asks who is signed in once for the refusals that come together', async () => {
    refresh.mockImplementation(() => new Promise<void>((r) => setTimeout(r, 50)));
    fetchMock.mockImplementation(async () => mismatch());
    engine.start(adapters);

    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-2', modifiedAt: 1000 });
    layoutsAdapter.triggerChange({ kind: 'delete', id: 'lay-3', modifiedAt: 1000 });
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('names its own account after another tab noted a later one', async () => {
    engine.start(adapters);
    localStorage.setItem('gflt-last-signed-in-user', 'user-b');

    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();

    expect(puts().map(([, init]) => accountOf(init))).toEqual(['user-a']);
  });

  it('keeps a refused save away from the next account, until the first one is back', async () => {
    fetchMock.mockResolvedValueOnce(mismatch());
    engine.start(adapters);
    layoutsAdapter.triggerChange({ kind: 'put', id: 'lay-1', modifiedAt: 1000 });
    await flush();
    await engine.stop();
    await outboxReschedule('layouts', 'lay-1', 0);
    fetchMock.mockClear();

    persistLastSignedInUserId('user-b');
    engine.start(adapters);
    await flush();
    expect(puts()).toEqual([]);
    expect(useSyncStatusStore.getState()).toMatchObject({ state: 'idle', pendingCount: 0 });
    await engine.stop();

    persistLastSignedInUserId('user-a');
    engine.start(adapters);
    await flush();
    expect(puts().map(([, init]) => accountOf(init))).toEqual(['user-a']);
  });
});
