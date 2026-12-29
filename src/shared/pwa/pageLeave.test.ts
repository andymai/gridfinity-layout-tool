// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as PageLeave from '@/shared/pwa/pageLeave';
import { resetAllStores } from '@/test/testUtils';

const heard = new Set<unknown>();
let pageLeave: typeof PageLeave;

beforeEach(async () => {
  resetAllStores();
  heard.clear();
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation(
    (type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'beforeunload') heard.add(listener);
      add(type, listener);
    }
  );
  vi.spyOn(window, 'removeEventListener').mockImplementation(
    (type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'beforeunload') heard.delete(listener);
      remove(type, listener);
    }
  );
  vi.resetModules();
  pageLeave = await import('@/shared/pwa/pageLeave');
});

afterEach(() => {
  pageLeave.__resetPageLeaveForTests();
  vi.restoreAllMocks();
});

describe('watchLeaving', () => {
  it('keeps no beforeunload listener while nothing loads, so Firefox can restore the page', () => {
    expect(heard.size).toBe(0);
  });

  it('listens until the last load ends', async () => {
    let endFirst = (): void => {};
    const first = pageLeave.watchLeaving(new Promise<void>((resolve) => (endFirst = resolve)));
    const second = pageLeave.watchLeaving(Promise.reject(new Error('missing')));

    await expect(second).rejects.toThrow('missing');
    expect(heard.size).toBe(1);

    endFirst();
    await first;
    expect(heard.size).toBe(0);
  });

  it('gives the value of the load', async () => {
    expect(await pageLeave.watchLeaving(Promise.resolve('part'))).toBe('part');
  });
});
