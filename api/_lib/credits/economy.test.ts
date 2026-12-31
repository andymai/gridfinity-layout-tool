import { afterEach, describe, expect, it, vi } from 'vitest';
import { economy } from './economy.js';

afterEach(() => vi.unstubAllEnvs());

describe('the economy', () => {
  it.each([undefined, '', 'true', 'v1', 'V2'])('stays the old one for AI_ECONOMY=%s', (value) => {
    vi.stubEnv('AI_ECONOMY', value);
    expect(economy()).toBe('v1');
  });

  it('is the new one for v2', () => {
    vi.stubEnv('AI_ECONOMY', 'v2');
    expect(economy()).toBe('v2');
  });
});
