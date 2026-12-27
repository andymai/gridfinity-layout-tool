import { describe, it, expect, beforeEach } from 'vitest';
import { useSyncStatusStore } from './status';

describe('useSyncStatusStore', () => {
  beforeEach(() => {
    useSyncStatusStore.getState().reset();
  });

  it('starts in idle with no pending items and no lastSyncedAt', () => {
    const s = useSyncStatusStore.getState();
    expect(s.state).toBe('idle');
    expect(s.pendingCount).toBe(0);
    expect(s.lastSyncedAt).toBeUndefined();
    expect(s.lastError).toBeUndefined();
  });

  it('beginSync transitions idle → syncing', () => {
    useSyncStatusStore.getState().beginSync();
    expect(useSyncStatusStore.getState().state).toBe('syncing');
  });

  it('beginSync is idempotent when already syncing', () => {
    useSyncStatusStore.getState().beginSync();
    useSyncStatusStore.getState().beginSync();
    expect(useSyncStatusStore.getState().state).toBe('syncing');
  });

  it('succeed clears the error and stamps lastSyncedAt', () => {
    useSyncStatusStore.getState().reportError('quota exceeded');
    expect(useSyncStatusStore.getState().lastError).toBe('quota exceeded');

    const before = Date.now();
    useSyncStatusStore.getState().succeed();
    const s = useSyncStatusStore.getState();
    expect(s.state).toBe('idle');
    expect(s.lastError).toBeUndefined();
    expect(s.lastSyncedAt).toBeGreaterThanOrEqual(before);
  });

  it('settle ends only a sync that has nothing left to send', () => {
    const store = () => useSyncStatusStore.getState();
    store().beginSync();
    store().setPendingCount(1);
    store().settle();
    expect(store().state).toBe('syncing');
    store().setPendingCount(0);
    store().settle();
    expect(store().state).toBe('idle');
    expect(store().lastSyncedAt).toBeUndefined();

    store().reportOffline('Failed to fetch');
    store().settle();
    expect(store().state).toBe('offline');

    store().beginSync();
    store().settle();
    expect(store()).toMatchObject({ state: 'idle', lastError: undefined });
  });

  it('stamps lastPulledAt only for a pull, and reset clears it', () => {
    useSyncStatusStore.getState().succeed();
    expect(useSyncStatusStore.getState().lastPulledAt).toBeUndefined();
    useSyncStatusStore.getState().succeed('pull');
    const s = useSyncStatusStore.getState();
    expect(s.lastPulledAt).toBe(s.lastSyncedAt);
    useSyncStatusStore.getState().reset();
    expect(useSyncStatusStore.getState().lastPulledAt).toBeUndefined();
  });

  describe('a failure on this device', () => {
    const failure = { kind: 'baseplates', isDeviceFull: false } as const;
    const store = () => useSyncStatusStore.getState();

    beforeEach(() => {
      store().reportError(failure);
    });

    it('stays after pushes that sent nothing', () => {
      store().beginSync();
      store().settle();
      expect(store().state).toBe('error');
    });

    it('is named again when a retry ends that lost the network before', () => {
      store().reportOffline('Failed to fetch');
      store().beginSync();
      store().settle();
      expect(store()).toMatchObject({ state: 'error', lastError: failure });
    });

    it('stays after an upload, which still counts as a sync', () => {
      store().beginSync();
      store().succeed('push');
      expect(store()).toMatchObject({ state: 'error', lastError: failure });
      expect(store().lastSyncedAt).toBeDefined();
      expect(store().lastPulledAt).toBeUndefined();
    });

    it('comes back once the uploads that wait are done', () => {
      store().setPendingCount(1);
      store().succeed('push');
      expect(store().state).toBe('syncing');
      store().setPendingCount(0);
      store().succeed('push');
      expect(store()).toMatchObject({ state: 'error', lastError: failure });
    });

    it.each([
      ['a lost connection', () => store().reportOffline('fetch failed')],
      ['an upload that failed', () => store().reportError('Quota exceeded')],
    ])('comes back when an upload works again after %s', (_name, report) => {
      report();
      expect(store().lastError).toBeTypeOf('string');
      store().succeed('push');
      expect(store()).toMatchObject({ state: 'error', lastError: failure });
    });

    it.each([undefined, 'pull'] as const)('is gone after a merge or a pull (%s)', (source) => {
      store().succeed(source);
      expect(store()).toMatchObject({ state: 'idle', lastError: undefined });
      store().succeed('push');
      expect(store()).toMatchObject({ state: 'idle', lastError: undefined });
    });

    it('does not outlive a reset', () => {
      store().reset();
      store().succeed('push');
      expect(store()).toMatchObject({ state: 'idle', lastError: undefined });
    });
  });

  it('succeed leaves state as syncing when items remain in the outbox', () => {
    useSyncStatusStore.getState().setPendingCount(3);
    useSyncStatusStore.getState().beginSync();
    useSyncStatusStore.getState().succeed();
    expect(useSyncStatusStore.getState().state).toBe('syncing');
  });

  it('reportOffline transitions to offline and stores the message', () => {
    useSyncStatusStore.getState().reportOffline('fetch failed');
    const s = useSyncStatusStore.getState();
    expect(s.state).toBe('offline');
    expect(s.lastError).toBe('fetch failed');
  });

  it('reportError transitions to error', () => {
    useSyncStatusStore.getState().reportError('Quota exceeded (count): 101 of 100.');
    const s = useSyncStatusStore.getState();
    expect(s.state).toBe('error');
    expect(s.lastError).toContain('Quota exceeded');
  });

  it('setPendingCount clamps to non-negative', () => {
    useSyncStatusStore.getState().setPendingCount(-5);
    expect(useSyncStatusStore.getState().pendingCount).toBe(0);
    useSyncStatusStore.getState().setPendingCount(7);
    expect(useSyncStatusStore.getState().pendingCount).toBe(7);
  });

  it('reset returns the store to its initial shape', () => {
    useSyncStatusStore.getState().reportError('boom');
    useSyncStatusStore.getState().setPendingCount(3);
    useSyncStatusStore.getState().reset();

    const s = useSyncStatusStore.getState();
    expect(s.state).toBe('idle');
    expect(s.pendingCount).toBe(0);
    expect(s.lastError).toBeUndefined();
    expect(s.lastSyncedAt).toBeUndefined();
  });
});
