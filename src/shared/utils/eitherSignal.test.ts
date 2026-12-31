import { describe, expect, it } from 'vitest';
import { eitherSignal } from './eitherSignal';

describe('eitherSignal', () => {
  it('aborts when the first or the second signal does', () => {
    for (const which of [0, 1]) {
      const pair = [new AbortController(), new AbortController()];
      const both = eitherSignal(pair[0].signal, pair[1].signal);
      expect(both.aborted).toBe(false);
      pair[which].abort();
      expect(both.aborted).toBe(true);
    }
  });

  it('starts aborted when one signal already is', () => {
    const done = new AbortController();
    done.abort();
    expect(eitherSignal(new AbortController().signal, done.signal).aborted).toBe(true);
  });
});
