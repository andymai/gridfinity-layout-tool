import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SLOW, within } from './within';

describe('within', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('gives the result of work that settles in time', async () => {
    await expect(within(Promise.resolve(7), 1000)).resolves.toBe(7);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives SLOW when the work outlasts the limit', async () => {
    const result = within(new Promise<number>(() => {}), 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toBe(SLOW);
  });

  it('passes a failure of the work on', async () => {
    await expect(within(Promise.reject(new Error('no')), 1000)).rejects.toThrow('no');
  });
});
