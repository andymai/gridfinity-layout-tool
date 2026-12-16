// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { runSignOut, type KeepLocalPrompt } from './signOut';
import { cancelClaims } from './claim';
import type * as Claim from './claim';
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

const flushNowMock = vi.fn();
const getPendingEntriesMock = vi.fn();
const apiSignOutMock = vi.fn();
const clearOutboxMock = vi.fn();
const stopEngineMock = vi.fn();
const resetPullStateMock = vi.fn();
const clearEventLogMock = vi.fn(async (): Promise<void> => undefined);
const holdPullsMock = vi.fn((): { ended: Promise<void>; release: () => void } => ({
  ended: Promise.resolve(),
  release: () => undefined,
}));

vi.mock('./claim', async (importOriginal) => ({
  ...(await importOriginal<typeof Claim>()),
  cancelClaims: vi.fn(async () => undefined),
}));

vi.mock('./engine', () => ({
  flushNow: () => flushNowMock(),
  getPendingEntries: () => getPendingEntriesMock(),
  stop: () => stopEngineMock(),
}));

vi.mock('./session/sessionApi', () => ({
  signOut: () => apiSignOutMock(),
}));

vi.mock('@/core/cqrs/store/eventDb', () => ({
  clearEventLog: () => clearEventLogMock(),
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

beforeEach(() => {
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
    expect(clearEventLogMock).not.toHaveBeenCalled();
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

  it('preserves lastSignedInUserId so a same-account re-sign-in is silent', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-1');
    await runSignOut({ adapters, promptKeepLocal: promptKeep, onAnonymous });
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('user-1');
  });
});

describe('runSignOut — wipe path', () => {
  it('empties the event log after the layouts are gone', async () => {
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    clearEventLogMock.mockImplementationOnce(async () => {
      expect(layouts.items.size).toBe(0);
    });
    await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    expect(clearEventLogMock).toHaveBeenCalledTimes(1);
  });

  it('signs out when the event log cannot be emptied', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    clearEventLogMock.mockRejectedValueOnce(new Error('no database'));
    const result = await runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    expect(result.status).toBe('wiped');
    expect(onAnonymous).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('returns "wiped" and clears local items, outbox, and lastSignedInUserId', async () => {
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    designs.items.set('d', { id: 'd', payload: {}, modifiedAt: 1000 });
    localStorage.setItem('gflt-last-signed-in-user', 'user-1');

    const result = await runSignOut({
      adapters,
      promptKeepLocal: promptWipe,
      onAnonymous,
    });

    expect(result.status).toBe('wiped');
    expect(layouts.applyRemoteDelete).toHaveBeenCalledWith('a', { keepOpen: true });
    expect(designs.applyRemoteDelete).toHaveBeenCalledWith('d', { keepOpen: true });
    expect(clearOutboxMock).toHaveBeenCalled();
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe(null);
    expect(onAnonymous).toHaveBeenCalled();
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
    layouts.applyRemoteDelete = vi.fn(async () => {
      order.push('wipe');
    });
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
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
    layouts.applyRemoteDelete = vi.fn(async () => {
      order.push('wipe');
    });
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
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
    layouts.applyRemoteDelete = vi.fn(async () => {
      order.push('wipe');
    });
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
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
    layouts.applyRemoteDelete = vi.fn(async () => {
      order.push('wipe');
    });
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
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
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    const signingOut = runSignOut({ adapters, promptKeepLocal: promptWipe, onAnonymous });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(clearOutboxMock).not.toHaveBeenCalled();

    landWrite();
    await signingOut;
    expect(layouts.items.size).toBe(0);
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
