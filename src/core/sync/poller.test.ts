// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { __resetForTests, endPulls, holdPulls, pullFresh, pullNow } from './poller';
import { pullState, resetPullState } from './pullState';
import { useSessionStore } from './session/useSession';
import { useSyncStatusStore } from './status';
import { __resetForTests as resetFirewallChallenge } from './firewallChallenge';
import { syncPersistError } from './adapters/persistError';
import { getAll as outboxGetAll } from './outbox';
import { ACCOUNT_MISMATCH_CODE, SYNC_ACCOUNT_HEADER } from '@/core/sync/payloadKey';
import { clearLastSignedInUserId, persistLastSignedInUserId } from '@/core/sync/lastSignedInUser';
import { useLibraryStore } from '@/core/store/library';
import { resetAllStores } from '@/test/testUtils';
import { storageCorrupted, storageQuotaExceeded, storageUnavailable } from '@/core/result';
import type { StorageError } from '@/core/result';
import type {
  SyncAdapter,
  SyncAdapters,
  SyncableItem,
  LayoutAdapter,
  DesignAdapter,
  BaseplateAdapter,
  DesignVersionAdapter,
  FolderAdapter,
  SyncKind,
} from './adapters/types';

const fetchMock = vi.fn();
const enqueueMock = vi.hoisted(() => vi.fn(async (_input: unknown) => {}));
const outboxEntries = vi.hoisted(() => ({
  list: [] as Array<{ kind: string; id: string; op?: string }>,
}));

vi.mock('./outbox', () => ({
  enqueueUnlessNewer: (input: unknown) => enqueueMock(input),
  getAll: vi.fn(async () => outboxEntries.list),
  settleProvisional: async () => undefined,
}));

vi.mock('./apiFetch', async () => {
  const { noteFirewallChallenge } = await import('./firewallChallenge');
  return {
    apiFetch: async (url: string, init?: RequestInit) => {
      const res: unknown = await fetchMock(url, init);
      if (res instanceof Response) noteFirewallChallenge(res);
      return res;
    },
  };
});

interface MockAdapter extends SyncAdapter {
  items: Map<string, SyncableItem>;
}

function makeMockAdapter(): MockAdapter {
  const items = new Map<string, SyncableItem>();
  const adapter: MockAdapter = {
    items,
    list: vi.fn(async () => Array.from(items.values())),
    get: vi.fn(async (id: string) => items.get(id) ?? null),
    applyRemote: vi.fn(async (item) => {
      items.set(item.id, item);
    }),
    applyRemoteDelete: vi.fn(async (id) => {
      items.delete(id);
    }),
    subscribe: vi.fn(() => () => {}),
  };
  return adapter;
}

let layouts: MockAdapter;
let designs: MockAdapter;
let baseplates: MockAdapter;
let adapters: SyncAdapters;

beforeEach(() => {
  __resetForTests();
  resetFirewallChallenge();
  vi.clearAllMocks();
  useSyncStatusStore.getState().reset();
  useSessionStore.setState({
    status: 'authenticated',
    user: { userId: 'test-user', email: 'test@example.com', provider: 'google' },
  });
  layouts = makeMockAdapter();
  designs = makeMockAdapter();
  baseplates = makeMockAdapter();
  // MockAdapter's payload is deliberately untyped (`unknown`) — the poller
  // never inspects payload shape, only `id`/`modifiedAt`. SyncAdapter<Layout
  // |DesignSyncPayload|BaseplatePayload> is assignable to SyncAdapter<unknown>
  // (the concrete payload is assignable to `unknown`), so the reverse cast
  // here is sound, not a type-safety bypass.
  adapters = {
    layouts: layouts as LayoutAdapter,
    designs: designs as DesignAdapter,
    baseplates: baseplates as BaseplateAdapter,
    designVersions: baseplates as unknown as DesignVersionAdapter,
    folders: baseplates as unknown as FolderAdapter,
    cutoutItems: baseplates as unknown as SyncAdapters['cutoutItems'],
    cutoutFolders: baseplates as unknown as SyncAdapters['cutoutFolders'],
    settings: baseplates as unknown as SyncAdapters['settings'],
  };
});

function manifestResponse(body: unknown): Response {
  // Default an empty `baseplates` index so fixtures written before the third
  // sync kind still parse; explicit `baseplates` in `body` wins.
  const withDefaults =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? { baseplates: {}, ...(body as Record<string, unknown>) }
      : body;
  return new Response(JSON.stringify(withDefaults), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function envelopeResponse(envelope: unknown, indexEntry: unknown): Response {
  return new Response(JSON.stringify({ envelope, indexEntry }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('pullNow — session gate', () => {
  it('returns "unauthorized" without fetching when session is anonymous', async () => {
    useSessionStore.setState({ status: 'anonymous', user: null });
    const result = await pullNow(adapters);
    expect(result.status).toBe('unauthorized');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns "unauthorized" without fetching when session is unknown', async () => {
    useSessionStore.setState({ status: 'unknown', user: null });
    const result = await pullNow(adapters);
    expect(result.status).toBe('unauthorized');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('pullNow — single-flight + 304 path', () => {
  it('coalesces concurrent calls into one in-flight pull', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 304 }));
    await Promise.all([pullNow(adapters), pullNow(adapters), pullNow(adapters)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns "not-modified" when the server says 304', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 304 }));
    const result = await pullNow(adapters);
    expect(result.status).toBe('not-modified');
    expect(useSyncStatusStore.getState().lastPulledAt).toBeDefined();
  });

  describe('with an upload in the outbox that another tab put there', () => {
    const status = () => {
      const { state, pendingCount } = useSyncStatusStore.getState();
      return { state, pendingCount };
    };

    beforeEach(() => {
      outboxEntries.list = [{ kind: 'layouts', id: 'lay-1' }];
    });

    afterEach(() => {
      outboxEntries.list = [];
    });

    it.each([
      ['a changed manifest', () => manifestResponse({ indexUpdatedAt: 1 })],
      ['a 304', () => new Response(null, { status: 304 })],
    ])('stays syncing after %s until that upload is gone', async (_name, answer) => {
      fetchMock.mockImplementation(async () => answer());
      await pullNow(adapters);
      expect(status()).toEqual({ state: 'syncing', pendingCount: 1 });

      outboxEntries.list = [];
      await pullNow(adapters);
      expect(status()).toEqual({ state: 'idle', pendingCount: 0 });
    });

    it('keeps the last count when the outbox cannot be read', async () => {
      fetchMock.mockImplementation(async () => new Response(null, { status: 304 }));
      await pullNow(adapters);
      vi.mocked(outboxGetAll).mockRejectedValueOnce(new Error('outbox read failed'));

      expect((await pullNow(adapters)).status).toBe('not-modified');
      expect(status()).toEqual({ state: 'syncing', pendingCount: 1 });
    });
  });

  it('returns "unauthorized" on 401', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await pullNow(adapters)).status).toBe('unauthorized');
  });

  it('returns "offline" on network error', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network'));
    expect((await pullNow(adapters)).status).toBe('offline');
  });

  it('returns "offline" on 429 (rate-limit) instead of error', async () => {
    // Regression: pull side was reporting error on 429, diverging from
    // the push side which honors Retry-After and treats 429 as throttling.
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { 'Retry-After': '5' } })
    );
    const result = await pullNow(adapters);
    expect(result.status).toBe('offline');
    expect(useSyncStatusStore.getState().state).toBe('offline');
  });

  it('stops item downloads at a challenge and reports no success', async () => {
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: {
            'lay-1': { modifiedAt: 5000, sizeBytes: 100 },
            'lay-2': { modifiedAt: 5000, sizeBytes: 100 },
          },
          designs: {},
          baseplates: {},
        })
      )
      .mockResolvedValueOnce(
        new Response('<html>', { status: 429, headers: { 'x-vercel-mitigated': 'challenge' } })
      );
    expect((await pullNow(adapters)).status).toBe('offline');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(layouts.applyRemote).not.toHaveBeenCalled();
    expect(useSyncStatusStore.getState().state).toBe('offline');
  });

  it('stops polling after a firewall challenge', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('<html>', { status: 429, headers: { 'x-vercel-mitigated': 'challenge' } })
    );
    expect((await pullNow(adapters)).status).toBe('offline');
    expect((await pullNow(adapters)).status).toBe('offline');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useSyncStatusStore.getState().state).toBe('offline');
  });
});

describe('pullNow: the account of the page', () => {
  const refresh = vi.fn(async () => {});
  const originalRefresh = useSessionStore.getState().refresh;
  const mismatch = (): Response =>
    Response.json({ error: 'Another account', code: ACCOUNT_MISMATCH_CODE }, { status: 409 });
  const twoLayouts = (): Response =>
    manifestResponse({
      layouts: {
        a: { modifiedAt: 1000, sizeBytes: 1 },
        b: { modifiedAt: 1000, sizeBytes: 1 },
      },
      indexUpdatedAt: 1000,
    });
  const layout = (): Response => envelopeResponse({ layout: {}, modifiedAt: 1000 }, {});
  const headersOf = (call: unknown[]): Headers =>
    new Headers((call[1] as RequestInit | undefined)?.headers);

  beforeEach(() => {
    fetchMock.mockReset();
    persistLastSignedInUserId('test-user');
    useSessionStore.setState({ refresh });
  });

  afterEach(() => {
    clearLastSignedInUserId();
    useSessionStore.setState({ refresh: originalRefresh });
  });

  it('names the account in the GET of the manifest and of each item', async () => {
    fetchMock
      .mockResolvedValueOnce(twoLayouts())
      .mockResolvedValueOnce(layout())
      .mockResolvedValueOnce(layout())
      .mockResolvedValueOnce(new Response(null, { status: 304 }));
    await pullNow(adapters);
    await pullNow(adapters);

    const named = fetchMock.mock.calls.map((call) => headersOf(call).get(SYNC_ACCOUNT_HEADER));
    expect(named).toEqual(Array(4).fill('test-user'));
    expect(headersOf(fetchMock.mock.calls[3]).get('If-Modified-Since')).toBe('1000');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('asks who is signed in when the manifest is refused', async () => {
    fetchMock.mockResolvedValueOnce(mismatch());
    expect((await pullNow(adapters)).status).toBe('offline');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(useSyncStatusStore.getState().state).toBe('offline');
  });

  it('stops at a refused item, and reads the whole manifest again later', async () => {
    pullState.unqueued.add('layouts');
    pullState.lastIndexUpdatedAt = 900;
    layouts.items.set('mine', { id: 'mine', payload: {}, modifiedAt: 500 });
    fetchMock.mockResolvedValueOnce(twoLayouts()).mockResolvedValueOnce(mismatch());
    expect((await pullNow(adapters)).status).toBe('offline');
    expect(pullState).toMatchObject({ lastIndexUpdatedAt: 0, hasAnswer: false });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(layouts.applyRemote).not.toHaveBeenCalled();
    expect(enqueueMock).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(useSyncStatusStore.getState().state).toBe('offline');

    fetchMock
      .mockResolvedValueOnce(twoLayouts())
      .mockResolvedValueOnce(layout())
      .mockResolvedValueOnce(layout());
    expect(await pullNow(adapters)).toMatchObject({ status: 'applied', applied: 2 });
    expect(headersOf(fetchMock.mock.calls[2]).has('If-Modified-Since')).toBe(false);
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ id: 'mine' }));
  });
});

describe('diff: only-remote (live)', () => {
  it('downloads and applies via adapter.applyRemote', async () => {
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: { 'lay-1': { modifiedAt: 5000, sizeBytes: 100 } },
          designs: {},
          indexUpdatedAt: 5000,
        })
      )
      .mockResolvedValueOnce(
        envelopeResponse(
          { layout: { v: 1 }, modifiedAt: 5000, schemaVersion: 1 },
          { modifiedAt: 5000, sizeBytes: 100 }
        )
      );

    const result = await pullNow(adapters);
    expect(result.status).toBe('applied');
    expect(result.applied).toBe(1);
    expect(useSyncStatusStore.getState().lastPulledAt).toBeDefined();
    expect(layouts.applyRemote).toHaveBeenCalledWith({
      id: 'lay-1',
      payload: { v: 1 },
      modifiedAt: 5000,
      schemaVersion: 1,
    });
  });
});

describe('a delete that waits in the outbox', () => {
  afterEach(() => {
    outboxEntries.list = [];
    fetchMock.mockReset();
  });

  it.each(['layouts', 'folders'] as const)('does not pull the item back (%s)', async (kind) => {
    outboxEntries.list = [{ kind, id: 'deleted-1', op: 'delete' }];
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: {},
        designs: {},
        [kind]: { 'deleted-1': { modifiedAt: 500, sizeBytes: 10 } },
        indexUpdatedAt: 3,
      })
    );
    fetchMock.mockResolvedValueOnce(
      envelopeResponse(
        { layout: {}, folder: { name: 'Study' }, modifiedAt: 500, schemaVersion: 2 },
        { modifiedAt: 500, sizeBytes: 10 }
      )
    );

    await pullNow(adapters);

    expect(adapters[kind].applyRemote).not.toHaveBeenCalled();
  });

  it('still pulls an item whose waiting change is a put', async () => {
    outboxEntries.list = [{ kind: 'layouts', id: 'lay-1', op: 'put' }];
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { 'lay-1': { modifiedAt: 500, sizeBytes: 10 } },
        designs: {},
        indexUpdatedAt: 3,
      })
    );
    fetchMock.mockResolvedValueOnce(
      envelopeResponse(
        { layout: {}, modifiedAt: 500, schemaVersion: 2 },
        { modifiedAt: 500, sizeBytes: 10 }
      )
    );

    await pullNow(adapters);

    expect(layouts.applyRemote).toHaveBeenCalledTimes(1);
  });

  it('brings a layout that names a baseplate whose delete waits', async () => {
    outboxEntries.list = [{ kind: 'baseplates', id: 'bp-1', op: 'delete' }];
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          baseplates: { 'bp-1': { modifiedAt: 500, sizeBytes: 10 } },
          layouts: { 'lay-1': { modifiedAt: 1000, sizeBytes: 10 } },
          designs: {},
          indexUpdatedAt: 1000,
        })
      )
      .mockResolvedValueOnce(
        envelopeResponse({ layout: { activeBaseplateId: 'bp-1' }, modifiedAt: 1000 }, {})
      );

    await pullNow(adapters);

    expect([...layouts.items.keys()]).toEqual(['lay-1']);
    expect(baseplates.applyRemote).not.toHaveBeenCalled();
  });

  it('reads the full manifest on the next pull', async () => {
    outboxEntries.list = [{ kind: 'layouts', id: 'deleted-1', op: 'delete' }];
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { 'deleted-1': { modifiedAt: 500, sizeBytes: 10 } },
        designs: {},
        indexUpdatedAt: 3,
      })
    );
    fetchMock.mockResolvedValueOnce(
      envelopeResponse(
        { layout: {}, modifiedAt: 500, schemaVersion: 2 },
        { modifiedAt: 500, sizeBytes: 10 }
      )
    );
    await pullNow(adapters);

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 304 }));
    await pullNow(adapters);
    const headers = (fetchMock.mock.calls.at(-1)?.[1] as RequestInit | undefined)?.headers;
    expect(headers).not.toHaveProperty('If-Modified-Since', '3');
  });

  it('reads the full manifest on the next pull when the skip came at a timestamp it already had', async () => {
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 3 })
    );
    await pullNow(adapters);

    outboxEntries.list = [{ kind: 'layouts', id: 'deleted-1', op: 'delete' }];
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { 'deleted-1': { modifiedAt: 500, sizeBytes: 10 } },
        designs: {},
        indexUpdatedAt: 3,
      })
    );
    await pullNow(adapters);

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 304 }));
    await pullNow(adapters);
    const headers = (fetchMock.mock.calls.at(-1)?.[1] as RequestInit | undefined)?.headers;
    expect(headers).not.toHaveProperty('If-Modified-Since', '3');
  });
});

describe('gated kinds: the cutout library', () => {
  let items: MockAdapter;

  beforeEach(() => {
    items = makeMockAdapter();
    adapters = { ...adapters, cutoutItems: items as unknown as SyncAdapters['cutoutItems'] };
    items.items.set('clib_local', { id: 'clib_local', payload: {}, modifiedAt: 100 });
  });

  it('leaves the library alone while the manifest leaves it out', async () => {
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 1 })
    );
    await pullNow(adapters);
    expect(items.list).not.toHaveBeenCalled();
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('pulls the library once listed, and queues what the server lacks only the first time', async () => {
    const listed = () =>
      manifestResponse({
        layouts: {},
        designs: {},
        cutoutFolders: {},
        cutoutItems: { clib_remote: { modifiedAt: 500, sizeBytes: 10 } },
        indexUpdatedAt: 2,
      });
    fetchMock
      .mockResolvedValueOnce(listed())
      .mockResolvedValueOnce(
        envelopeResponse(
          { cutoutItem: { name: 'Wrench' }, modifiedAt: 500, schemaVersion: 1 },
          { modifiedAt: 500, sizeBytes: 10 }
        )
      );

    await pullNow(adapters);
    expect(items.applyRemote).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'clib_remote', payload: { name: 'Wrench' } })
    );
    expect(enqueueMock).toHaveBeenCalledWith({
      kind: 'cutoutItems',
      id: 'clib_local',
      modifiedAt: 100,
      op: 'put',
    });

    enqueueMock.mockClear();
    fetchMock.mockResolvedValueOnce(listed());
    await pullNow(adapters);
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('does not pull back an item whose local change waits in the outbox', async () => {
    outboxEntries.list = [{ kind: 'cutoutItems', id: 'clib_deleted' }];
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: {},
        designs: {},
        cutoutFolders: {},
        cutoutItems: { clib_deleted: { modifiedAt: 500, sizeBytes: 10 } },
        indexUpdatedAt: 3,
      })
    );
    await pullNow(adapters);
    expect(items.applyRemote).not.toHaveBeenCalled();

    // The next pull asks for a full manifest, to read the item again.
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 304 }));
    await pullNow(adapters);
    const headers = (fetchMock.mock.calls.at(-1)?.[1] as RequestInit | undefined)?.headers;
    expect(headers).not.toHaveProperty('If-Modified-Since', '3');
    outboxEntries.list = [];
  });
});

describe('gated kinds: settings', () => {
  let settings: MockAdapter;

  beforeEach(() => {
    settings = makeMockAdapter();
    adapters = { ...adapters, settings: settings as unknown as SyncAdapters['settings'] };
  });

  it('pulls the account copy once listed, and leaves it alone while left out', async () => {
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 1 })
    );
    await pullNow(adapters);
    expect(settings.list).not.toHaveBeenCalled();

    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: {},
          designs: {},
          settings: { print: { modifiedAt: 700, sizeBytes: 20 } },
          indexUpdatedAt: 2,
        })
      )
      .mockResolvedValueOnce(
        envelopeResponse(
          { settings: { splitMode: 'gridLines' }, modifiedAt: 700, schemaVersion: 1 },
          { modifiedAt: 700, sizeBytes: 20 }
        )
      );
    await pullNow(adapters);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/sync/settings/print', { headers: {} });
    expect(settings.applyRemote).toHaveBeenCalledWith({
      id: 'print',
      payload: { splitMode: 'gridLines' },
      modifiedAt: 700,
      schemaVersion: 1,
    });
  });
});

describe('endPulls', () => {
  it('stops a pull in flight before its next write, once the running one lands', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/sync/manifest'
        ? manifestResponse({
            layouts: {
              'lay-1': { modifiedAt: 5000, sizeBytes: 100 },
              'lay-2': { modifiedAt: 5000, sizeBytes: 100 },
            },
            designs: {},
            indexUpdatedAt: 5000,
          })
        : envelopeResponse(
            { layout: { v: 1 }, modifiedAt: 5000, schemaVersion: 1 },
            { modifiedAt: 5000, sizeBytes: 100 }
          )
    );
    let landWrite = (): void => undefined;
    layouts.applyRemote = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          landWrite = resolve;
        })
    );
    const pull = pullNow(adapters);
    await vi.waitFor(() => expect(layouts.applyRemote).toHaveBeenCalledTimes(1));

    let ended = false;
    const ending = endPulls().then(() => {
      ended = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(ended).toBe(false);

    landWrite();
    await ending;
    expect((await pull).status).toBe('offline');
    expect(layouts.applyRemote).toHaveBeenCalledTimes(1);
  });

  it('waits, at a later end, for a write an earlier pull still has in progress', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/sync/manifest'
        ? manifestResponse({
            layouts: { 'lay-1': { modifiedAt: 5000, sizeBytes: 100 } },
            designs: {},
            indexUpdatedAt: 5000,
          })
        : envelopeResponse(
            { layout: { v: 1 }, modifiedAt: 5000, schemaVersion: 1 },
            { modifiedAt: 5000, sizeBytes: 100 }
          )
    );
    const landings: (() => void)[] = [];
    layouts.applyRemote = vi.fn(() => new Promise<void>((resolve) => landings.push(resolve)));
    void pullNow(adapters);
    await vi.waitFor(() => expect(layouts.applyRemote).toHaveBeenCalledTimes(1));
    void endPulls();
    void pullNow(adapters);
    await vi.waitFor(() => expect(layouts.applyRemote).toHaveBeenCalledTimes(2));

    let ended = false;
    const ending = endPulls().then(() => {
      ended = true;
    });
    landings[1]();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(ended).toBe(false);

    landings[0]();
    await ending;
  });

  it('lets an ended pull finish without freeing the slot of the pull after it', async () => {
    const answers: (() => void)[] = [];
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push(() =>
            resolve(manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 1 }))
          );
        })
    );
    const first = pullNow(adapters);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    void endPulls();
    const second = pullNow(adapters);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    answers[0]();
    await first;
    void pullNow(adapters);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    answers[1]();
    expect((await second).status).toBe('applied');
  });

  it('starts no pull while held, and pulls again once released', async () => {
    fetchMock.mockImplementation(async () =>
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 1 })
    );
    const { ended, release } = holdPulls();
    await ended;

    expect((await pullNow(adapters)).status).toBe('unauthorized');
    expect(fetchMock).not.toHaveBeenCalled();

    release();
    expect((await pullNow(adapters)).status).toBe('applied');
  });
});

describe('diff: remote newer than local', () => {
  it('downloads and applies; bumps localMtime', async () => {
    layouts.items.set('lay-1', { id: 'lay-1', payload: { v: 'old' }, modifiedAt: 1000 });
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: { 'lay-1': { modifiedAt: 5000, sizeBytes: 100 } },
          designs: {},
          indexUpdatedAt: 5000,
        })
      )
      .mockResolvedValueOnce(
        envelopeResponse(
          { layout: { v: 'new' }, modifiedAt: 5000, schemaVersion: 1 },
          { modifiedAt: 5000, sizeBytes: 100 }
        )
      );

    const result = await pullNow(adapters);
    expect(result.applied).toBe(1);
    expect(layouts.applyRemote).toHaveBeenCalled();
  });
});

describe('diff: local newer than remote (push handles)', () => {
  it('does NOT pull — the local edit is the source of truth', async () => {
    layouts.items.set('lay-1', { id: 'lay-1', payload: { v: 'newer' }, modifiedAt: 9000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { 'lay-1': { modifiedAt: 1000, sizeBytes: 100 } },
        designs: {},
        indexUpdatedAt: 9000,
      })
    );

    const result = await pullNow(adapters);
    expect(result.applied).toBe(0);
    expect(layouts.applyRemote).not.toHaveBeenCalled();
  });
});

describe('diff: equal mtime', () => {
  it('does nothing', async () => {
    layouts.items.set('lay-1', { id: 'lay-1', payload: { v: 1 }, modifiedAt: 5000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { 'lay-1': { modifiedAt: 5000, sizeBytes: 100 } },
        designs: {},
        indexUpdatedAt: 5000,
      })
    );

    const result = await pullNow(adapters);
    expect(result.applied).toBe(0);
    expect(layouts.applyRemote).not.toHaveBeenCalled();
  });
});

describe('diff: remote tombstone newer than local', () => {
  it('applies the tombstone via applyRemoteDelete', async () => {
    layouts.items.set('lay-1', { id: 'lay-1', payload: { v: 1 }, modifiedAt: 1000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: {
          'lay-1': { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 },
        },
        designs: {},
        indexUpdatedAt: 5000,
      })
    );

    const result = await pullNow(adapters);
    expect(result.applied).toBe(1);
    expect(layouts.applyRemoteDelete).toHaveBeenCalledWith('lay-1', 5000);
  });

  it('brings the new layout before it deletes the one that it replaces', async () => {
    layouts.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: {
            a: { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 },
            b: { modifiedAt: 4000, sizeBytes: 100 },
          },
          designs: {},
          indexUpdatedAt: 5000,
        })
      )
      .mockResolvedValueOnce(
        envelopeResponse(
          { layout: { v: 1 }, modifiedAt: 4000, schemaVersion: 1 },
          { modifiedAt: 4000, sizeBytes: 100 }
        )
      );

    await pullNow(adapters);

    expect(layouts.applyRemoteDelete).toHaveBeenCalledWith('a', 5000);
    expect(vi.mocked(layouts.applyRemote).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(layouts.applyRemoteDelete).mock.invocationCallOrder[0]
    );
  });
});

describe('diff: remote tombstone older than local', () => {
  it('does NOT apply the tombstone — local edit is newer', async () => {
    layouts.items.set('lay-1', { id: 'lay-1', payload: { v: 'fresh' }, modifiedAt: 9000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: {
          'lay-1': { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 },
        },
        designs: {},
        indexUpdatedAt: 9000,
      })
    );

    const result = await pullNow(adapters);
    expect(result.applied).toBe(0);
    expect(layouts.applyRemoteDelete).not.toHaveBeenCalled();
  });
});

describe('diff: remote tombstone at almost the time of the local edit', () => {
  it.each([
    ['removes an item with the same time as the delete', 5000, false],
    ['keeps an item that is 1 ms later than the delete', 5001, true],
  ])('%s', async (_name, modifiedAt, isKept) => {
    layouts.items.set('lay-1', { id: 'lay-1', payload: { v: 1 }, modifiedAt });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { 'lay-1': { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 } },
        designs: {},
        indexUpdatedAt: 5000,
      })
    );

    const result = await pullNow(adapters);

    expect(result.applied).toBe(isKept ? 0 : 1);
    expect(layouts.items.has('lay-1')).toBe(isKept);
  });
});

describe('diff: only-remote tombstone, no local', () => {
  it('does nothing — nothing to delete locally', async () => {
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { 'lay-1': { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 } },
        designs: {},
        indexUpdatedAt: 5000,
      })
    );

    const result = await pullNow(adapters);
    expect(result.applied).toBe(0);
    expect(layouts.applyRemoteDelete).not.toHaveBeenCalled();
  });
});

describe('diff: only-local (no remote entry)', () => {
  it('does NOT apply anything — push handles new items', async () => {
    layouts.items.set('lay-1', { id: 'lay-1', payload: { v: 1 }, modifiedAt: 5000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 5000 })
    );

    const result = await pullNow(adapters);
    expect(result.applied).toBe(0);
  });
});

describe('diff: mixed kinds', () => {
  it('applies layouts and designs independently', async () => {
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: { 'lay-1': { modifiedAt: 1000, sizeBytes: 100 } },
          designs: { 'des-1': { modifiedAt: 2000, sizeBytes: 100 } },
          indexUpdatedAt: 2000,
        })
      )
      .mockResolvedValueOnce(
        envelopeResponse(
          { layout: { v: 1 }, modifiedAt: 1000, schemaVersion: 1 },
          { modifiedAt: 1000, sizeBytes: 100 }
        )
      )
      .mockResolvedValueOnce(
        envelopeResponse(
          { design: { d: 1 }, modifiedAt: 2000, schemaVersion: 1 },
          { modifiedAt: 2000, sizeBytes: 100 }
        )
      );

    const result = await pullNow(adapters);
    expect(result.applied).toBe(2);
    expect(layouts.applyRemote).toHaveBeenCalled();
    expect(designs.applyRemote).toHaveBeenCalled();
  });
});

describe('If-Modified-Since', () => {
  it('first pull omits the header; subsequent pulls send the cached timestamp', async () => {
    fetchMock
      .mockResolvedValueOnce(manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 5000 }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }));

    await pullNow(adapters);
    const firstHeaders = (fetchMock.mock.calls[0][1] as RequestInit).headers as Record<
      string,
      string
    >;
    expect(firstHeaders['If-Modified-Since']).toBeUndefined();

    await pullNow(adapters);
    const secondHeaders = (fetchMock.mock.calls[1][1] as RequestInit).headers as Record<
      string,
      string
    >;
    expect(secondHeaders['If-Modified-Since']).toBe('5000');
  });

  describe('when the tab goes to another list of layouts', () => {
    const goToList = (listId: string): void => {
      const { library, setLibrary } = useLibraryStore.getState();
      setLibrary({ ...library, listId });
    };
    const manifest = (): Response => manifestResponse({ layouts: {}, indexUpdatedAt: 5000 });
    const sentTimes = (): Array<string | null> =>
      fetchMock.mock.calls.map(([, init]) =>
        new Headers((init as RequestInit).headers).get('If-Modified-Since')
      );

    beforeEach(() => {
      resetAllStores();
      goToList('first');
    });

    it('omits the header once', async () => {
      fetchMock.mockImplementation(async () => manifest());
      await pullNow(adapters);
      goToList('second');
      await pullNow(adapters);
      await pullNow(adapters);
      expect(sentTimes()).toEqual([null, null, '5000']);
    });

    it('omits the header after a pull that was under way at that time', async () => {
      fetchMock.mockImplementationOnce(async () => {
        goToList('second');
        return manifest();
      });
      fetchMock.mockImplementation(async () => manifest());
      await pullNow(adapters);
      await pullNow(adapters);
      await pullNow(adapters);
      expect(sentTimes()).toEqual([null, null, '5000']);
    });
  });
});

describe('envelope fetch failure', () => {
  it('skips items whose envelope fetch fails, applies the rest', async () => {
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: {
            good: { modifiedAt: 1000, sizeBytes: 100 },
            bad: { modifiedAt: 1000, sizeBytes: 100 },
          },
          designs: {},
          indexUpdatedAt: 1000,
        })
      )
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(
        envelopeResponse(
          { layout: { v: 1 }, modifiedAt: 1000, schemaVersion: 1 },
          { modifiedAt: 1000, sizeBytes: 100 }
        )
      );

    const result = await pullNow(adapters);
    expect(result.applied).toBe(1);
  });
  const oneLayout = () =>
    manifestResponse({
      layouts: { 'lay-1': { modifiedAt: 1000, sizeBytes: 100 } },
      designs: {},
      indexUpdatedAt: 1000,
    });
  const manifestHeaders = (call: number) =>
    (fetchMock.mock.calls[call][1] as RequestInit).headers as Record<string, string>;

  it.each([
    ['a 503', () => Promise.resolve(new Response(null, { status: 503 }))],
    ['a 429', () => Promise.resolve(new Response(null, { status: 429 }))],
    ['a network error', () => Promise.reject(new Error('network'))],
    [
      'a cut-off body',
      () =>
        Promise.resolve(
          new Response('{"envelope":{"layout"', {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        ),
    ],
  ])(
    'reads the manifest again after %s, so the next pull fetches the item',
    async (_label, fail) => {
      fetchMock
        .mockResolvedValueOnce(oneLayout())
        .mockImplementationOnce(fail)
        .mockResolvedValueOnce(oneLayout())
        .mockResolvedValueOnce(
          envelopeResponse(
            { layout: { v: 1 }, modifiedAt: 1000, schemaVersion: 1 },
            { modifiedAt: 1000, sizeBytes: 100 }
          )
        );

      expect((await pullNow(adapters)).applied).toBe(0);
      const second = await pullNow(adapters);

      expect(manifestHeaders(2)['If-Modified-Since']).toBeUndefined();
      expect(second.applied).toBe(1);
      expect(layouts.applyRemote).toHaveBeenCalledTimes(1);
    }
  );

  it('reads the whole manifest again after a retry, even at an unchanged timestamp', async () => {
    fetchMock
      .mockResolvedValueOnce(manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 1000 }))
      // A 200 at the same timestamp, as when a newly served kind changes the answer.
      .mockResolvedValueOnce(oneLayout())
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(oneLayout())
      .mockResolvedValueOnce(
        envelopeResponse(
          { layout: { v: 1 }, modifiedAt: 1000, schemaVersion: 1 },
          { modifiedAt: 1000, sizeBytes: 100 }
        )
      );

    await pullNow(adapters);
    await pullNow(adapters);
    const third = await pullNow(adapters);

    expect(manifestHeaders(1)['If-Modified-Since']).toBe('1000');
    expect(manifestHeaders(3)['If-Modified-Since']).toBeUndefined();
    expect(third.applied).toBe(1);
  });

  // The server marks a body that its CDN still serves from before a newer save.
  describe('an item marked as stale', () => {
    const manifestOf = (modifiedAt: number) =>
      manifestResponse({
        layouts: { 'lay-1': { modifiedAt, sizeBytes: 100 } },
        designs: {},
        indexUpdatedAt: modifiedAt,
      });
    const version = (v: number, modifiedAt: number) =>
      envelopeResponse(
        { layout: { v }, modifiedAt, schemaVersion: 1 },
        { modifiedAt, sizeBytes: 100 }
      );
    const stale = (response: Response) => {
      response.headers.set('X-Sync-Stale', '1');
      return response;
    };

    it('is stored when it is newer than the local copy, and the next pull gets the current one', async () => {
      layouts.items.set('lay-1', {
        id: 'lay-1',
        payload: { v: 1 },
        modifiedAt: 1000,
        schemaVersion: 1,
      });
      fetchMock
        .mockResolvedValueOnce(manifestOf(3000))
        .mockResolvedValueOnce(stale(version(2, 2000)))
        .mockResolvedValueOnce(manifestOf(3000))
        .mockResolvedValueOnce(version(3, 3000));

      expect((await pullNow(adapters)).applied).toBe(1);
      expect(layouts.items.get('lay-1')).toMatchObject({ payload: { v: 2 }, modifiedAt: 2000 });
      expect(pullState.lastIndexUpdatedAt).toBe(0);
      expect(useSyncStatusStore.getState().lastPulledAt).toBeUndefined();

      await pullNow(adapters);
      expect(manifestHeaders(2)['If-Modified-Since']).toBeUndefined();
      expect(layouts.items.get('lay-1')).toMatchObject({ payload: { v: 3 }, modifiedAt: 3000 });
      expect(pullState.lastIndexUpdatedAt).toBe(3000);
    });

    it.each([
      ['the same as', 1000],
      ['older than', 2500],
    ])('is not written when it is %s the local copy', async (_name, localModifiedAt) => {
      const local = {
        id: 'lay-1',
        payload: { mine: true },
        modifiedAt: localModifiedAt,
        schemaVersion: 1,
      };
      layouts.items.set('lay-1', local);
      fetchMock
        .mockResolvedValueOnce(manifestOf(3000))
        .mockResolvedValueOnce(stale(version(1, 1000)))
        .mockResolvedValueOnce(manifestOf(3000))
        .mockResolvedValueOnce(version(3, 3000));

      expect((await pullNow(adapters)).applied).toBe(0);
      expect(layouts.applyRemote).not.toHaveBeenCalled();
      expect(layouts.items.get('lay-1')).toEqual(local);
      expect(pullState.lastIndexUpdatedAt).toBe(0);

      await pullNow(adapters);
      expect(layouts.items.get('lay-1')).toMatchObject({ payload: { v: 3 }, modifiedAt: 3000 });
    });

    it('is not written over an edit that lands during the download', async () => {
      const edited = { id: 'lay-1', payload: { mine: true }, modifiedAt: 2500, schemaVersion: 1 };
      layouts.items.set('lay-1', { ...edited, payload: { v: 1 }, modifiedAt: 1000 });
      fetchMock.mockResolvedValueOnce(manifestOf(3000)).mockImplementationOnce(async () => {
        layouts.items.set('lay-1', edited);
        return stale(version(2, 2000));
      });

      expect((await pullNow(adapters)).applied).toBe(0);
      expect(layouts.items.get('lay-1')).toEqual(edited);
      expect(pullState.lastIndexUpdatedAt).toBe(0);
    });

    it('makes no write for an account that signs out while the local copies are read again', async () => {
      fetchMock
        .mockResolvedValueOnce(manifestOf(3000))
        .mockResolvedValueOnce(stale(version(2, 2000)));
      vi.mocked(layouts.list)
        .mockResolvedValueOnce([])
        .mockImplementationOnce(async () => {
          void endPulls();
          return [];
        });

      await pullNow(adapters);
      expect(layouts.applyRemote).not.toHaveBeenCalled();
    });

    // A layout that opens with an older baseplate takes its older settings.
    it.each([
      ['has no copy of it', undefined],
      ['has the same older copy', 1000],
    ])(
      'holds a layout until its baseplate is current, when the device %s',
      async (_name, savedHere) => {
        const manifest = () =>
          manifestResponse({
            baseplates: { 'bp-1': { modifiedAt: 2000, sizeBytes: 100 } },
            layouts: { 'lay-1': { modifiedAt: 1000, sizeBytes: 100 } },
            designs: {},
            indexUpdatedAt: 2000,
          });
        const plateAt = (modifiedAt: number) =>
          envelopeResponse({ baseplate: { v: modifiedAt }, modifiedAt, schemaVersion: 1 }, {});
        const layout = () =>
          envelopeResponse({ layout: { activeBaseplateId: 'bp-1' }, modifiedAt: 1000 }, {});
        if (savedHere !== undefined) {
          baseplates.items.set('bp-1', { id: 'bp-1', payload: {}, modifiedAt: savedHere });
        }

        fetchMock
          .mockResolvedValueOnce(manifest())
          .mockResolvedValueOnce(stale(plateAt(1000)))
          .mockResolvedValueOnce(layout());
        await pullNow(adapters);
        expect(baseplates.items.get('bp-1')?.modifiedAt).toBe(1000);
        expect(layouts.items.size).toBe(0);

        fetchMock
          .mockResolvedValueOnce(manifest())
          .mockResolvedValueOnce(plateAt(2000))
          .mockResolvedValueOnce(layout());
        await pullNow(adapters);
        expect(baseplates.items.get('bp-1')?.modifiedAt).toBe(2000);
        expect([...layouts.items.keys()]).toEqual(['lay-1']);
      }
    );

    // The server stops the mark after a few minutes, so no layout waits forever.
    it('releases the layout for an older baseplate that the server no longer marks', async () => {
      fetchMock
        .mockResolvedValueOnce(
          manifestResponse({
            baseplates: { 'bp-1': { modifiedAt: 2000, sizeBytes: 100 } },
            layouts: { 'lay-1': { modifiedAt: 1000, sizeBytes: 100 } },
            designs: {},
            indexUpdatedAt: 2000,
          })
        )
        .mockResolvedValueOnce(envelopeResponse({ baseplate: {}, modifiedAt: 1000 }, {}))
        .mockResolvedValueOnce(
          envelopeResponse({ layout: { activeBaseplateId: 'bp-1' }, modifiedAt: 1000 }, {})
        );
      await pullNow(adapters);
      expect([...layouts.items.keys()]).toEqual(['lay-1']);
    });
  });

  it('records a pull only once no download waits for a retry', async () => {
    fetchMock
      .mockResolvedValueOnce(oneLayout())
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(oneLayout())
      .mockResolvedValueOnce(
        envelopeResponse(
          { layout: { v: 1 }, modifiedAt: 1000, schemaVersion: 1 },
          { modifiedAt: 1000, sizeBytes: 100 }
        )
      );

    await pullNow(adapters);
    expect(useSyncStatusStore.getState().lastPulledAt).toBeUndefined();
    await pullNow(adapters);
    expect(useSyncStatusStore.getState().lastPulledAt).toBeTypeOf('number');
  });

  it('moves past a 404, so a blob the index lists but storage lacks is not fetched every poll', async () => {
    fetchMock
      .mockResolvedValueOnce(oneLayout())
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }));

    await pullNow(adapters);
    await pullNow(adapters);

    expect(manifestHeaders(2)['If-Modified-Since']).toBe('1000');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('a failure on this device', () => {
  const PAYLOAD_KEYS: Record<string, string> = {
    baseplates: 'baseplate',
    layouts: 'layout',
    designs: 'design',
    cutoutItems: 'cutoutItem',
    settings: 'settings',
  };

  /** Lists each id, saved at 1000, and serves every item it lists. `parts` go into a payload. */
  function serve(ids: Record<string, readonly string[]>, parts: Record<string, object> = {}): void {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/sync/manifest') {
        const kinds = Object.entries(ids).map(([kind, list]) => [
          kind,
          Object.fromEntries(list.map((id) => [id, { modifiedAt: 1000, sizeBytes: 100 }])),
        ]);
        return manifestResponse({
          ...(Object.fromEntries(kinds) as Record<string, unknown>),
          indexUpdatedAt: 1000,
        });
      }
      const [, , , kind, id] = url.split('/');
      return envelopeResponse(
        { [PAYLOAD_KEYS[kind]]: { id, ...parts[id] }, modifiedAt: 1000, schemaVersion: 1 },
        { modifiedAt: 1000, sizeBytes: 100 }
      );
    });
  }

  /** `errorFor` gives the error of an id that cannot be stored. */
  function failWrites(adapter: MockAdapter, errorFor: (id: string) => Error | undefined): void {
    vi.mocked(adapter.applyRemote).mockImplementation(async (item) => {
      const error = errorFor(item.id);
      if (error) throw error;
      adapter.items.set(item.id, item);
    });
  }

  const downloads = (kind: string) =>
    fetchMock.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.startsWith(`/api/sync/${kind}/`));
  const manifestHeaders = () =>
    (
      fetchMock.mock.calls.filter(([url]) => url === '/api/sync/manifest').at(-1)?.[1] as
        | RequestInit
        | undefined
    )?.headers;
  const status = () => useSyncStatusStore.getState();
  const persistError = (error: StorageError) => syncPersistError('saveDesign', 'x', error);
  const badItem = () => new TypeError('bad item');

  function expectFailedPull(result: Awaited<ReturnType<typeof pullNow>>, kind: SyncKind): void {
    expect(result).toEqual({ status: 'error' });
    expect(status().state).toBe('error');
    expect(status().lastError).toEqual({ kind, isDeviceFull: false });
    expect(status().lastPulledAt).toBeUndefined();
    expect(pullState.lastIndexUpdatedAt).toBe(0);
  }

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fetchMock.mockReset();
  });

  it('applies the next item and the next kinds after one that cannot be stored', async () => {
    serve({ baseplates: ['bad', 'good'], layouts: ['lay-1'], designs: ['des-1'] });
    failWrites(baseplates, (id) => (id === 'bad' ? badItem() : undefined));

    expectFailedPull(await pullNow(adapters), 'baseplates');
    expect([...baseplates.items.keys()]).toEqual(['good']);
    expect([...layouts.items.keys()]).toEqual(['lay-1']);
    expect([...designs.items.keys()]).toEqual(['des-1']);
  });

  it('gets the item, and clears the error, once it can be stored', async () => {
    serve({ layouts: ['lay-1'] });
    failWrites(layouts, () => badItem());
    await pullNow(adapters);

    failWrites(layouts, () => undefined);
    expect(await pullNow(adapters)).toMatchObject({ status: 'applied', applied: 1 });
    expect(manifestHeaders()).not.toHaveProperty('If-Modified-Since');
    expect(status()).toMatchObject({ state: 'idle', lastError: undefined });
    expect(status().lastPulledAt).toBeTypeOf('number');
    expect(pullState.lastIndexUpdatedAt).toBe(1000);
  });

  it('applies the next delete after one that fails', async () => {
    for (const id of ['a', 'b']) layouts.items.set(id, { id, payload: {}, modifiedAt: 100 });
    const gone = { modifiedAt: 1000, sizeBytes: 0, deletedAt: 1000 };
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: { a: gone, b: gone }, indexUpdatedAt: 1000 })
    );
    vi.mocked(layouts.applyRemoteDelete).mockRejectedValueOnce(badItem());

    expectFailedPull(await pullNow(adapters), 'layouts');
    expect([...layouts.items.keys()]).toEqual(['a']);
  });

  it('skips only the kind whose local items cannot be read', async () => {
    serve({ baseplates: ['bp-1'], layouts: ['lay-1'], designs: ['des-1'] });
    vi.mocked(layouts.list).mockRejectedValueOnce(new Error('read failed'));

    expectFailedPull(await pullNow(adapters), 'layouts');
    expect(downloads('layouts')).toEqual([]);
    expect([...baseplates.items.keys()]).toEqual(['bp-1']);
    expect([...designs.items.keys()]).toEqual(['des-1']);
  });

  it('queues what a sign-in could not queue before it reports success', async () => {
    serve({ layouts: ['lay-1'] });
    await pullNow(adapters);
    layouts.items.set('mine', { id: 'mine', payload: {}, modifiedAt: 100 });
    layouts.items.set('starter', { id: 'starter', payload: {}, modifiedAt: 100 });
    layouts.isUntouched = (item) => item.id === 'starter';
    pullState.unqueued.add('layouts');
    enqueueMock.mockRejectedValueOnce(new Error('outbox write failed'));

    const failed = await pullNow(adapters);
    expect(failed).toEqual({ status: 'error' });
    expect(manifestHeaders()).not.toHaveProperty('If-Modified-Since');
    expect(status().lastError).toEqual({ kind: 'layouts', isDeviceFull: false });

    enqueueMock.mockClear();
    expect((await pullNow(adapters)).status).toBe('applied');
    expect(enqueueMock.mock.calls).toEqual([
      [{ kind: 'layouts', id: 'mine', modifiedAt: 100, op: 'put' }],
    ]);
    expect(status()).toMatchObject({ state: 'idle', lastError: undefined });

    enqueueMock.mockClear();
    await pullNow(adapters);
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('tells the engine about what it queued before a later item failed', async () => {
    serve({ layouts: [] });
    for (const id of ['a', 'b']) layouts.items.set(id, { id, payload: {}, modifiedAt: 100 });
    pullState.unqueued.add('layouts');
    const onQueued = vi.fn();
    pullState.onQueued = onQueued;
    enqueueMock
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('outbox write failed'));

    expectFailedPull(await pullNow(adapters), 'layouts');
    expect(onQueued).toHaveBeenCalledOnce();
    expect([...pullState.unqueued]).toEqual(['layouts']);

    pullState.onQueued = null;
  });

  it('names the first failure, once for each pull', async () => {
    serve({ layouts: ['lay-1', 'lay-2'], designs: ['des-1'] });
    failWrites(layouts, (id) => new Error(`no ${id}`));
    failWrites(designs, (id) => new Error(`no ${id}`));

    expectFailedPull(await pullNow(adapters), 'layouts');
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ kind: 'layouts', id: 'lay-1' })
    );
  });

  it('asks again after a manifest that was cut off', async () => {
    serve({ layouts: [] });
    await pullNow(adapters);
    fetchMock.mockResolvedValueOnce(new Response('{"layouts":{"lay-1"', { status: 200 }));

    expect(await pullNow(adapters)).toEqual({ status: 'offline' });
    expect(status().state).toBe('offline');
    expect(layouts.list).toHaveBeenCalledTimes(1);

    serve({ layouts: ['lay-1'] });
    expect(await pullNow(adapters)).toMatchObject({ status: 'applied', applied: 1 });
    expect(manifestHeaders()).toHaveProperty('If-Modified-Since', '1000');
  });

  describe('a layout that names a baseplate', () => {
    const plate = (id: string) => ({ activeBaseplateId: id });
    const full = () => persistError(storageQuotaExceeded());

    it('waits, alone and with one download, until this device can store the baseplate', async () => {
      serve(
        { baseplates: ['bad', 'good'], layouts: ['on-bad', 'on-good', 'on-none'] },
        { 'on-bad': plate('bad'), 'on-good': plate('good') }
      );
      failWrites(baseplates, (id) => (id === 'bad' ? badItem() : undefined));

      for (let pull = 0; pull < 2; pull++) {
        expectFailedPull(await pullNow(adapters), 'baseplates');
        expect([...layouts.items.keys()]).toEqual(['on-good', 'on-none']);
        expect(downloads('layouts')).toHaveLength(3);
      }

      failWrites(baseplates, () => undefined);
      expect((await pullNow(adapters)).status).toBe('applied');
      expect(layouts.items.get('on-bad')?.payload).toMatchObject(plate('bad'));
      expect(pullState.lastIndexUpdatedAt).toBe(1000);
    });

    it('waits for a baseplate that the pull did not reach', async () => {
      serve({ baseplates: ['a', 'b'], layouts: ['on-b', 'on-none'] }, { 'on-b': plate('b') });
      failWrites(baseplates, full);

      await pullNow(adapters);
      expect(downloads('baseplates')).toEqual(['/api/sync/baseplates/a']);
      expect([...layouts.items.keys()]).toEqual(['on-none']);
    });

    it('waits for a baseplate whose download failed in a way that can pass', async () => {
      serve({ baseplates: ['bp-1'], layouts: ['lay-1'] }, { 'lay-1': plate('bp-1') });
      const answer = fetchMock.getMockImplementation();
      let code = 503;
      fetchMock.mockImplementation(async (url: string) =>
        url.endsWith('/bp-1') && code !== 200 ? new Response(null, { status: code }) : answer?.(url)
      );

      expect((await pullNow(adapters)).status).toBe('applied');
      expect(layouts.items.size).toBe(0);
      expect(pullState.lastIndexUpdatedAt).toBe(0);

      // The account lists the baseplate and has no copy, so no pull can bring it.
      code = 404;
      await pullNow(adapters);
      expect([...layouts.items.keys()]).toEqual(['lay-1']);
      expect(pullState.lastIndexUpdatedAt).toBe(1000);
    });

    it('does not wait for a baseplate that is here or that the account does not have', async () => {
      serve(
        { baseplates: ['here', 'bad'], layouts: ['on-here', 'on-unlisted'] },
        { 'on-here': plate('here'), 'on-unlisted': plate('unlisted') }
      );
      baseplates.items.set('here', { id: 'here', payload: {}, modifiedAt: 1000 });
      failWrites(baseplates, badItem);

      await pullNow(adapters);
      expect([...layouts.items.keys()]).toEqual(['on-here', 'on-unlisted']);
    });

    describe('when the baseplates stop before one that is here', () => {
      const stops: Array<[string, string[], () => Error]> = [
        ['a refused write', ['bad'], full],
        ['three failures in a row', ['bad-1', 'bad-2', 'bad-3'], badItem],
      ];
      const stopBefore = (failing: readonly string[], error: () => Error, savedHere: number) => {
        serve({ baseplates: [...failing, 'here'], layouts: ['lay-1'] }, { 'lay-1': plate('here') });
        baseplates.items.set('here', { id: 'here', payload: {}, modifiedAt: savedHere });
        layouts.items.set('lay-1', { id: 'lay-1', payload: {}, modifiedAt: 500 });
        failWrites(baseplates, (id) => (failing.includes(id) ? error() : undefined));
      };

      it.each(stops)('does not wait when that one is current, after %s', async (_n, bad, error) => {
        stopBefore(bad, error, 1000);

        expect(await pullNow(adapters)).toEqual({ status: 'error' });
        expect(downloads('baseplates')).toHaveLength(bad.length);
        expect(layouts.items.get('lay-1')).toMatchObject({ modifiedAt: 1000 });
      });

      it.each(stops)(
        'waits when that one is an older version, after %s',
        async (_n, bad, error) => {
          stopBefore(bad, error, 500);

          expect(await pullNow(adapters)).toEqual({ status: 'error' });
          expect(layouts.items.get('lay-1')).toMatchObject({ modifiedAt: 500 });
        }
      );
    });

    it('is off the waiting list once it is stored', async () => {
      serve({ baseplates: ['bad'], layouts: ['lay-1'] }, { 'lay-1': plate('bad') });
      failWrites(baseplates, badItem);
      await pullNow(adapters);
      expect(pullState.waitingLayouts.get('lay-1')?.baseplate).toBe('bad');
      expect([...pullState.missingBaseplates]).toEqual(['bad']);

      failWrites(baseplates, () => undefined);
      await pullNow(adapters);
      expect(pullState.waitingLayouts.size).toBe(0);
      expect(pullState.missingBaseplates.size).toBe(0);
    });

    it.each(['download', 'write'])(
      'stays on the list of the next session when a pull of the one before ends its %s',
      async (step) => {
        serve({ layouts: ['lay-1'] });
        const nextSession = () => {
          resetPullState();
          pullState.waitingLayouts.set('lay-1', { modifiedAt: 1000, baseplate: 'bad' });
        };
        if (step === 'write') {
          vi.mocked(layouts.applyRemote).mockImplementationOnce(async () => nextSession());
        } else {
          const answer = fetchMock.getMockImplementation();
          fetchMock.mockImplementation(async (url: string) => {
            if (url.endsWith('/lay-1')) nextSession();
            return answer?.(url);
          });
        }

        await pullNow(adapters);
        expect(pullState.waitingLayouts.get('lay-1')?.baseplate).toBe('bad');
      }
    );

    it('is read again when it changes while it waits', async () => {
      serve({ baseplates: ['bad'], layouts: ['lay-1'] }, { 'lay-1': plate('bad') });
      failWrites(baseplates, badItem);
      await pullNow(adapters);

      fetchMock.mockImplementation(async (url: string) =>
        url === '/api/sync/manifest'
          ? manifestResponse({
              baseplates: { bad: { modifiedAt: 1000, sizeBytes: 100 } },
              layouts: { 'lay-1': { modifiedAt: 2000, sizeBytes: 100 } },
              indexUpdatedAt: 2000,
            })
          : envelopeResponse({ layout: { id: 'lay-1' }, baseplate: {}, modifiedAt: 2000 }, {})
      );
      await pullNow(adapters);
      expect([...layouts.items.keys()]).toEqual(['lay-1']);
    });
  });

  describe('the cost of going on', () => {
    const domExceptionParent = Object.getPrototypeOf(DOMException.prototype) as object;

    afterEach(() => {
      Object.setPrototypeOf(DOMException.prototype, domExceptionParent);
    });

    it.each([
      ['a full disk', persistError(storageQuotaExceeded())],
      ['storage that is not available', persistError(storageUnavailable('indexedDB'))],
      [
        'a write that the browser refuses',
        persistError(storageUnavailable('indexedDB', new DOMException('closing', 'AbortError'))),
      ],
      ['a full disk with no storage code', new Error('The quota has been exceeded.')],
    ])('stops the kind at once for %s', async (_name, error) => {
      // In a browser a DOMException is an Error, and in jsdom it is not.
      Object.setPrototypeOf(DOMException.prototype, Error.prototype);
      serve({ layouts: ['a', 'b', 'c'], designs: ['des-1'] });
      failWrites(layouts, () => error);

      expect(await pullNow(adapters)).toEqual({ status: 'error' });
      expect(downloads('layouts')).toEqual(['/api/sync/layouts/a']);
      expect([...designs.items.keys()]).toEqual(['des-1']);
    });

    // The design store reports an error in the item as storage that is not available.
    it.each([
      ['a corrupted item', persistError(storageCorrupted('a'))],
      [
        'an item that the store cannot read',
        persistError(storageUnavailable('indexedDB', badItem())),
      ],
    ])('goes on with the kind after %s', async (_name, error) => {
      serve({ designs: ['a', 'b'] });
      failWrites(designs, (id) => (id === 'a' ? error : undefined));

      expect(await pullNow(adapters)).toEqual({ status: 'error' });
      expect([...designs.items.keys()]).toEqual(['b']);
    });

    it('stops the kind after three failures in a row', async () => {
      serve({ layouts: ['a', 'b', 'c', 'd', 'e'], designs: ['des-1'] });
      failWrites(layouts, () => badItem());

      expect(await pullNow(adapters)).toEqual({ status: 'error' });
      expect(downloads('layouts')).toHaveLength(3);
      expect([...designs.items.keys()]).toEqual(['des-1']);
    });

    it('counts only the failures since the last item that was stored', async () => {
      serve({ layouts: ['bad-1', 'bad-2', 'good-1', 'bad-3', 'bad-4', 'good-2'] });
      failWrites(layouts, (id) => (id.startsWith('bad') ? badItem() : undefined));

      await pullNow(adapters);
      expect([...layouts.items.keys()]).toEqual(['good-1', 'good-2']);
    });
  });

  // An item that is not on this device can be one whose delete waits.
  it('pulls nothing while the waiting deletes cannot be read, and everything after that', async () => {
    serve({ baseplates: ['bp-1'], layouts: ['lay-1'], designs: ['des-1'] });
    vi.mocked(outboxGetAll).mockRejectedValueOnce(new Error('outbox read failed'));

    expectFailedPull(await pullNow(adapters), 'baseplates');
    const pulled = [baseplates, layouts, designs];
    for (const adapter of pulled) expect(adapter.applyRemote).not.toHaveBeenCalled();

    expect(await pullNow(adapters)).toMatchObject({ status: 'applied', applied: 3 });
    for (const adapter of pulled) expect(adapter.applyRemote).toHaveBeenCalledTimes(1);
  });

  it('writes nothing more, and reports nothing, for an account that signs out during a failure', async () => {
    serve({ baseplates: ['bp-1', 'bp-2'], layouts: ['lay-1'], designs: ['des-1'] });
    vi.mocked(baseplates.applyRemote).mockImplementationOnce(async () => {
      void endPulls();
      throw badItem();
    });

    expect(await pullNow(adapters)).toEqual({ status: 'offline' });
    expect(baseplates.applyRemote).toHaveBeenCalledTimes(1);
    expect(layouts.applyRemote).not.toHaveBeenCalled();
    expect(designs.applyRemote).not.toHaveBeenCalled();
    expect(status().state).not.toBe('error');
    expect(console.warn).not.toHaveBeenCalled();
  });

  describe('in a gated kind', () => {
    let items: MockAdapter;
    let settings: MockAdapter;

    beforeEach(() => {
      items = makeMockAdapter();
      settings = makeMockAdapter();
      adapters = {
        ...adapters,
        cutoutItems: items as unknown as SyncAdapters['cutoutItems'],
        settings: settings as unknown as SyncAdapters['settings'],
      };
      serve({ cutoutItems: ['clib-1'], settings: ['print'] });
    });

    it('pulls nothing of a kind whose waiting changes cannot be read', async () => {
      vi.mocked(outboxGetAll)
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(new Error('outbox read failed'));

      expectFailedPull(await pullNow(adapters), 'cutoutItems');
      expect(items.applyRemote).not.toHaveBeenCalled();
      expect([...settings.items.keys()]).toEqual(['print']);
    });

    it('asks for no whole manifest for what waits in a kind that is switched off', async () => {
      await pullNow(adapters);
      items.items.set('clib-local', { id: 'clib-local', payload: {}, modifiedAt: 100 });
      pullState.unqueued.add('cutoutItems');
      serve({ settings: ['print'] });
      await pullNow(adapters);
      expect([...pullState.unqueued]).toEqual(['cutoutItems']);

      await pullNow(adapters);
      expect(manifestHeaders()).toHaveProperty('If-Modified-Since');
    });

    it('goes on when a local item cannot be queued', async () => {
      items.items.set('clib-local', { id: 'clib-local', payload: {}, modifiedAt: 100 });
      enqueueMock.mockRejectedValueOnce(new Error('outbox write failed'));

      expectFailedPull(await pullNow(adapters), 'cutoutItems');
      expect(items.items.has('clib-1')).toBe(true);
      expect([...settings.items.keys()]).toEqual(['print']);

      enqueueMock.mockClear();
      expect((await pullNow(adapters)).status).toBe('applied');
      expect(enqueueMock).toHaveBeenCalledExactlyOnceWith({
        kind: 'cutoutItems',
        id: 'clib-local',
        modifiedAt: 100,
        op: 'put',
      });

      enqueueMock.mockClear();
      await pullNow(adapters);
      expect(enqueueMock).not.toHaveBeenCalled();
    });
  });
});

describe('a pull while a sign-in merge runs', () => {
  it('starts once the merge ends, so that it cannot bring back what an older manifest said', async () => {
    fetchMock.mockImplementation(async () => manifestResponse({ indexUpdatedAt: 1000 }));
    let end = (): void => undefined;
    pullState.claiming = new Promise<void>((resolve) => {
      end = resolve;
    });
    const pull = pullNow(adapters);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchMock).not.toHaveBeenCalled();

    end();
    expect((await pull).status).toBe('applied');
  });

  it('does not start for an account that signs out during the merge', async () => {
    let end = (): void => undefined;
    pullState.claiming = new Promise<void>((resolve) => {
      end = resolve;
    });
    const pull = pullNow(adapters);
    await endPulls();
    end();

    expect((await pull).status).toBe('offline');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('pullFresh', () => {
  it('starts its pull after the pull in flight ends', async () => {
    let endFirst: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        endFirst = resolve;
      })
    );
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 304 }));

    const first = pullNow(adapters);
    const fresh = pullFresh(adapters);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    endFirst(new Response(null, { status: 304 }));
    expect((await first).status).toBe('not-modified');
    expect((await fresh).status).toBe('not-modified');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('pulls at once with no pull in flight', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 304 }));
    expect((await pullFresh(adapters)).status).toBe('not-modified');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
