// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLibraryStore } from '@/core/store';
import { setStoredLibrary } from '@/core/store/library';
import { deleteChange } from '@/core/sync/adapters/deleteChange';
import type { AdapterChange } from '@/core/sync/adapters/types';
import { resetAllStores } from '@/test/testUtils';

const NOW = 5000;

describe('deleteChange', () => {
  beforeEach(() => {
    resetAllStores();
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['now, for an edit in the past', 1000, NOW],
    ['just after an edit that is ahead of the clock', 9000, 9001],
  ])('gives a delete of this tab the time %s', (_name, lastEditAt, modifiedAt) => {
    expect(deleteChange('a', lastEditAt)).toEqual({ kind: 'delete', id: 'a', modifiedAt });
  });

  it.each([undefined, Number.NaN, Infinity, -Infinity])(
    'gives a finite time to a delete of an entry with the time %s',
    async (time) => {
      const LOADED_AT = NOW - 1000;
      vi.resetModules();
      vi.setSystemTime(LOADED_AT);
      const fresh = await import('@/core/sync/adapters/deleteChange');
      const store = await import('@/core/store/library');
      vi.setSystemTime(NOW);
      const lastEditAt = time as number;
      const seen: AdapterChange[] = [fresh.deleteChange('own', lastEditAt)];
      const unsubscribe = store.useLibraryStore.subscribe(() => {
        seen.push(fresh.deleteChange('other', lastEditAt));
      });

      store.setStoredLibrary({ ...store.useLibraryStore.getState().library });
      unsubscribe();

      expect(seen.map(({ modifiedAt }) => modifiedAt)).toEqual([NOW, LOADED_AT]);
    }
  );

  it('gives only a delete of another tab the time just after the last edit', () => {
    const seen: AdapterChange[] = [];
    const unsubscribe = useLibraryStore.subscribe(() => {
      seen.push(deleteChange('own', 1000), deleteChange('other', 1000));
    });

    setStoredLibrary({ ...useLibraryStore.getState().library }, (id) => id === 'own');
    unsubscribe();

    expect(seen).toEqual([
      { kind: 'delete', id: 'own', modifiedAt: NOW },
      { kind: 'delete', id: 'other', modifiedAt: 1001, isOfOtherTab: true },
    ]);
  });
});
