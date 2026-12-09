import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.resetModules());

describe('the cleared mark', () => {
  it('is off for a new page, and stays on from the mark', async () => {
    vi.resetModules();
    const { isAppDataCleared, markAppDataCleared } = await import('./dataCleared');
    expect(isAppDataCleared()).toBe(false);

    markAppDataCleared();
    expect(isAppDataCleared()).toBe(true);
    markAppDataCleared();
    expect(isAppDataCleared()).toBe(true);
  });
});
