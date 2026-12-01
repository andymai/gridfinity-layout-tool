import { describe, expect, it } from 'vitest';
import type { CutoutRules } from '@/agent/reader/cutoutChanges';
import { stablePocketIds } from './pocketIds';

let made = 0;
const base = {
  newId: () => `id-${++made}`,
  newSetId: () => `set-${++made}`,
} as unknown as CutoutRules;

describe('stablePocketIds', () => {
  it('gives a call the same new ids each time it prepares, and fresh ones after forget', () => {
    const ids = stablePocketIds();
    const first = ids.rulesFor('a', base);
    const named = [first.newId(), first.newSetId()];
    const again = ids.rulesFor('a', base);
    expect([again.newId(), again.newSetId()]).toEqual(named);
    ids.forget('a');
    expect(ids.rulesFor('a', base).newId()).not.toBe(named[0]);
  });

  it('keeps only the newest calls, so cards that never apply do not pile up', () => {
    const ids = stablePocketIds();
    const kept = ids.rulesFor('old', base).newId();
    for (let call = 0; call < 50; call++) ids.rulesFor(`call-${call}`, base).newId();
    expect(ids.rulesFor('old', base).newId()).not.toBe(kept);
    // A call that prepares again moves to the newest, so it keeps its ids past
    // 60 newer calls: 30 before it prepares again, and 30 after.
    const recent = ids.rulesFor('recent', base).newId();
    for (let call = 0; call < 30; call++) ids.rulesFor(`more-${call}`, base).newId();
    expect(ids.rulesFor('recent', base).newId()).toBe(recent);
    for (let call = 30; call < 60; call++) ids.rulesFor(`more-${call}`, base).newId();
    expect(ids.rulesFor('recent', base).newId()).toBe(recent);
  });
});
