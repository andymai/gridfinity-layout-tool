// @vitest-environment jsdom
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { runSignOut, type KeepLocalPrompt } from './signOut';
import {
  _resetAppDataCleared,
  beginDataClear,
  endDataClear,
  followClearsInOtherTabs,
  isPageLeaving,
  takeTurnToClear,
} from '@/core/storage/dataCleared';
import { DATA_CLEAR_KEY } from '@/core/storage/storageKeys';
import { fakeLocks } from '@/test/mocks/locks';
import { cancelClaims } from './claimRuns';
import { useSessionStore } from './session/useSession';
import { unlessSignedOut } from './session/pendingSignOut';
import { isWipePending, noteWipe } from '@/core/storage/pendingWipe';
import type { SessionUser } from './session/sessionApi';
import type * as ClaimRuns from './claimRuns';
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
import { EVENTS_STORE, eventDb } from '@/core/storage/backends/eventDb';
import { eventStore } from '@/core/cqrs/store/eventStore';
import { commandId, correlationId, eventId } from '@/core/cqrs/types';
import { layoutId } from '@/core/types';

const flushNowMock = vi.fn();
const getPendingEntriesMock = vi.fn();
const apiSignOutMock = vi.fn();
const clearOutboxMock = vi.fn();
const stopEngineMock = vi.fn();
const startEngineMock = vi.fn();
const resetPullStateMock = vi.fn();
const holdPullsMock = vi.fn((): { ended: Promise<void>; release: () => void } => ({
  ended: Promise.resolve(),
  release: () => undefined,
}));

vi.mock('./claimRuns', async (importOriginal) => ({
  ...(await importOriginal<typeof ClaimRuns>()),
  cancelClaims: vi.fn(async () => undefined),
}));

vi.mock('./engine', () => ({
  flushNow: () => flushNowMock(),
  getPendingEntries: () => getPendingEntriesMock(),
  stop: () => stopEngineMock(),
  start: (running: SyncAdapters) => startEngineMock(running),
}));

vi.mock('./session/sessionApi', () => ({
  signOut: () => apiSignOutMock(),
}));

vi.mock('./outbox', () => ({
  clearAll: () => clearOutboxMock(),
}));

vi.mock('./poller', () => ({
  resetPullState: () => resetPullStateMock(),
  holdPulls: () => holdPullsMock(),
}));

interface MockAdapter extends SyncAdapter {
  items: Map<string, SyncableItem>;
}

function makeAdapter(): MockAdapter {
  const items = new Map<string, SyncableItem>();
  return {
    items,
    list: vi.fn(async () => Array.from(items.values())),
    get: vi.fn(),
    applyRemote: vi.fn(),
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
const onAnonymous = vi.fn();
const promptKeep: KeepLocalPrompt = vi.fn(async () => 'keep' as const);
const promptWipe: KeepLocalPrompt = vi.fn(async () => 'wipe' as const);

const logEdit = (id: string): Promise<void> =>
  eventStore.append([
    {
      type: 'layer.reordered',
      payload: { fromIndex: 0, toIndex: 1 },
      meta: {
        id: eventId(id),
        timestamp: 1000,
        correlationId: correlationId('cor_1'),
        commandId: commandId('cmd_1'),
        aggregateId: layoutId('a'),
        version: 1,
        schemaVersion: 1,
      },
    },
  ]);

beforeEach(async () => {
  _resetAppDataCleared();
  await eventStore.clear();
  await logEdit('before');
  vi.clearAllMocks();
  localStorage.clear();
  layouts = makeAdapter();
  designs = makeAdapter();
  baseplates = makeAdapter();
  // MockAdapter's payload is deliberately untyped (`unknown`) — this flow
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
  flushNowMock.mockResolvedValue(undefined);
  getPendingEntriesMock.mockResolvedValue([]);
  apiSignOutMock.mockResolvedValue(undefined);
});

describe('runSignOut — keep path (default)', () => {
  it('returns "kept" without wiping local items', async () => {
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    const result = await runSignOut({
      adapters,
      promptKeepLocal: promptKeep,
      onAnonymous,
    });
    expect(result.status).toBe('kept');
    expect(layouts.applyRemoteDelete).not.toHaveBeenCalled();
    expect(clearOutboxMock).not.toHaveBeenCalled();
    expect(await eventStore.count()).toBe(1);
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe(null);
    expect(apiSignOutMock).toHaveBeenCalled();
    expect(onAnonymous).toHaveBeenCalled();
  });

  it('leaves settings out of the count it asks about', async () => {
    const settings = makeAdapter();
    settings.items.set('print', { id: 'print', payload: {}, modifiedAt: 1000 });
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    const prompt = vi.fn<KeepLocalPrompt>(async () => 'keep' as const);
    await runSignOut({
      adapters: { ...adapters, settings: settings as unknown as SyncAdapters['settings'] },
      promptKeepLocal: prompt,
      onAnonymous,
    });
    expect(prompt).toHaveBeenCalledWith({ localCount: 1 });
  });

  it('asks all the same when some items cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    vi.mocked(designs.list).mockRejectedValue(new Error('read failed'));
    const prompt = vi.fn<KeepLocalPrompt>(async () => 'keep' as const);
    const result = await runSignOut({ adapters, promptKeepLocal: prompt, onAnonymous });
    expect(prompt).toHaveBeenCalledWith({ localCount: null });
    expect(result.status).toBe('kept');
  });

  it('preserves lastSignedInUserId so a same-account re-sign-in is silent', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-1');
    await runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('user-1');
  });
});

describe('runSignOut — wipe path', () => {
  it('empties the event log, and keeps out every edit made before it has finished', async () => {
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    apiSignOutMock.mockImplementationOnce(() => logEdit('while_the_server_answers'));
    onAnonymous.mockImplementationOnce(() => logEdit('before_the_session_flips'));
    await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    await logEdit('until_the_page_goes');
    _resetAppDataCleared();
    expect(await eventStore.count()).toBe(0);
  });

  it('removes an edit that reaches the log while the wipe runs', async () => {
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    vi.mocked(layouts.applyRemoteDelete).mockImplementationOnce(async () => {
      await eventDb.run((db) => db.put(EVENTS_STORE, { meta: { id: 'evt_other_tab' } }));
    });
    await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    _resetAppDataCleared();
    expect(await eventStore.count()).toBe(0);
  });

  it('removes nothing and fails when the event log cannot be emptied', async () => {
    designs.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    const run = vi.spyOn(eventDb, 'run').mockRejectedValue(new Error('no database'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(
      runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous })
    ).rejects.toThrow('no database');
    run.mockRestore();
    warn.mockRestore();
    expect(clearOutboxMock).not.toHaveBeenCalled();
    expect(designs.applyRemoteDelete).not.toHaveBeenCalled();
    expect(onAnonymous).not.toHaveBeenCalled();
  });

  it('logs edits again after a wipe that failed', async () => {
    clearOutboxMock.mockRejectedValueOnce(new Error('no database'));
    await expect(
      runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous })
    ).rejects.toThrow('no database');

    await logEdit('afterwards');
    expect(await eventStore.count()).toBe(1);
  });

  it('returns "wiped" and clears local items, outbox, and lastSignedInUserId', async () => {
    designs.items.set('d', { id: 'd', payload: {}, modifiedAt: 1000 });
    localStorage.setItem('gflt-last-signed-in-user', 'user-1');

    const result = await runSignOut({
      adapters,
      promptKeepLocal: promptWipe,
      onAnonymous,
    });

    expect(result.status).toBe('wiped');
    expect(designs.applyRemoteDelete).toHaveBeenCalledWith('d');
    expect(clearOutboxMock).toHaveBeenCalled();
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe(null);
    expect(onAnonymous).toHaveBeenCalled();
  });
});

describe('runSignOut — when the session changes while it asks', () => {
  const asked = { userId: 'u1', provider: 'google', email: 'a@x', signedInAt: 100 } as const;
  const wipeAfter = (user: SessionUser | null): KeepLocalPrompt =>
    vi.fn(() => {
      useSessionStore.setState({ user });
      return Promise.resolve('wipe' as const);
    });

  beforeEach(() => {
    useSessionStore.setState({ user: asked });
    designs.items.set('d', { id: 'd', payload: {}, modifiedAt: 1000 });
  });
  afterEach(() => useSessionStore.setState({ user: null }));

  it('leaves another account alone', async () => {
    const promptKeepLocal = wipeAfter({ ...asked, userId: 'u2', signedInAt: 200 });
    const result = await runSignOut({ adapters, promptKeepLocal, onAnonymous });
    expect(result.status).toBe('cancelled');
    expect(designs.applyRemoteDelete).not.toHaveBeenCalled();
    expect(apiSignOutMock).not.toHaveBeenCalled();
    expect(onAnonymous).not.toHaveBeenCalled();
    expect(localStorage.getItem('gflt-pending-sign-out')).toBeNull();
  });

  it.each([
    ['the same person signed in again', { ...asked, signedInAt: 200 }],
    ['the session ended', null],
  ])('goes on when %s', async (_title, user) => {
    const promptKeepLocal = wipeAfter(user);
    const result = await runSignOut({ adapters, promptKeepLocal, onAnonymous });
    expect(result.status).toBe('wiped');
    expect(designs.applyRemoteDelete).toHaveBeenCalledWith('d');
  });
});

describe('runSignOut — when another account signs in before the wipe starts', () => {
  const asked = { userId: 'u1', provider: 'google', email: 'a@x', signedInAt: 100 } as const;
  afterEach(() => useSessionStore.setState({ user: null }));

  it.each([
    ['another account', { ...asked, userId: 'u2' }, 'cancelled', 0],
    ['nobody', null, 'wiped', 1],
  ])('with %s signed in by then', async (_title, user, status, wipes) => {
    useSessionStore.setState({ user: asked });
    stopEngineMock.mockImplementationOnce(async () => useSessionStore.setState({ user }));
    const result = await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    expect(result.status).toBe(status);
    expect(clearOutboxMock).toHaveBeenCalledTimes(wipes);
    expect(apiSignOutMock).toHaveBeenCalledTimes(wipes);
    expect(localStorage.getItem('gflt-pending-sign-out')).toBeNull();
    expect(isWipePending()).toBe(false);
  });
});

describe('runSignOut — when the server does not answer', () => {
  const user = { userId: 'u1', provider: 'google', email: 'a@x', signedInAt: 100 } as const;
  const pending = () => localStorage.getItem('gflt-pending-sign-out');

  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({ status: 'authenticated', user });
  });

  it.each([
    ['wiped', promptWipe],
    ['kept', promptKeep],
  ] as const)(
    'signs out here, %s, and leaves the rest to the next start',
    async (status, prompt) => {
      apiSignOutMock.mockRejectedValueOnce(new Error('offline'));
      const result = await runSignOut({ adapters, promptKeepLocal: prompt, onAnonymous });
      expect(result.status).toBe(status);
      expect(onAnonymous).toHaveBeenCalled();
      expect(pending()).toBe('u1:100');
    }
  );

  it.each([
    ['another account', { userId: 'u2' }],
    ['the same person', { signedInAt: 200 }],
  ])('leaves the session of %s that signed in meanwhile', async (_title, later) => {
    apiSignOutMock.mockImplementationOnce(async () => {
      useSessionStore.setState({ user: { ...user, ...later } });
    });
    await runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    expect(onAnonymous).not.toHaveBeenCalled();
    expect(resetPullStateMock).not.toHaveBeenCalled();
  });

  it('notes the sign-out and the wipe before it waits, in case the page goes away', async () => {
    const noted: unknown[] = [];
    vi.mocked(cancelClaims).mockImplementationOnce(async () => {
      noted.push(pending(), isWipePending());
    });
    await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    expect(noted).toEqual(['u1:100', true]);
    expect([pending(), isWipePending()]).toEqual([null, false]);
  });

  it.each([
    ['wipe', promptWipe],
    ['keep', promptKeep],
  ] as const)(
    'leaves the rest to the next start after "%s", when a clear in another tab takes the page away',
    async (choice, prompt) => {
      beginDataClear(false);
      vi.mocked(cancelClaims).mockImplementationOnce(async () => endDataClear(true));
      const result = await runSignOut({ adapters, promptKeepLocal: prompt, onAnonymous });
      expect(result.status).toBe('interrupted');
      expect([pending(), isWipePending()]).toEqual(['u1:100', choice === 'wipe']);
      expect(clearOutboxMock).not.toHaveBeenCalled();
      expect(apiSignOutMock).not.toHaveBeenCalled();
    }
  );

  it('notes a kept sign-out before it sends the last changes, in case the page goes away', async () => {
    getPendingEntriesMock.mockReturnValueOnce(new Promise(() => undefined));
    void runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    await vi.waitFor(() => expect(getPendingEntriesMock).toHaveBeenCalled());
    expect(pending()).toBe('u1:100');
  });

  function stubLocks(): { name: string }[] {
    const locks = fakeLocks();
    vi.stubGlobal('navigator', { locks });
    return locks.held;
  }

  it('lets no other tab bring the account back while the server answers, after a wipe', async () => {
    stubLocks();
    let seenByAnotherTab: SessionUser | null = user;
    apiSignOutMock.mockImplementationOnce(async () => {
      // The wipe has ended this page, and the other one has started since.
      _resetAppDataCleared();
      seenByAnotherTab = await unlessSignedOut(user);
    });
    await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    vi.unstubAllGlobals();
    expect(seenByAnotherTab).toBeNull();
  });

  it('keeps the session from the other tabs while it sends the last changes', async () => {
    const held = stubLocks();
    let seenByAnotherTab: SessionUser | null = null;
    getPendingEntriesMock.mockResolvedValueOnce([{ id: 'x' }]);
    flushNowMock.mockImplementationOnce(async () => {
      seenByAnotherTab = await unlessSignedOut(user);
    });
    await runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    vi.unstubAllGlobals();
    expect(seenByAnotherTab).toEqual(user);
    expect(apiSignOutMock).toHaveBeenCalledOnce();
    expect([pending(), held]).toEqual([null, []]);
  });

  it('leaves the rest to the next start when another tab clears at the same time', async () => {
    stubLocks();
    const unfollow = followClearsInOtherTabs();
    const giveBack = await takeTurnToClear();
    const signingOut = runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    await vi.waitFor(() => expect(isWipePending()).toBe(true));
    localStorage.setItem(DATA_CLEAR_KEY, 'other  running');
    giveBack();
    const result = await signingOut;
    unfollow();
    vi.unstubAllGlobals();
    expect(result.status).toBe('interrupted');
    expect([pending(), isWipePending()]).toEqual(['u1:100', true]);
    expect(clearOutboxMock).not.toHaveBeenCalled();
    expect(onAnonymous).not.toHaveBeenCalled();
  });

  it('leaves the rest to the next start when the wipe fails after it emptied an editor', async () => {
    designs.list = vi.fn().mockResolvedValueOnce([]).mockRejectedValue(new Error('no database'));
    const result = await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    expect(result.status).toBe('unfinished');
    expect([pending(), isWipePending()]).toEqual(['u1:100', true]);
    expect(onAnonymous).not.toHaveBeenCalled();
    expect(startEngineMock).not.toHaveBeenCalled();
  });

  it('keeps every page and the session when the wipe fails', async () => {
    clearOutboxMock.mockRejectedValueOnce(new Error('no database'));
    await expect(
      runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous })
    ).rejects.toThrow('no database');
    expect(isPageLeaving()).toBe(false);
    expect([pending(), isWipePending()]).toEqual([null, false]);
    expect(onAnonymous).not.toHaveBeenCalled();
    expect(startEngineMock).toHaveBeenCalledExactlyOnceWith(adapters);
  });

  it('leaves the wipe of somebody else noted when a kept sign-out fails', async () => {
    noteWipe();
    vi.mocked(cancelClaims).mockRejectedValueOnce(new Error('no database'));
    await expect(
      runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous })
    ).rejects.toThrow('no database');
    expect([pending(), isWipePending()]).toEqual([null, true]);
  });

  it('leaves the engine to the claim of an account that signed in while the wipe failed', async () => {
    clearOutboxMock.mockImplementationOnce(async () => {
      useSessionStore.setState({ user: { ...user, userId: 'u2' } });
      throw new Error('no database');
    });
    await expect(
      runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous })
    ).rejects.toThrow('no database');
    expect(startEngineMock).not.toHaveBeenCalled();
  });
});

describe('runSignOut — outbox flush', () => {
  it('skips flush when outbox is empty (keep path)', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([]);
    await runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    expect(flushNowMock).not.toHaveBeenCalled();
  });

  it('attempts a flush when items are pending (keep path)', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'layouts', id: 'a', op: 'put', modifiedAt: 1000 },
    ]);
    await runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    expect(flushNowMock).toHaveBeenCalled();
  });

  it('wipe path clears outbox before wiping local items (leak-safe order)', async () => {
    const order: string[] = [];
    clearOutboxMock.mockImplementation(async () => {
      order.push('clearOutbox');
    });
    designs.applyRemoteDelete = vi.fn(async () => {
      order.push('wipe');
    });
    designs.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    expect(order.indexOf('clearOutbox')).toBeLessThan(order.indexOf('wipe'));
  });

  it('wipe path cancels a claim in flight first, so it cannot write back over the wipe', async () => {
    const order: string[] = [];
    vi.mocked(cancelClaims).mockImplementation(async () => {
      order.push('cancel');
    });
    stopEngineMock.mockImplementation(() => {
      order.push('stop');
    });
    designs.applyRemoteDelete = vi.fn(async () => {
      order.push('wipe');
    });
    designs.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    expect(order).toEqual(['cancel', 'stop', 'wipe']);
  });

  it('wipe path stops the engine before wiping so a poll cannot race new items in', async () => {
    const order: string[] = [];
    stopEngineMock.mockImplementation(() => {
      order.push('stop');
    });
    clearOutboxMock.mockImplementation(async () => {
      order.push('clearOutbox');
    });
    designs.applyRemoteDelete = vi.fn(async () => {
      order.push('wipe');
    });
    designs.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    expect(order.indexOf('stop')).toBeLessThan(order.indexOf('wipe'));
  });

  it('skips flush on wipe path (clearOutbox makes flush wasted work)', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'layouts', id: 'a', op: 'put', modifiedAt: 1000 },
    ]);
    await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    expect(flushNowMock).not.toHaveBeenCalled();
    expect(clearOutboxMock).toHaveBeenCalled();
  });

  it('skips flush on cancel (no logout, no flush)', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'layouts', id: 'a', op: 'put', modifiedAt: 1000 },
    ]);
    const promptCancel: KeepLocalPrompt = vi.fn(async () => 'cancel' as const);
    const result = await runSignOut({ adapters, promptKeepLocal: promptCancel, onAnonymous });
    expect(result.status).toBe('cancelled');
    expect(flushNowMock).not.toHaveBeenCalled();
    expect(apiSignOutMock).not.toHaveBeenCalled();
    expect(onAnonymous).not.toHaveBeenCalled();
  });

  it('prompt fires before flushNow so the dialog is never blocked by a 5s flush', async () => {
    getPendingEntriesMock.mockResolvedValue([
      { kind: 'layouts', id: 'a', op: 'put', modifiedAt: 1000 },
    ]);
    let promptFiredAt = -1;
    let flushFiredAt = -1;
    let tick = 0;
    const promptOrdered: KeepLocalPrompt = vi.fn(async () => {
      promptFiredAt = tick++;
      return 'keep' as const;
    });
    flushNowMock.mockImplementation(async () => {
      flushFiredAt = tick++;
    });
    await runSignOut({ adapters, promptKeepLocal: promptOrdered, onAnonymous });
    expect(promptFiredAt).toBeGreaterThanOrEqual(0);
    expect(flushFiredAt).toBeGreaterThan(promptFiredAt);
  });

  it('proceeds with sign-out if getPendingEntries rejects (IndexedDB failure)', async () => {
    getPendingEntriesMock.mockRejectedValueOnce(new Error('idb error'));
    const result = await runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    expect(result.status).toBe('kept');
    expect(onAnonymous).toHaveBeenCalled();
  });

  it('proceeds with sign-out if flushNow rejects (network failure during push)', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'layouts', id: 'a', op: 'put', modifiedAt: 1000 },
    ]);
    flushNowMock.mockRejectedValueOnce(new Error('network'));
    const result = await runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    expect(result.status).toBe('kept');
    expect(onAnonymous).toHaveBeenCalled();
  });

  it('proceeds with sign-out even if the flush hangs', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'layouts', id: 'a', op: 'put', modifiedAt: 1000 },
    ]);
    flushNowMock.mockReturnValue(new Promise(() => {})); // never resolves
    vi.useFakeTimers();

    const promise = runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    await vi.advanceTimersByTimeAsync(5_000);
    vi.useRealTimers();
    const result = await promise;
    expect(result.status).toBe('kept');
    expect(apiSignOutMock).toHaveBeenCalled();
  });
});

describe('runSignOut — poller high-water reset', () => {
  it('resets the poller high-water mark on the keep path', async () => {
    await runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    expect(resetPullStateMock).toHaveBeenCalled();
  });

  it('resets the poller high-water mark on the wipe path', async () => {
    await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    expect(resetPullStateMock).toHaveBeenCalled();
  });

  it('wipe path holds pulls from before the cancel until the session has flipped', async () => {
    const order: string[] = [];
    holdPullsMock.mockImplementationOnce(() => {
      order.push('hold');
      return { ended: Promise.resolve(), release: () => order.push('release') };
    });
    vi.mocked(cancelClaims).mockImplementationOnce(async () => {
      order.push('cancel');
    });
    designs.applyRemoteDelete = vi.fn(async () => {
      order.push('wipe');
    });
    designs.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    await runSignOut({
      adapters,
      promptKeepLocal: promptWipe,
      onAnonymous: () => order.push('anonymous'),
    });
    expect(order).toEqual(['hold', 'cancel', 'wipe', 'anonymous', 'release']);
  });

  it('wipe path waits for a write the engine had under way', async () => {
    let landWrite = (): void => undefined;
    stopEngineMock.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        landWrite = resolve;
      })
    );
    designs.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    const signingOut = runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(clearOutboxMock).not.toHaveBeenCalled();

    landWrite();
    await signingOut;
    expect(designs.items.size).toBe(0);
  });

  it('releases held pulls when the wipe fails', async () => {
    const release = vi.fn();
    holdPullsMock.mockImplementationOnce(() => ({ ended: Promise.resolve(), release }));
    clearOutboxMock.mockRejectedValueOnce(new Error('idb closed'));
    await expect(
      runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous })
    ).rejects.toThrow('idb closed');
    expect(release).toHaveBeenCalled();
  });

  it('keep path leaves the poll running', async () => {
    await runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    expect(holdPullsMock).not.toHaveBeenCalled();
  });

  it('does not reset the poller on cancel (user is still signed in)', async () => {
    const promptCancel: KeepLocalPrompt = vi.fn(async () => 'cancel' as const);
    await runSignOut({ adapters, promptKeepLocal: promptCancel, onAnonymous });
    expect(resetPullStateMock).not.toHaveBeenCalled();
  });
});

describe('runSignOut — server failure resilience', () => {
  it('still flips to anonymous if /api/auth/logout throws', async () => {
    apiSignOutMock.mockRejectedValueOnce(new Error('network'));
    const result = await runSignOut({
      adapters,
      promptKeepLocal: promptKeep,
      onAnonymous,
    });
    expect(result.status).toBe('kept');
    expect(onAnonymous).toHaveBeenCalled();
  });
});
