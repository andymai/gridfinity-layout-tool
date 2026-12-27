import { beforeEach, describe, expect, it, vi } from 'vitest';
import { err, ok, storageUnavailable } from '@/core/result';
import { useLibraryStore } from '@/core/store';
import { saveLibraryOverStored } from '@/core/storage';
import type * as Storage from '@/core/storage';
import type { LayoutLibrary } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { keepLibrary } from './keepLibrary';

vi.mock('@/core/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof Storage>()),
  saveLibraryOverStored: vi.fn(),
}));

const stored = (): LayoutLibrary => useLibraryStore.getState().library;

describe('keepLibrary', () => {
  let from: LayoutLibrary;
  let shown: LayoutLibrary;
  const change = (library: LayoutLibrary): LayoutLibrary => ({ ...library, entries: [] });
  const seenAtSuppress: LayoutLibrary[] = [];
  const suppress = (): void => void seenAtSuppress.push(stored());

  beforeEach(() => {
    resetAllStores();
    seenAtSuppress.length = 0;
    from = stored();
    shown = change(from);
    useLibraryStore.getState().setLibrary(shown);
  });

  it('shows the library that the save wrote', async () => {
    const written = { ...shown, folders: [] };
    vi.mocked(saveLibraryOverStored).mockResolvedValue(ok(written));
    await keepLibrary(shown, { from, change, suppress }, 'a');
    expect(saveLibraryOverStored).toHaveBeenCalledWith(from, change);
    expect(stored()).toEqual(written);
    expect(seenAtSuppress).toEqual([shown]);
  });

  it('takes the change back when the save fails, and says so before the store changes', async () => {
    vi.mocked(saveLibraryOverStored).mockResolvedValue(err(storageUnavailable('indexedDB')));
    await expect(keepLibrary(shown, { from, change, suppress }, 'a')).rejects.toThrow('a');
    expect(stored()).toBe(from);
    expect(seenAtSuppress).toEqual([shown]);
  });

  it('leaves a library alone that came during the failed save', async () => {
    const newer = { ...shown, folders: [] };
    vi.mocked(saveLibraryOverStored).mockImplementation(() => {
      useLibraryStore.getState().setLibrary(newer);
      return Promise.resolve(err(storageUnavailable('indexedDB')));
    });
    await expect(keepLibrary(shown, { from, change, suppress }, 'a')).rejects.toThrow();
    expect(stored()).toBe(newer);
    expect(seenAtSuppress).toEqual([]);
  });
});
