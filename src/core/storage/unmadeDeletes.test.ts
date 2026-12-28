import { beforeEach, describe, expect, it } from 'vitest';
import { UNMADE_DELETES_KEY } from '@/core/storage/storageKeys';
import { forgetUnmadeDelete, isUnmadeDelete, noteUnmadeDelete } from '@/core/storage/unmadeDeletes';

describe('unmadeDeletes', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('names an item as it was when it left the list, and not a later copy of it', () => {
    noteUnmadeDelete('a', 2_000);

    expect(isUnmadeDelete('a', 1_000)).toBe(true);
    expect(isUnmadeDelete('a', 2_000)).toBe(true);
    expect(isUnmadeDelete('a', 3_000)).toBe(false);
    expect(isUnmadeDelete('a', undefined)).toBe(false);
    expect(isUnmadeDelete('b', 1_000)).toBe(false);
  });

  it('keeps the latest time of an item that is noted twice', () => {
    noteUnmadeDelete('a', 2_000);
    noteUnmadeDelete('a', 1_000);

    expect(isUnmadeDelete('a', 2_000)).toBe(true);
  });

  it('forgets an item whatever its time when none is given', () => {
    noteUnmadeDelete('a', 2_000);
    forgetUnmadeDelete('a');

    expect(isUnmadeDelete('a', 1_000)).toBe(false);
  });

  it('forgets an item that comes back as it was, and not for a newer copy', () => {
    noteUnmadeDelete('a', 2_000);
    forgetUnmadeDelete('a', 3_000);
    expect(isUnmadeDelete('a', 2_000)).toBe(true);

    noteUnmadeDelete('b', 1_000);
    forgetUnmadeDelete('a', 2_000);
    forgetUnmadeDelete('c', 2_000);
    expect(isUnmadeDelete('a', 2_000)).toBe(false);
    expect(isUnmadeDelete('b', 1_000)).toBe(true);
  });

  it('forgets the oldest items past 500', () => {
    for (let at = 0; at < 501; at++) noteUnmadeDelete(`item-${at}`, 1);

    expect(isUnmadeDelete('item-0', 1)).toBe(false);
    expect(isUnmadeDelete('item-1', 1)).toBe(true);
    expect(isUnmadeDelete('item-500', 1)).toBe(true);
  });

  it('names nothing when what is stored cannot be read', () => {
    localStorage.setItem(UNMADE_DELETES_KEY, '{');
    expect(isUnmadeDelete('a', 1)).toBe(false);

    noteUnmadeDelete('a', 1);
    expect(isUnmadeDelete('a', 1)).toBe(true);
  });
});
