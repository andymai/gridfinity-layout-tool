// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import {
  __resetForTests,
  cancelClaims,
  runClaim,
  type AccountMismatchPrompt,
  type ClaimResult,
} from './claim';
import { EVENTS_STORE, eventDb } from '@/core/storage/backends/eventDb';
import { _resetAppDataCleared, beginDataClear, isPageLeaving } from '@/core/storage/dataCleared';
import { isWipePending } from '@/core/storage/pendingWipe';
import { queueLibraryWrite } from '@/core/store';
import { useSyncStatusStore } from './status';
import { pullState, resetPullState } from './pullState';
import { resetServedKinds } from './servedKinds';
import { ACCOUNT_MISMATCH_CODE, SYNC_ACCOUNT_HEADER } from '@/core/sync/payloadKey';
import { useSessionStore } from '@/core/sync/session/useSession';
import type {
  SyncAdapter,
  SyncAdapters,
  SyncableItem,
  LayoutAdapter,
  DesignAdapter,
  BaseplateAdapter,
  DesignVersionAdapter,
  FolderAdapter,
} from './adapters/types';

const fetchMock = vi.fn();
const enqueueMock = vi.fn();
const clearOutboxMock = vi.fn();
const discardDeletesMock = vi.fn();
const listenMock = vi.fn();
const listedAts: number[] = [];
const outboxEntries: { list: { kind: string; id: string; op: string }[] } = { list: [] };
const outboxReadError: { current: Error | null } = { current: null };

vi.mock('./apiFetch', () => ({
  apiFetch: (url: string, init?: RequestInit) => fetchMock(url, init),
}));

vi.mock('./outbox', () => ({
  enqueueUnlessNewer: (input: unknown, listedAt: number) => {
    listedAts.push(listedAt);
    return enqueueMock(input);
  },
  clearAll: () => clearOutboxMock(),
  discardDeletesOfNoAccount: () => discardDeletesMock(),
  getAll: async () => {
    if (outboxReadError.current) throw outboxReadError.current;
    return outboxEntries.list;
  },
  isDeleteQueued: async () => false,
  settleProvisional: async () => undefined,
}));

vi.mock('./engine', () => ({ listen: (heard: SyncAdapters) => listenMock(heard) }));

interface MockAdapter extends SyncAdapter {
  items: Map<string, SyncableItem>;
}

function makeAdapter(): MockAdapter {
  const items = new Map<string, SyncableItem>();
  return {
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
}

let layouts: MockAdapter;
let designs: MockAdapter;
let baseplates: MockAdapter;
let adapters: SyncAdapters;
const promptMergeMock: AccountMismatchPrompt = vi.fn(async () => 'merge' as const);
const promptDiscardMock: AccountMismatchPrompt = vi.fn(async () => 'discard' as const);

beforeEach(() => {
  __resetForTests();
  _resetAppDataCleared();
  useSyncStatusStore.getState().reset();
  vi.clearAllMocks();
  localStorage.clear();
  layouts = makeAdapter();
  designs = makeAdapter();
  baseplates = makeAdapter();
  // MockAdapter's payload is deliberately untyped (`unknown`) — runClaim's
  // diff/merge logic never inspects payload shape, only `id`/`modifiedAt`.
  // SyncAdapter<Layout|DesignSyncPayload|BaseplatePayload> is assignable to
  // SyncAdapter<unknown> (the concrete payload is assignable to `unknown`),
  // so the reverse cast here is sound, not a type-safety bypass.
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
  fetchMock.mockReset();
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

function envelopeResponse(envelope: unknown): Response {
  return new Response(JSON.stringify({ envelope, indexEntry: {} }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function ctx(
  overrides: Partial<Parameters<typeof runClaim>[0]> = {}
): Parameters<typeof runClaim>[0] {
  return {
    adapters,
    userId: 'user-1',
    newAccountLabel: 'a@example.com',
    promptAccountMismatch: promptMergeMock,
    ...overrides,
  };
}

describe('runClaim — single-flight', () => {
  it('coalesces concurrent runs for the same userId into one', async () => {
    fetchMock.mockResolvedValue(manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 }));
    const [a, b] = await Promise.all([runClaim(ctx()), runClaim(ctx())]);
    expect(a).toBe(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not coalesce concurrent runs for different userIds', async () => {
    fetchMock.mockResolvedValue(manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 }));
    const [a, b] = await Promise.all([
      runClaim(ctx({ userId: 'user-1' })),
      runClaim(ctx({ userId: 'user-2' })),
    ]);
    expect(a).toEqual({ status: 'cancelled' });
    expect(b.status).toBe('merged');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('runClaim: the account of the page', () => {
  const refresh = vi.fn(async () => {});
  const originalRefresh = useSessionStore.getState().refresh;
  const mismatch = (): Response =>
    Response.json({ error: 'Another account', code: ACCOUNT_MISMATCH_CODE }, { status: 409 });

  beforeEach(() => {
    resetPullState();
    useSessionStore.setState({ refresh });
    layouts.items.set('mine', { id: 'mine', payload: {}, modifiedAt: 500 });
  });

  afterEach(() => {
    resetPullState();
    useSessionStore.setState({ refresh: originalRefresh });
  });

  function serveTwoLayouts(item: (url: string) => Response): void {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/sync/manifest'
        ? manifestResponse({
            layouts: {
              a: { modifiedAt: 1000, sizeBytes: 1 },
              b: { modifiedAt: 1000, sizeBytes: 1 },
            },
            indexUpdatedAt: 1000,
          })
        : item(url)
    );
  }

  it('names the account in the GET of the manifest and of each item', async () => {
    serveTwoLayouts(() => envelopeResponse({ layout: {}, modifiedAt: 1000 }));
    expect((await runClaim(ctx())).status).toBe('merged');

    const named = fetchMock.mock.calls.map(([, init]) =>
      new Headers((init as RequestInit | undefined)?.headers).get(SYNC_ACCOUNT_HEADER)
    );
    expect(named).toEqual(['user-1', 'user-1', 'user-1']);
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([
    ['manifest', () => fetchMock.mockImplementation(async () => mismatch()), 1],
    ['first item', () => serveTwoLayouts(mismatch), 2],
  ])('stops at a refused %s, and asks who is signed in', async (_name, serve, requests) => {
    serve();
    expect((await runClaim(ctx())).status).toBe('error');

    expect(fetchMock).toHaveBeenCalledTimes(requests);
    expect(layouts.applyRemote).not.toHaveBeenCalled();
    expect(enqueueMock).not.toHaveBeenCalled();
    expect([...pullState.unqueued].sort()).toEqual(Object.keys(adapters).sort());
    expect(useSyncStatusStore.getState().state).toBe('offline');
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('runClaim — cancellation', () => {
  /** A cloud with one layout, whose first envelope fetch waits for `answer`. */
  function heldCloud(): { answer: () => void } {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let envelopes = 0;
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/sync/manifest') {
        return manifestResponse({
          layouts: { a: { modifiedAt: 1000, sizeBytes: 100 } },
          designs: {},
          indexUpdatedAt: 1000,
        });
      }
      envelopes++;
      if (envelopes === 1) await held;
      return envelopeResponse({ layout: { v: 1 }, modifiedAt: 1000 });
    });
    return { answer: release };
  }

  it('stops a claim cancelled during a fetch before it writes anything', async () => {
    const { answer } = heldCloud();
    const claim = runClaim(ctx());
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    cancelClaims();
    answer();

    expect(await claim).toEqual({ status: 'cancelled' });
    expect(layouts.applyRemote).not.toHaveBeenCalled();
  });

  it('ends as cancelled, reporting nothing, when a write fails after the cancel', async () => {
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: { a: { modifiedAt: 1000, sizeBytes: 100 } },
          designs: {},
          indexUpdatedAt: 1000,
        })
      )
      .mockResolvedValueOnce(envelopeResponse({ layout: { v: 1 }, modifiedAt: 1000 }));
    let failWrite = (): void => undefined;
    layouts.applyRemote = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          failWrite = () => reject(new Error('idb closed'));
        })
    );
    const claim = runClaim(ctx());
    await vi.waitFor(() => expect(layouts.applyRemote).toHaveBeenCalled());

    const cancelling = cancelClaims();
    failWrite();
    await cancelling;

    expect(await claim).toEqual({ status: 'cancelled' });
    expect(useSyncStatusStore.getState().lastError).toBeUndefined();
  });

  it('leaves the status alone when cancelled before it begins', async () => {
    const claim = runClaim(ctx());
    void cancelClaims();

    expect(await claim).toEqual({ status: 'cancelled' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useSyncStatusStore.getState().state).toBe('idle');
  });

  it('keeps the status of the claim that replaced it, after that claim finishes', async () => {
    const { answer } = heldCloud();
    const first = runClaim(ctx({ userId: 'user-1' }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    expect((await runClaim(ctx({ userId: 'user-2' }))).status).toBe('merged');
    useSyncStatusStore.getState().reportError('push failed');
    answer();

    expect(await first).toEqual({ status: 'cancelled' });
    expect(useSyncStatusStore.getState().state).toBe('error');
  });

  it('holds the next claim back until the cleanup after a cancel has run', async () => {
    fetchMock.mockResolvedValue(manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 }));
    let finishCleanup = (): void => undefined;
    void cancelClaims(
      () =>
        new Promise<void>((resolve) => {
          finishCleanup = resolve;
        })
    );
    const next = runClaim(ctx({ userId: 'user-2' }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchMock).not.toHaveBeenCalled();

    finishCleanup();
    expect((await next).status).toBe('merged');
  });

  it('runs the next claim after a cleanup that failed', async () => {
    fetchMock.mockResolvedValue(manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 }));
    const failed = cancelClaims(() => Promise.reject(new Error('idb closed')));

    await expect(failed).rejects.toThrow('idb closed');
    expect((await runClaim(ctx({ userId: 'user-2' }))).status).toBe('merged');
  });

  it('settles a cancel only once the write it caught in progress has landed', async () => {
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: { a: { modifiedAt: 1000, sizeBytes: 100 } },
          designs: {},
          indexUpdatedAt: 1000,
        })
      )
      .mockResolvedValueOnce(envelopeResponse({ layout: { v: 1 }, modifiedAt: 1000 }));
    let landWrite = (): void => undefined;
    const written: string[] = [];
    layouts.applyRemote = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          landWrite = () => {
            written.push('a');
            resolve();
          };
        })
    );
    const claim = runClaim(ctx());
    await vi.waitFor(() => expect(layouts.applyRemote).toHaveBeenCalled());

    let cancelSettled = false;
    const cancelling = cancelClaims().then(() => {
      cancelSettled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cancelSettled).toBe(false);

    landWrite();
    await cancelling;
    expect(written).toEqual(['a']);
    expect(await claim).toEqual({ status: 'cancelled' });
  });

  it('holds back the next claim behind a cancelled write nobody awaited', async () => {
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: { a: { modifiedAt: 1000, sizeBytes: 100 } },
          designs: {},
          indexUpdatedAt: 1000,
        })
      )
      .mockResolvedValueOnce(envelopeResponse({ layout: { v: 1 }, modifiedAt: 1000 }))
      .mockResolvedValue(manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 }));
    let landWrite = (): void => undefined;
    layouts.applyRemote = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          landWrite = resolve;
        })
    );
    void runClaim(ctx({ userId: 'user-1' }));
    await vi.waitFor(() => expect(layouts.applyRemote).toHaveBeenCalled());

    void cancelClaims();
    const next = runClaim(ctx({ userId: 'user-2' }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    landWrite();
    expect((await next).status).toBe('merged');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("cancels the previous account's claim when another account signs in", async () => {
    const { answer } = heldCloud();
    const first = runClaim(ctx({ userId: 'user-1' }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    const second = runClaim(ctx({ userId: 'user-2' }));
    answer();

    expect(await first).toEqual({ status: 'cancelled' });
    expect((await second).status).toBe('merged');
    expect(layouts.applyRemote).toHaveBeenCalledTimes(1);
  });
});

describe('runClaim — gated kinds', () => {
  it('queues with the time from before the list was read, so a later change stays', async () => {
    const layouts = makeAdapter();
    layouts.items.set('lay-1', { id: 'lay-1', payload: {}, modifiedAt: 1000 });
    const reads: number[] = [];
    vi.spyOn(layouts, 'list').mockImplementation(async () => {
      reads.push(Date.now());
      await new Promise((r) => setTimeout(r, 5));
      return [...layouts.items.values()];
    });
    adapters = { ...adapters, layouts: layouts as unknown as SyncAdapters['layouts'] };
    listedAts.length = 0;
    fetchMock.mockResolvedValueOnce(manifestResponse({ layouts: {}, indexUpdatedAt: 0 }));

    await runClaim(ctx());

    expect(listedAts).toHaveLength(1);
    expect(listedAts[0]).toBeLessThanOrEqual(reads[0]);
  });

  it('claims the cutout library only when the manifest lists it', async () => {
    const library = makeAdapter();
    library.items.set('clib_1', { id: 'clib_1', payload: {}, modifiedAt: 1000 });
    adapters = { ...adapters, cutoutItems: library as unknown as SyncAdapters['cutoutItems'] };

    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 })
    );
    await runClaim(ctx());
    expect(enqueueMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: {},
        designs: {},
        cutoutItems: {},
        cutoutFolders: {},
        indexUpdatedAt: 0,
      })
    );
    await runClaim(ctx());
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'cutoutItems', id: 'clib_1', op: 'put' })
    );
    resetServedKinds();
  });
});

describe('runClaim — diff quadrants', () => {
  it.each([
    ['nothing', {}, ['blank', 'drawn']],
    ['only deleted layouts', { gone: { modifiedAt: 1, deletedAt: 2 } }, ['blank', 'drawn']],
    ['another layout', { kept: { modifiedAt: 1 } }, ['drawn']],
  ])('an account with %s gets %o', async (_what, remote, uploaded) => {
    layouts.items.set('blank', { id: 'blank', payload: 'untouched', modifiedAt: 1000 });
    layouts.items.set('drawn', { id: 'drawn', payload: 'a drawer', modifiedAt: 1000 });
    layouts.isUntouched = (item) => item.payload === 'untouched';
    fetchMock
      .mockResolvedValueOnce(manifestResponse({ layouts: remote, designs: {}, indexUpdatedAt: 0 }))
      .mockResolvedValue(new Response(null, { status: 404 }));

    await runClaim(ctx());

    const queued = enqueueMock.mock.calls.map(([entry]) => (entry as { id: string }).id);
    expect(queued).toEqual(uploaded);
  });

  it('only-local: enqueues a PUT for each local item not in the cloud', async () => {
    layouts.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    layouts.items.set('b', { id: 'b', payload: { v: 1 }, modifiedAt: 2000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 })
    );

    const result = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };
    expect(result.status).toBe('merged');
    expect(result.pushed).toBe(2);
    expect(result.pulled).toBe(0);
    expect(enqueueMock).toHaveBeenCalledTimes(2);
  });

  it('leaves the first complete pull to the poller, since a merge can skip a failed download', async () => {
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 })
    );

    await runClaim(ctx());
    expect(useSyncStatusStore.getState().lastSyncedAt).toBeTypeOf('number');
    expect(useSyncStatusStore.getState().lastPulledAt).toBeUndefined();
  });

  it('only-cloud: fetches and applies each cloud item not present locally', async () => {
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: { a: { modifiedAt: 1000, sizeBytes: 100 } },
          designs: { d: { modifiedAt: 2000, sizeBytes: 100 } },
          indexUpdatedAt: 2000,
        })
      )
      .mockResolvedValueOnce(envelopeResponse({ layout: { v: 1 }, modifiedAt: 1000 }))
      .mockResolvedValueOnce(envelopeResponse({ design: { v: 1 }, modifiedAt: 2000 }));

    const result = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };
    expect(result.pulled).toBe(2);
    expect(result.pushed).toBe(0);
    expect(vi.mocked(layouts.applyRemote).mock.lastCall?.[0]).toEqual({
      id: 'a',
      payload: { v: 1 },
      modifiedAt: 1000,
    });
    expect(vi.mocked(designs.applyRemote).mock.lastCall?.[0]).toEqual({
      id: 'd',
      payload: { v: 1 },
      modifiedAt: 2000,
    });
  });

  it('passes the envelope schema version through to the adapter', async () => {
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: { a: { modifiedAt: 1000, sizeBytes: 100 } },
          designs: {},
          indexUpdatedAt: 1000,
        })
      )
      .mockResolvedValueOnce(
        envelopeResponse({ layout: { v: 1 }, modifiedAt: 1000, schemaVersion: 2 })
      );

    await runClaim(ctx());
    expect(vi.mocked(layouts.applyRemote).mock.lastCall?.[0]).toEqual({
      id: 'a',
      payload: { v: 1 },
      modifiedAt: 1000,
      schemaVersion: 2,
    });
  });

  it('local-newer: enqueues a PUT (no fetch needed)', async () => {
    layouts.items.set('a', { id: 'a', payload: { v: 'newer' }, modifiedAt: 9000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { a: { modifiedAt: 1000, sizeBytes: 100 } },
        designs: {},
        indexUpdatedAt: 1000,
      })
    );

    const result = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };
    expect(result.pushed).toBe(1);
    expect(result.pulled).toBe(0);
    expect(layouts.applyRemote).not.toHaveBeenCalled();
  });

  it('cloud-newer: fetches and applies (overwrites local)', async () => {
    layouts.items.set('a', { id: 'a', payload: { v: 'old' }, modifiedAt: 1000 });
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: { a: { modifiedAt: 9000, sizeBytes: 100 } },
          designs: {},
          indexUpdatedAt: 9000,
        })
      )
      .mockResolvedValueOnce(envelopeResponse({ layout: { v: 'new' }, modifiedAt: 9000 }));

    const result = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };
    expect(result.pulled).toBe(1);
    expect(result.pushed).toBe(0);
  });

  it('sends a save that landed during the download, which the adapter keeps', async () => {
    layouts.items.set('a', { id: 'a', payload: { v: 'old' }, modifiedAt: 1000 });
    vi.mocked(layouts.applyRemote).mockImplementationOnce(async (_copy, onKeptLocal) => {
      layouts.items.set('a', { id: 'a', payload: { v: 'saved now' }, modifiedAt: 9000 });
      onKeptLocal?.();
    });
    fetchMock
      .mockResolvedValueOnce(
        manifestResponse({
          layouts: { a: { modifiedAt: 5000, sizeBytes: 100 } },
          designs: {},
          indexUpdatedAt: 5000,
        })
      )
      .mockResolvedValueOnce(envelopeResponse({ layout: { v: 'cloud' }, modifiedAt: 5000 }));

    const result = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };

    expect(enqueueMock).toHaveBeenCalledWith({
      kind: 'layouts',
      id: 'a',
      modifiedAt: 9000,
      op: 'put',
    });
    expect(result.pushed).toBe(1);
    expect(result.pulled).toBe(0);
  });

  it('equal mtime: no-op', async () => {
    layouts.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 5000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { a: { modifiedAt: 5000, sizeBytes: 100 } },
        designs: {},
        indexUpdatedAt: 5000,
      })
    );

    const result = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };
    expect(result.pushed).toBe(0);
    expect(result.pulled).toBe(0);
  });

  it('remote tombstone newer than local: applies the delete', async () => {
    layouts.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { a: { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 } },
        designs: {},
        indexUpdatedAt: 5000,
      })
    );

    const result = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };
    expect(result.pulled).toBe(1);
    expect(layouts.applyRemoteDelete).toHaveBeenCalledWith('a', 5000);
  });

  it('sends a save that is newer than the delete that it lands during', async () => {
    layouts.items.set('a', { id: 'a', payload: { v: 'old' }, modifiedAt: 1000 });
    vi.mocked(layouts.applyRemoteDelete).mockImplementationOnce(async () => {
      layouts.items.set('a', { id: 'a', payload: { v: 'saved now' }, modifiedAt: 9000 });
    });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { a: { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 } },
        designs: {},
        indexUpdatedAt: 5000,
      })
    );

    const result = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };

    expect(enqueueMock).toHaveBeenCalledWith({
      kind: 'layouts',
      id: 'a',
      modifiedAt: 9000,
      op: 'put',
    });
    expect(result.pushed).toBe(1);
    expect(result.pulled).toBe(0);
  });

  it.each([
    ['removes an item with the same time as the delete, and does not send it', 5000, false],
    ['keeps and sends an item that is 1 ms later than the delete', 5001, true],
  ])('%s', async (_name, modifiedAt, isKept) => {
    layouts.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { a: { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 } },
        designs: {},
        indexUpdatedAt: 5000,
      })
    );

    const result = await runClaim(ctx());

    expect(result).toEqual({ status: 'merged', pulled: isKept ? 0 : 1, pushed: isKept ? 1 : 0 });
    expect(layouts.items.has('a')).toBe(isKept);
    expect(enqueueMock).toHaveBeenCalledTimes(isKept ? 1 : 0);
  });

  it.each([
    ['does not send a save with the same time as the delete that it lands during', 5000, 0],
    ['sends a save that is 1 ms later than the delete that it lands during', 5001, 1],
  ])('%s', async (_name, modifiedAt, pushed) => {
    layouts.items.set('a', { id: 'a', payload: { v: 'old' }, modifiedAt: 1000 });
    vi.mocked(layouts.applyRemoteDelete).mockImplementationOnce(async () => {
      layouts.items.set('a', { id: 'a', payload: { v: 'saved now' }, modifiedAt });
    });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { a: { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 } },
        designs: {},
        indexUpdatedAt: 5000,
      })
    );

    await runClaim(ctx());

    expect(enqueueMock).toHaveBeenCalledTimes(pushed);
  });

  it('sends nothing for a layout that stays open after its delete with no newer save', async () => {
    layouts.items.set('a', { id: 'a', payload: { v: 'old' }, modifiedAt: 1000 });
    vi.mocked(layouts.applyRemoteDelete).mockResolvedValueOnce(undefined);
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { a: { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 } },
        designs: {},
        indexUpdatedAt: 5000,
      })
    );

    await runClaim(ctx());

    expect(enqueueMock).not.toHaveBeenCalled();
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
        envelopeResponse({ layout: { v: 1 }, modifiedAt: 4000, schemaVersion: 1 })
      );

    await runClaim(ctx());

    expect(layouts.applyRemoteDelete).toHaveBeenCalledWith('a', 5000);
    expect(vi.mocked(layouts.applyRemote).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(layouts.applyRemoteDelete).mock.invocationCallOrder[0]
    );
  });

  it('remote tombstone older than local: pushes the local edit to resurrect it', async () => {
    layouts.items.set('a', { id: 'a', payload: { v: 'fresh' }, modifiedAt: 9000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { a: { modifiedAt: 5000, sizeBytes: 0, deletedAt: 5000 } },
        designs: {},
        indexUpdatedAt: 9000,
      })
    );

    const result = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };
    expect(layouts.applyRemoteDelete).not.toHaveBeenCalled();
    expect(result.pushed).toBe(1);
    expect(result.pulled).toBe(0);
    expect(enqueueMock).toHaveBeenCalledWith({
      kind: 'layouts',
      id: 'a',
      modifiedAt: 9000,
      op: 'put',
    });
  });
});

describe('runClaim — account-mismatch guard', () => {
  it('does not prompt when no lastSignedInUserId is stored (silent claim)', async () => {
    layouts.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 })
    );

    await runClaim(ctx());
    expect(promptMergeMock).not.toHaveBeenCalled();
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('user-1');
  });

  it('does not prompt when lastSignedInUserId matches the current user', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-1');
    layouts.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 })
    );

    await runClaim(ctx());
    expect(promptMergeMock).not.toHaveBeenCalled();
  });

  it('does not prompt when there are no local items (nothing to leak)', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 })
    );

    await runClaim(ctx());
    expect(promptMergeMock).not.toHaveBeenCalled();
  });

  it('prompts when a different account has local items; merge proceeds normally', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    layouts.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 })
    );

    await runClaim(ctx({ promptAccountMismatch: promptMergeMock }));
    expect(promptMergeMock).toHaveBeenCalledWith({
      localCount: 1,
      newUserId: 'user-1',
      newAccountLabel: 'a@example.com',
    });
    expect(layouts.applyRemoteDelete).not.toHaveBeenCalled();
  });

  it('discard wipes local items and short-circuits before manifest fetch', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    designs.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    designs.items.set('b', { id: 'b', payload: { v: 1 }, modifiedAt: 1000 });

    const result = await runClaim(ctx({ promptAccountMismatch: promptDiscardMock }));
    expect(result.status).toBe('discarded');
    expect(designs.applyRemoteDelete).toHaveBeenCalledTimes(2);
    expect(designs.applyRemoteDelete).toHaveBeenCalledWith('a');
    expect(fetchMock).not.toHaveBeenCalled();
    // Nothing on the device belongs to an account any more.
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBeNull();
    expect(isPageLeaving()).toBe(true);
  });

  it('discard also empties the log of edits', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    designs.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    await eventDb.run((db) => db.put(EVENTS_STORE, { meta: { id: 'evt_1' } }));
    vi.mocked(designs.applyRemoteDelete).mockImplementationOnce(async () => {
      await eventDb.run((db) => db.put(EVENTS_STORE, { meta: { id: 'evt_meanwhile' } }));
    });

    await runClaim(ctx({ promptAccountMismatch: promptDiscardMock }));
    _resetAppDataCleared();
    expect(await eventDb.run((db) => db.count(EVENTS_STORE))).toBe(0);
  });

  it('finishes a discard that is cancelled halfway, because the page still shows the data', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    designs.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    await eventDb.run((db) => db.put(EVENTS_STORE, { meta: { id: 'evt_1' } }));
    let cancelling: Promise<void> | undefined;
    vi.mocked(designs.applyRemoteDelete).mockImplementationOnce(async () => {
      cancelling = cancelClaims();
    });

    const claim = runClaim(ctx({ promptAccountMismatch: promptDiscardMock }));
    expect(await claim).toEqual({ status: 'discarded' });
    await cancelling;
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBeNull();
    _resetAppDataCleared();
    expect(await eventDb.run((db) => db.count(EVENTS_STORE))).toBe(0);
  });

  it('discards nothing when it is cancelled before its turn', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    designs.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    const promptAccountMismatch = vi.fn(async () => {
      // An import holds the library, and the account changes before it is done.
      void queueLibraryWrite(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        void cancelClaims();
      });
      return 'discard' as const;
    });

    expect(await runClaim(ctx({ promptAccountMismatch }))).toEqual({ status: 'cancelled' });
    expect(designs.applyRemoteDelete).not.toHaveBeenCalled();
    expect(isWipePending()).toBe(false);
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('user-other');
  });

  it('discard also clears the outbox so prior-user pushes do not drain under the new account', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    designs.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });

    await runClaim(ctx({ promptAccountMismatch: promptDiscardMock }));
    expect(clearOutboxMock).toHaveBeenCalled();
  });

  it('discard clears the outbox before wipeLocal so a wipeLocal failure cannot leak prior-user pushes', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    const order: string[] = [];
    clearOutboxMock.mockImplementation(async () => {
      order.push('clearOutbox');
    });
    designs.applyRemoteDelete = vi.fn(async () => {
      order.push('wipe');
    });
    designs.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });

    await runClaim(ctx({ promptAccountMismatch: promptDiscardMock }));
    expect(order.indexOf('clearOutbox')).toBeLessThan(order.indexOf('wipe'));
  });

  it('asks again about the earlier account after a discard that failed', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    designs.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    clearOutboxMock.mockRejectedValueOnce(new Error('no database'));

    const result = await runClaim(ctx({ promptAccountMismatch: promptDiscardMock }));
    expect(result.status).toBe('discard-failed');
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('user-other');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('leaves the restart to a clear that already runs, and the rest to the next start', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    designs.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    beginDataClear(false);

    const result = await runClaim(ctx({ promptAccountMismatch: promptDiscardMock }));
    expect(result.status).toBe('cancelled');
    expect(clearOutboxMock).not.toHaveBeenCalled();
    expect(isWipePending()).toBe(true);
  });

  it('reports a discard that fails after a cancel, because storage has lost a part', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    designs.items.set('a', { id: 'a', payload: { v: 1 }, modifiedAt: 1000 });
    vi.mocked(designs.applyRemoteDelete).mockImplementationOnce(() => {
      void cancelClaims();
      return Promise.reject(new Error('no database'));
    });
    const result = await runClaim(ctx({ promptAccountMismatch: promptDiscardMock }));
    expect(result.status).toBe('discard-failed');
  });
});

describe('runClaim — the changes that wait', () => {
  it('hears a change at once, also while it waits for the clear of an earlier claim', () => {
    void cancelClaims(() => new Promise(() => undefined));
    void runClaim(ctx());
    expect(listenMock).toHaveBeenCalledWith(adapters);
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('user-1');
  });

  it('drops the deletes of an earlier account that left nothing here to ask about', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    fetchMock.mockResolvedValueOnce(manifestResponse({ layouts: {}, indexUpdatedAt: 0 }));

    expect((await runClaim(ctx())).status).toBe('merged');
    expect(promptMergeMock).not.toHaveBeenCalled();
    expect(discardDeletesMock.mock.invocationCallOrder[0]).toBeLessThan(
      listenMock.mock.invocationCallOrder[0]
    );
  });

  it('leaves the device to the earlier account when it is cancelled before it has it', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    discardDeletesMock.mockImplementationOnce(async () => {
      void cancelClaims();
    });

    expect((await runClaim(ctx())).status).toBe('cancelled');
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('user-other');
    expect(listenMock).not.toHaveBeenCalled();
  });

  it('sends nothing until it could drop the deletes of the earlier account', async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    discardDeletesMock.mockRejectedValueOnce(new Error('no database'));
    fetchMock.mockResolvedValueOnce(manifestResponse({ layouts: {}, indexUpdatedAt: 0 }));

    const claim = runClaim(ctx());
    await vi.advanceTimersByTimeAsync(4_000);
    expect(useSyncStatusStore.getState()).toMatchObject({
      state: 'error',
      lastError: 'no database',
    });
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('user-other');
    expect(listenMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_000);
    expect((await claim).status).toBe('merged');
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('user-1');
    expect(listenMock).toHaveBeenCalledTimes(1);
  });

  it('leaves the deletes that wait when another tab took the device over between two tries', async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    discardDeletesMock.mockRejectedValueOnce(new Error('no database'));
    fetchMock.mockResolvedValueOnce(manifestResponse({ layouts: {}, indexUpdatedAt: 0 }));

    const claim = runClaim(ctx());
    await vi.advanceTimersByTimeAsync(1_000);
    localStorage.setItem('gflt-last-signed-in-user', 'user-1');
    await vi.advanceTimersByTimeAsync(5_000);

    expect((await claim).status).toBe('merged');
    expect(discardDeletesMock).toHaveBeenCalledTimes(1);
  });

  it('stops the tries when the person signs out', async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
      discardDeletesMock.mockReset();
    });
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    discardDeletesMock.mockRejectedValue(new Error('no database'));

    const claim = runClaim(ctx());
    await vi.advanceTimersByTimeAsync(1_000);
    await cancelClaims();
    await vi.advanceTimersByTimeAsync(20_000);

    expect((await claim).status).toBe('cancelled');
    expect(discardDeletesMock).toHaveBeenCalledTimes(1);
    expect(listenMock).not.toHaveBeenCalled();
  });
});

describe('runClaim — failure modes', () => {
  it('returns "unauthorized" when manifest GET 401s', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await runClaim(ctx())).status).toBe('unauthorized');
  });

  it('persists lastSignedInUserId on 401 so a transient cookie race does not re-prompt mismatch', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-other');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));

    await runClaim(ctx());
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('user-1');
  });

  it('returns "error" on network failure during manifest fetch', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network'));
    expect((await runClaim(ctx())).status).toBe('error');
  });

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
      .mockResolvedValueOnce(envelopeResponse({ layout: { v: 1 }, modifiedAt: 1000 }));

    const result = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };
    expect(result.pulled).toBe(1);
  });
});

describe('runClaim — an item that this device cannot store', () => {
  const PAYLOAD_KEYS: Record<string, string> = {
    baseplates: 'baseplate',
    layouts: 'layout',
    designVersions: 'designVersion',
  };
  const cannotStore = () => Promise.reject(new Error('saveDesign failed for x: STORAGE_CORRUPTED'));
  const lastUser = () => localStorage.getItem('gflt-last-signed-in-user');
  const queued = () => enqueueMock.mock.calls.map(([entry]) => (entry as { id: string }).id);
  let versions: MockAdapter;
  let folders: MockAdapter;
  let settings: MockAdapter;

  /** An account whose items were all saved at 1000. */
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
      return envelopeResponse({ [PAYLOAD_KEYS[kind]]: { id, ...parts[id] }, modifiedAt: 1000 });
    });
  }

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    versions = makeAdapter();
    folders = makeAdapter();
    settings = makeAdapter();
    adapters = {
      ...adapters,
      designVersions: versions as unknown as DesignVersionAdapter,
      folders: folders as unknown as FolderAdapter,
      settings: settings as unknown as SyncAdapters['settings'],
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetPullState();
  });

  it('merges the rest, remembers the account, and ends in an error', async () => {
    serve({ designVersions: ['bad', 'good'], settings: [] });
    vi.mocked(versions.applyRemote).mockImplementationOnce(cannotStore);
    versions.items.set('ver-local', { id: 'ver-local', payload: {}, modifiedAt: 500 });
    layouts.items.set('lay-local', { id: 'lay-local', payload: {}, modifiedAt: 500 });
    folders.items.set('fol-local', { id: 'fol-local', payload: {}, modifiedAt: 500 });
    settings.items.set('print', { id: 'print', payload: {}, modifiedAt: 500 });

    expect((await runClaim(ctx())).status).toBe('error');
    expect(versions.items.has('good')).toBe(true);
    expect(queued().sort()).toEqual(['fol-local', 'lay-local', 'print', 'ver-local']);
    expect(lastUser()).toBe('user-1');
    expect(useSyncStatusStore.getState()).toMatchObject({
      state: 'error',
      lastError: { kind: 'designVersions', isDeviceFull: false },
    });

    await runClaim(ctx({ userId: 'user-2' }));
    expect(promptMergeMock).toHaveBeenCalledTimes(1);
  });

  it('downloads no more of a kind once storage refuses, and still queues its local items', async () => {
    serve({ layouts: ['a', 'b', 'mine'] });
    layouts.items.set('mine', { id: 'mine', payload: {}, modifiedAt: 2000 });
    layouts.items.set('lay-local', { id: 'lay-local', payload: {}, modifiedAt: 500 });
    vi.mocked(layouts.applyRemote).mockRejectedValue(new Error('The quota has been exceeded.'));

    expect((await runClaim(ctx())).status).toBe('error');
    expect(layouts.applyRemote).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.map(([url]) => url as string)).not.toContain('/api/sync/layouts/b');
    expect(queued()).toEqual(['mine', 'lay-local']);
  });

  it('goes on when a local item cannot be queued', async () => {
    serve({ baseplates: ['bp-1'], layouts: [] });
    enqueueMock.mockRejectedValueOnce(new Error('outbox write failed'));
    for (const id of ['a', 'b']) layouts.items.set(id, { id, payload: {}, modifiedAt: 500 });

    expect((await runClaim(ctx())).status).toBe('error');
    expect(queued()).toEqual(['a', 'b']);
    expect(baseplates.items.has('bp-1')).toBe(true);
    expect(lastUser()).toBe('user-1');
  });

  it('leaves what it could not queue to the next pull', async () => {
    serve({ layouts: [], designs: [] });
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 500 });
    designs.items.set('b', { id: 'b', payload: {}, modifiedAt: 500 });
    enqueueMock.mockRejectedValueOnce(new Error('outbox write failed'));

    await runClaim(ctx());
    expect([...pullState.unqueued]).toEqual(['layouts']);
  });

  it('leaves every kind to the next pull when the account does not answer', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    vi.mocked(designs.list).mockRejectedValueOnce(new Error('read failed'));

    expect((await runClaim(ctx())).status).toBe('error');
    expect([...pullState.unqueued].sort()).toEqual(Object.keys(ctx().adapters).sort());
  });

  it('asks about another account when it cannot read whether anything is here', async () => {
    serve({ layouts: [] });
    localStorage.setItem('gflt-last-signed-in-user', 'user-0');
    vi.mocked(designs.list).mockRejectedValueOnce(new Error('read failed'));

    await runClaim(ctx());
    expect(promptMergeMock).toHaveBeenCalledTimes(1);
    expect(promptMergeMock).toHaveBeenCalledWith(expect.objectContaining({ localCount: null }));
  });

  it('holds back pulls while it runs', async () => {
    serve({ layouts: [] });
    const claim = runClaim(ctx());
    let hasEnded = false;
    const claiming = pullState.claiming?.then(() => {
      hasEnded = true;
    });
    expect(hasEnded).toBe(false);

    await claim;
    await claiming;
    expect(hasEnded).toBe(true);
    expect(pullState.claiming).toBeNull();
  });

  it('holds back no pull once it is cancelled, even while its download goes on', async () => {
    fetchMock.mockReturnValue(new Promise(() => undefined));
    void runClaim(ctx());
    expect(pullState.claiming).not.toBeNull();

    await cancelClaims();
    expect(pullState.claiming).toBeNull();
  });

  it('skips only the kind that it cannot read, and leaves it to the next pull', async () => {
    serve({ baseplates: ['bp-1'], layouts: ['lay-1'] });
    vi.mocked(layouts.list).mockRejectedValueOnce(new Error('read failed'));

    expect((await runClaim(ctx())).status).toBe('error');
    expect(layouts.applyRemote).not.toHaveBeenCalled();
    expect(baseplates.items.has('bp-1')).toBe(true);
    expect([...pullState.unqueued]).toEqual(['layouts']);
    expect(useSyncStatusStore.getState().lastError).toEqual({
      kind: 'layouts',
      isDeviceFull: false,
    });
  });

  it('leaves a layout to a later pull when the baseplate it names is not here', async () => {
    serve(
      { baseplates: ['bad', 'good'], layouts: ['on-bad', 'on-good'] },
      { 'on-bad': { activeBaseplateId: 'bad' }, 'on-good': { activeBaseplateId: 'good' } }
    );
    vi.mocked(baseplates.applyRemote).mockImplementationOnce(cannotStore);

    expect((await runClaim(ctx())).status).toBe('error');
    expect([...layouts.items.keys()]).toEqual(['on-good']);
    // A push of an older copy that conflicts must not bring it either.
    expect([...pullState.missingBaseplates]).toEqual(['bad']);
  });

  it('holds back no layout for an older copy, which can name another baseplate', async () => {
    serve({ baseplates: ['bad'], layouts: ['lay-1'] });
    const answer = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/lay-1')
        ? envelopeResponse({ layout: { activeBaseplateId: 'bad' }, modifiedAt: 500 })
        : answer?.(url)
    );
    vi.mocked(baseplates.applyRemote).mockImplementationOnce(cannotStore);

    await runClaim(ctx());
    expect(layouts.items.size).toBe(0);
    expect(pullState.waitingLayouts.size).toBe(0);
  });

  it('brings a layout whose baseplate is current here', async () => {
    serve({ baseplates: ['bp-1'], layouts: ['lay-1'] }, { 'lay-1': { activeBaseplateId: 'bp-1' } });
    baseplates.items.set('bp-1', { id: 'bp-1', payload: {}, modifiedAt: 1000 });

    expect((await runClaim(ctx())).status).toBe('merged');
    expect([...layouts.items.keys()]).toEqual(['lay-1']);
  });

  it('leaves a layout to a later pull when only an older copy of its baseplate came', async () => {
    serve({ baseplates: ['bp-1'], layouts: ['lay-1'] }, { 'lay-1': { activeBaseplateId: 'bp-1' } });
    const answer = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/bp-1') ? envelopeResponse({ baseplate: {}, modifiedAt: 500 }) : answer?.(url)
    );

    await runClaim(ctx());
    expect(baseplates.items.get('bp-1')?.modifiedAt).toBe(500);
    expect(layouts.items.size).toBe(0);
  });

  it('counts only the failures since the last item that was stored', async () => {
    serve({ designVersions: ['bad-1', 'bad-2', 'good-1', 'bad-3', 'bad-4', 'good-2'] });
    vi.mocked(versions.applyRemote).mockImplementation(async (item) => {
      if (item.id.startsWith('bad')) await cannotStore();
      versions.items.set(item.id, item);
    });

    expect((await runClaim(ctx())).status).toBe('error');
    expect([...versions.items.keys()]).toEqual(['good-1', 'good-2']);
  });
});

describe('runClaim — a delete that waits in the outbox', () => {
  afterEach(() => {
    outboxEntries.list = [];
    outboxReadError.current = null;
    resetPullState();
  });

  it.each(['layouts', 'folders'] as const)('does not bring the item back (%s)', async (kind) => {
    outboxEntries.list = [{ kind, id: 'deleted-1', op: 'delete' }];
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        [kind]: { 'deleted-1': { modifiedAt: 500, sizeBytes: 10 } },
        indexUpdatedAt: 500,
      })
    );
    fetchMock.mockResolvedValueOnce(
      envelopeResponse({ layout: {}, folder: { name: 'Study' }, modifiedAt: 500, schemaVersion: 2 })
    );

    const result = await runClaim(ctx());

    expect(result.status).toBe('merged');
    expect(adapters[kind].applyRemote).not.toHaveBeenCalled();
  });

  it('queues no save for an item that is here while its delete waits', async () => {
    layouts.items.set('deleted-1', { id: 'deleted-1', payload: {}, modifiedAt: 500 });
    outboxEntries.list = [{ kind: 'layouts', id: 'deleted-1', op: 'delete' }];
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { 'deleted-1': { modifiedAt: 500, sizeBytes: 10 } },
        indexUpdatedAt: 500,
      })
    );

    expect((await runClaim(ctx())).status).toBe('merged');
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('brings no newer copy of an item that another tab deleted after the local list', async () => {
    layouts.items.set('deleted-1', { id: 'deleted-1', payload: {}, modifiedAt: 500 });
    fetchMock.mockImplementation(async (url: string) => {
      if (url !== '/api/sync/manifest') return envelopeResponse({ layout: {}, modifiedAt: 900 });
      outboxEntries.list = [{ kind: 'layouts', id: 'deleted-1', op: 'delete' }];
      return manifestResponse({
        layouts: { 'deleted-1': { modifiedAt: 900, sizeBytes: 10 } },
        indexUpdatedAt: 900,
      });
    });

    expect((await runClaim(ctx())).status).toBe('merged');
    expect(layouts.applyRemote).not.toHaveBeenCalled();
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('brings a newer copy of an item whose save waits', async () => {
    layouts.items.set('saved-1', { id: 'saved-1', payload: {}, modifiedAt: 500 });
    outboxEntries.list = [{ kind: 'layouts', id: 'saved-1', op: 'put' }];
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/sync/manifest'
        ? manifestResponse({
            layouts: { 'saved-1': { modifiedAt: 900, sizeBytes: 10 } },
            indexUpdatedAt: 900,
          })
        : envelopeResponse({ layout: {}, modifiedAt: 900 })
    );

    await runClaim(ctx());

    expect(layouts.items.get('saved-1')?.modifiedAt).toBe(900);
  });

  it('sends an untouched layout when the only one in the account waits to be deleted', async () => {
    layouts.items.set('blank', { id: 'blank', payload: 'untouched', modifiedAt: 1000 });
    layouts.isUntouched = (item) => item.payload === 'untouched';
    outboxEntries.list = [{ kind: 'layouts', id: 'deleted-1', op: 'delete' }];
    fetchMock.mockResolvedValueOnce(
      manifestResponse({
        layouts: { 'deleted-1': { modifiedAt: 500, sizeBytes: 10 } },
        indexUpdatedAt: 500,
      })
    );

    await runClaim(ctx());

    expect(enqueueMock).toHaveBeenCalledTimes(1);
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ id: 'blank', op: 'put' }));
  });

  it('brings a layout that names a baseplate whose delete waits', async () => {
    outboxEntries.list = [{ kind: 'baseplates', id: 'bp-1', op: 'delete' }];
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/sync/manifest') {
        return manifestResponse({
          baseplates: { 'bp-1': { modifiedAt: 500, sizeBytes: 10 } },
          layouts: { 'lay-1': { modifiedAt: 500, sizeBytes: 10 } },
          indexUpdatedAt: 500,
        });
      }
      return envelopeResponse({ layout: { activeBaseplateId: 'bp-1' }, modifiedAt: 500 });
    });

    expect((await runClaim(ctx())).status).toBe('merged');
    expect(baseplates.applyRemote).not.toHaveBeenCalled();
    expect([...layouts.items.keys()]).toEqual(['lay-1']);
    expect(pullState.waitingLayouts.size).toBe(0);
  });

  it('brings nothing and leaves each kind to a later pull while the outbox cannot be read', async () => {
    outboxReadError.current = new Error('no database');
    fetchMock.mockResolvedValueOnce(
      manifestResponse({ layouts: { a: { modifiedAt: 500, sizeBytes: 10 } }, indexUpdatedAt: 500 })
    );

    expect((await runClaim(ctx())).status).toBe('error');
    expect(layouts.applyRemote).not.toHaveBeenCalled();
    expect(pullState.unqueued.has('layouts')).toBe(true);
  });
});

describe('runClaim — idempotent re-run', () => {
  it('a second run after a clean merge is a no-op', async () => {
    fetchMock
      .mockResolvedValueOnce(manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 }))
      .mockResolvedValueOnce(manifestResponse({ layouts: {}, designs: {}, indexUpdatedAt: 0 }));

    const first = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };
    const second = (await runClaim(ctx())) as ClaimResult & { status: 'merged' };
    expect(first.pushed).toBe(0);
    expect(second.pushed).toBe(0);
    expect(second.pulled).toBe(0);
  });
});
