import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TracedOutline } from '@/agent/reader/cutoutNew';
import type * as Store from './photoOutlineStore';

const outline = (long: number): TracedOutline => ({
  units: 'mm',
  long,
  slack: 0,
  points: [
    [0, 0],
    [long, 0],
    [long, 10],
  ],
});
const tools = (long: number): Map<string, TracedOutline> =>
  new Map([
    ['t1', outline(long)],
    ['t2', outline(long + 1)],
  ]);

let store: typeof Store;

beforeEach(async () => {
  vi.resetModules();
  store = await import('./photoOutlineStore');
});

describe('the outlines that a tab keeps', () => {
  it('gives an outline by the key of its photo and its id', () => {
    store.keepPhotoOutlines('3f9a2c', tools(50));
    expect(store.photoOutline('3f9a2c.t1')?.long).toBe(50);
    expect(store.photoOutline('3f9a2c.t2')?.long).toBe(51);
  });

  it.each(['3f9a2c.t3', 'aaaaaa.t1', '3f9a2c', '', 'constructor.t1', '3f9a2c.constructor'])(
    'gives nothing for %j',
    (trace) => {
      store.keepPhotoOutlines('3f9a2c', tools(50));
      expect(store.photoOutline(trace)).toBeNull();
    }
  );

  it('keeps the 4 photos that it took last', () => {
    for (const [index, key] of ['a00000', 'b00000', 'c00000', 'd00000', 'e00000'].entries()) {
      store.keepPhotoOutlines(key, tools(index + 10));
    }
    expect(store.photoOutline('a00000.t1')).toBeNull();
    expect(store.photoOutline('b00000.t1')?.long).toBe(11);
    expect(store.photoOutline('e00000.t1')?.long).toBe(14);
  });

  it('takes a photo again after newer photos pushed it out', () => {
    const first = tools(10);
    store.keepPhotoOutlines('a00000', first);
    for (const key of ['b00000', 'c00000', 'd00000', 'e00000']) {
      store.keepPhotoOutlines(key, tools(20));
    }
    store.keepPhotoOutlines('a00000', first);
    expect(store.photoOutline('a00000.t1')?.long).toBe(10);
    expect(store.photoOutline('b00000.t1')).toBeNull();
  });

  it('counts a photo with new outlines as the newest', () => {
    for (const key of ['a00000', 'b00000', 'c00000', 'd00000']) {
      store.keepPhotoOutlines(key, tools(10));
    }
    store.keepPhotoOutlines('a00000', tools(30));
    store.keepPhotoOutlines('e00000', tools(20));
    expect(store.photoOutline('a00000.t1')?.long).toBe(30);
    expect(store.photoOutline('b00000.t1')).toBeNull();
  });

  it('changes its revision with each change, and not for the same outlines again', () => {
    const start = store.photoOutlinesRevision();
    const kept = tools(10);
    store.keepPhotoOutlines('a00000', kept);
    const once = store.photoOutlinesRevision();
    expect(once).not.toBe(start);
    store.keepPhotoOutlines('a00000', kept);
    expect(store.photoOutlinesRevision()).toBe(once);
    store.keepPhotoOutlines('a00000', tools(12));
    expect(store.photoOutlinesRevision()).not.toBe(once);
  });
});
