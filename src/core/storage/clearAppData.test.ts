// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { clearAllAppData, clearStoredLayouts } from './clearAppData';
import { _resetAppDataCleared, isPageLeaving } from './dataCleared';
import { isWipePending, noteWipe } from './pendingWipe';
import { EVENTS_STORE, eventDb } from '@/core/storage/backends/eventDb';
import { eventStore } from '@/core/cqrs/store/eventStore';
import { commandId, correlationId, eventId } from '@/core/cqrs/types';
import { layoutId } from '@/core/types';

const mockClearIndexedDB = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockPruneAnalyticsData = vi.hoisted(() => vi.fn());
const mockClearEmailContact = vi.hoisted(() => vi.fn());
const mockClearLabelSizesCache = vi.hoisted(() => vi.fn());

vi.mock('./backends/indexedDB', () => ({
  clearAllData: mockClearIndexedDB,
}));

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  pruneAnalyticsData: mockPruneAnalyticsData,
  clearEmailContact: mockClearEmailContact,
}));

vi.mock('@/shared/analytics/labelSizesCache', () => ({
  clearLabelSizesCache: mockClearLabelSizesCache,
}));

const databaseNames = async (): Promise<(string | undefined)[]> =>
  (await indexedDB.databases()).map((database) => database.name);

async function makeDatabase(name: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('store');
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(new Error('the open failed'));
  });
  expect(await databaseNames()).toContain(name);
}

describe('clearAllAppData', () => {
  beforeEach(() => {
    _resetAppDataCleared();
    mockClearIndexedDB.mockClear();
    mockPruneAnalyticsData.mockClear();
    mockClearEmailContact.mockClear();
    mockClearLabelSizesCache.mockClear();
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe('cleanup function calls', () => {
    it('calls clearAllData (IndexedDB)', async () => {
      await clearAllAppData();
      expect(mockClearIndexedDB).toHaveBeenCalledTimes(1);
    });

    it('calls pruneAnalyticsData', async () => {
      await clearAllAppData();
      expect(mockPruneAnalyticsData).toHaveBeenCalledTimes(1);
    });

    it('removes the product email contact before the analytics ID is pruned', async () => {
      await clearAllAppData();
      expect(mockClearEmailContact).toHaveBeenCalledTimes(1);
      expect(mockClearEmailContact.mock.invocationCallOrder[0]).toBeLessThan(
        mockPruneAnalyticsData.mock.invocationCallOrder[0]
      );
    });

    it('calls clearLabelSizesCache', async () => {
      await clearAllAppData();
      expect(mockClearLabelSizesCache).toHaveBeenCalledTimes(1);
    });

    it('calls all three cleanup functions on a single invocation', async () => {
      await clearAllAppData();
      expect(mockClearIndexedDB).toHaveBeenCalledTimes(1);
      expect(mockPruneAnalyticsData).toHaveBeenCalledTimes(1);
      expect(mockClearLabelSizesCache).toHaveBeenCalledTimes(1);
    });
  });

  describe('localStorage clearing', () => {
    it('removes a non-preserved localStorage key', async () => {
      localStorage.setItem('gridfinity-layout-abc123', '{"some":"data"}');
      await clearAllAppData();
      expect(localStorage.getItem('gridfinity-layout-abc123')).toBeNull();
    });

    it('removes multiple non-preserved localStorage keys', async () => {
      localStorage.setItem('gridfinity-layout-abc', '{}');
      localStorage.setItem('gridfinity-library', '[]');
      localStorage.setItem('gridfinity-onboarding', 'true');
      await clearAllAppData();
      expect(localStorage.getItem('gridfinity-layout-abc')).toBeNull();
      expect(localStorage.getItem('gridfinity-library')).toBeNull();
      expect(localStorage.getItem('gridfinity-onboarding')).toBeNull();
    });

    it('preserves gridfinity-settings-v1', async () => {
      const settingsValue = '{"theme":"dark","language":"en"}';
      localStorage.setItem('gridfinity-settings-v1', settingsValue);
      await clearAllAppData();
      expect(localStorage.getItem('gridfinity-settings-v1')).toBe(settingsValue);
    });

    it('preserves gridfinity-settings-v1 while removing other keys', async () => {
      const settingsValue = '{"theme":"dark"}';
      localStorage.setItem('gridfinity-settings-v1', settingsValue);
      localStorage.setItem('gridfinity-layout-xyz', '{"bins":[]}');
      localStorage.setItem('some-migration-flag', 'done');
      await clearAllAppData();
      expect(localStorage.getItem('gridfinity-settings-v1')).toBe(settingsValue);
      expect(localStorage.getItem('gridfinity-layout-xyz')).toBeNull();
      expect(localStorage.getItem('some-migration-flag')).toBeNull();
    });

    it('handles empty localStorage gracefully', async () => {
      // localStorage is already empty from beforeEach
      await expect(clearAllAppData()).resolves.toBeUndefined();
    });

    it('handles localStorage with only the preserved key', async () => {
      localStorage.setItem('gridfinity-settings-v1', '{"theme":"light"}');
      await clearAllAppData();
      expect(Object.keys(localStorage).sort()).toEqual([
        'gridfinity-data-cleared',
        'gridfinity-settings-v1',
      ]);
      expect(localStorage.getItem('gridfinity-settings-v1')).toBe('{"theme":"light"}');
    });

    it('keeps a sign-out and a wipe that are not done', async () => {
      localStorage.setItem('gflt-pending-sign-out', 'u1:100');
      noteWipe();
      await clearAllAppData();
      expect(localStorage.getItem('gflt-pending-sign-out')).toBe('u1:100');
      expect(isWipePending()).toBe(true);
    });

    it('keeps the account that the designs it leaves belong to', async () => {
      localStorage.setItem('gflt-last-signed-in-user', 'u1');
      await clearAllAppData();
      expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('u1');
    });
  });

  describe('event log', () => {
    /** Read as the page sees it after the reload. */
    const logged = () => {
      _resetAppDataCleared();
      return eventDb.run((db) => db.count(EVENTS_STORE));
    };

    it('empties the log of edits', async () => {
      await eventDb.run((db) => db.put(EVENTS_STORE, { meta: { id: 'evt_1' } }));
      expect(await logged()).toBe(1);

      await clearAllAppData();

      expect(await logged()).toBe(0);
    });

    it('removes an edit that reaches the log while the clear runs', async () => {
      mockClearIndexedDB.mockImplementationOnce(async () => {
        await eventDb.run((db) => db.put(EVENTS_STORE, { meta: { id: 'evt_other_tab' } }));
      });
      await clearAllAppData();
      expect(await logged()).toBe(0);
    });

    it('keeps edits out of the log until the app reloads', async () => {
      await clearAllAppData();
      await eventStore.append([
        {
          type: 'layout.renamed',
          payload: { name: 'Edited after the clear' },
          meta: {
            id: eventId('evt_late'),
            correlationId: correlationId('cor_late'),
            commandId: commandId('cmd_late'),
            timestamp: 1,
            version: 1,
            aggregateId: layoutId('layout_1'),
          },
        } as never,
      ]);
      expect(await logged()).toBe(0);
    });

    it('empties the log when the layout database fails', async () => {
      await eventDb.run((db) => db.put(EVENTS_STORE, { meta: { id: 'evt_1' } }));
      mockClearIndexedDB.mockRejectedValueOnce(new Error('no database'));

      await expect(clearAllAppData()).rejects.toThrow('no database');

      expect(await logged()).toBe(0);
    });

    it('clears the rest when the log fails', async () => {
      const run = vi.spyOn(eventDb, 'run').mockRejectedValue(new Error('no database'));
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      await expect(clearAllAppData()).resolves.toBeUndefined();

      expect(warn).toHaveBeenCalled();
      run.mockRestore();
      warn.mockRestore();
    });
  });

  describe('other tabs', () => {
    const signal = () => localStorage.getItem('gridfinity-data-cleared');

    async function openOtherTab() {
      vi.resetModules();
      const tab = await import('./dataCleared');
      return { tab, stop: tab.followClearsInOtherTabs() };
    }

    it('stand still from before the first delete, and start again after the last', async () => {
      const replace = vi.fn();
      vi.stubGlobal('location', { replace });
      const { tab, stop } = await openOtherTab();
      const hear = () =>
        window.dispatchEvent(new StorageEvent('storage', { key: 'gridfinity-data-cleared' }));
      mockClearEmailContact.mockImplementationOnce(() => {
        expect(tab.isPageLeaving()).toBe(true);
      });
      mockClearIndexedDB.mockImplementationOnce(() => {
        hear();
        expect(replace).not.toHaveBeenCalled();
        return Promise.resolve();
      });

      await clearAllAppData();
      hear();

      expect(replace).toHaveBeenCalledExactlyOnceWith('/');
      expect(isPageLeaving()).toBe(true);
      stop();
      vi.unstubAllGlobals();
    });

    it('start again when the layout database fails, and no page saves any more', async () => {
      mockClearIndexedDB.mockRejectedValueOnce(new Error('no database'));
      await expect(clearAllAppData()).rejects.toThrow('no database');
      expect(signal()).toMatch(/ done$/);
      expect(isPageLeaving()).toBe(true);
    });
  });

  it.each([
    ['a full clear', clearAllAppData],
    ['a clear of the layouts', clearStoredLayouts],
  ])('%s deletes the saved shapes of designs', async (_title, clear) => {
    const caches = ['gridfinity-mesh-cache', 'gridfinity-baseplate-export-v1'];
    for (const name of caches) await makeDatabase(name);
    await clear();
    const left = await databaseNames();
    expect(caches.filter((name) => left.includes(name))).toEqual([]);
  });

  describe('Ask AI chats', () => {
    const HISTORY_DB = 'gridfinity-ask-ai-history-v1';

    afterEach(() => {
      sessionStorage.clear();
    });

    it('deletes the chat history database', async () => {
      await makeDatabase(HISTORY_DB);

      await clearAllAppData();

      expect(await databaseNames()).not.toContain(HISTORY_DB);
    });

    it('removes the open chat of this tab, and keeps the other session keys', async () => {
      sessionStorage.setItem('gridfinity:ask-ai', '{"sessionId":"a","turns":[]}');
      sessionStorage.setItem('gridfinity:ask-ai-decisions', '{}');
      sessionStorage.setItem('gridfinity:ask-ai-reads-chat', '1');
      sessionStorage.setItem('gridfinity:ask-ai-draft', 'a question');
      sessionStorage.setItem('gridfinity-docs:ask-ai', '{"sessionId":"b","turns":[]}');
      sessionStorage.setItem('gridfinity-other', 'stays');

      await clearAllAppData();

      expect(Object.keys(sessionStorage)).toEqual(['gridfinity-other']);
    });

    it('marks the data as cleared before it removes any, and until the page reloads', async () => {
      vi.resetModules();
      const fresh = await import('./clearAppData');
      const { isAppDataCleared } = await import('./dataCleared');
      expect(isAppDataCleared()).toBe(false);

      let whileClearing = false;
      mockClearIndexedDB.mockImplementationOnce(async () => {
        whileClearing = isAppDataCleared();
      });
      await fresh.clearAllAppData();
      expect(whileClearing).toBe(true);
      expect(isAppDataCleared()).toBe(true);
    });

    it('does not throw when sessionStorage is blocked', async () => {
      const key = vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
        throw new Error('blocked');
      });
      sessionStorage.setItem('gridfinity:ask-ai', '{}');

      await expect(clearAllAppData()).resolves.toBeUndefined();

      key.mockRestore();
    });
  });

  describe('localStorage error handling', () => {
    it('does not throw when localStorage.key throws', async () => {
      const originalKey = localStorage.key.bind(localStorage);
      Object.defineProperty(localStorage, 'key', {
        configurable: true,
        value: () => {
          throw new Error('localStorage unavailable');
        },
      });

      // Even though localStorage.key throws, the function should not propagate
      await expect(clearAllAppData()).resolves.toBeUndefined();

      Object.defineProperty(localStorage, 'key', {
        configurable: true,
        value: originalKey,
      });
    });

    it('does not throw when localStorage.removeItem throws', async () => {
      localStorage.setItem('some-key', 'value');

      const originalRemoveItem = localStorage.removeItem.bind(localStorage);
      Object.defineProperty(localStorage, 'removeItem', {
        configurable: true,
        value: () => {
          throw new Error('storage quota exceeded');
        },
      });

      await expect(clearAllAppData()).resolves.toBeUndefined();

      Object.defineProperty(localStorage, 'removeItem', {
        configurable: true,
        value: originalRemoveItem,
      });
    });

    it('still calls all cleanup functions even when localStorage throws', async () => {
      Object.defineProperty(localStorage, 'key', {
        configurable: true,
        value: () => {
          throw new Error('storage error');
        },
      });

      await clearAllAppData();

      // Sync cleanup runs before/after the try/catch; IDB runs last but is still called
      expect(mockClearIndexedDB).toHaveBeenCalledTimes(1);
      expect(mockPruneAnalyticsData).toHaveBeenCalledTimes(1);
      expect(mockClearLabelSizesCache).toHaveBeenCalledTimes(1);

      Object.defineProperty(localStorage, 'key', {
        configurable: true,
        value: Storage.prototype.key,
      });
    });
  });
});

/** A browser that cannot delete one of its databases. */
function failToDelete(database: string): void {
  const remove = indexedDB.deleteDatabase.bind(indexedDB);
  vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation((name) => {
    if (name !== database) return remove(name);
    const request = { error: new DOMException('damaged'), onerror: null as (() => void) | null };
    queueMicrotask(() => request.onerror?.());
    return request as unknown as IDBOpenDBRequest;
  });
}

describe('a database that cannot be deleted', () => {
  beforeEach(() => {
    _resetAppDataCleared();
    mockClearIndexedDB.mockClear();
    failToDelete('gridfinity-mesh-cache');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fails the removal of the layouts, whose shapes it holds', async () => {
    await expect(clearStoredLayouts()).rejects.toThrow('damaged');
  });

  it('fails a full clear, which removes the rest all the same', async () => {
    await makeDatabase('gridfinity-ask-ai-history-v1');
    await expect(clearAllAppData()).rejects.toThrow('damaged');
    expect(mockClearIndexedDB).toHaveBeenCalledOnce();
    expect(await databaseNames()).not.toContain('gridfinity-ask-ai-history-v1');
  });

  it('waits for the layouts to go before it reports the failure', async () => {
    const leavingWhileRemoved = vi.fn();
    mockClearIndexedDB.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      leavingWhileRemoved(isPageLeaving());
    });
    await expect(clearAllAppData()).rejects.toThrow('damaged');
    expect(leavingWhileRemoved.mock.calls).toEqual([[false]]);
  });
});

describe('in a browser without IndexedDB', () => {
  beforeEach(() => {
    _resetAppDataCleared();
    localStorage.clear();
    vi.stubGlobal('indexedDB', undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['a full clear', clearAllAppData],
    ['a clear of the layouts', clearStoredLayouts],
  ])('%s removes the layout made there and its note', async (_title, clear) => {
    localStorage.setItem('gridfinity-layout-a', '{}');
    localStorage.setItem('gridfinity-made-without-database', '"a"');

    await clear();

    expect(localStorage.getItem('gridfinity-layout-a')).toBeNull();
    expect(localStorage.getItem('gridfinity-made-without-database')).toBeNull();
  });
});

describe('clearStoredLayouts', () => {
  it('removes the notes about layouts and folders that went without a person', async () => {
    localStorage.setItem('gflt-unmade-deletes', '{"a":1}');

    await clearStoredLayouts();

    expect(localStorage.getItem('gflt-unmade-deletes')).toBeNull();
  });

  it('keeps the layouts in localStorage when the database fails, so the person loses none', async () => {
    localStorage.setItem('gridfinity-layout-a', '{}');
    mockClearIndexedDB.mockRejectedValueOnce(new Error('no database'));
    await expect(clearStoredLayouts()).rejects.toThrow('no database');
    expect(localStorage.getItem('gridfinity-layout-a')).toBe('{}');

    await clearStoredLayouts();
    expect(localStorage.getItem('gridfinity-layout-a')).toBeNull();
  });
});
