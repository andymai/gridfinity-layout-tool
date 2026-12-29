import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDatabaseMissing } from './missingDatabase';

describe('isDatabaseMissing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is true only when the browser has no indexedDB global', () => {
    expect(isDatabaseMissing()).toBe(false);
    vi.stubGlobal('indexedDB', undefined);
    expect(isDatabaseMissing()).toBe(true);
    Reflect.deleteProperty(globalThis, 'indexedDB');
    expect(isDatabaseMissing()).toBe(true);
  });
});
