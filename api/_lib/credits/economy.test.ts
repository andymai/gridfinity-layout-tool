import { afterEach, describe, expect, it, vi } from 'vitest';
import { creditPrice, economy } from './economy.js';

afterEach(() => vi.unstubAllEnvs());

const prices = (pass: boolean): number[] =>
  (['trace', 'standard', 'deep'] as const).map((action) => creditPrice(action, pass));

describe('the economy', () => {
  it.each([undefined, '', 'true', 'v1', 'V2'])('stays the old one for AI_ECONOMY=%s', (value) => {
    vi.stubEnv('AI_ECONOMY', value);
    expect(economy()).toBe('v1');
    expect(prices(false)).toEqual([1, 1, 2]);
    expect(prices(true)).toEqual([1, 1, 2]);
  });

  it('prices each action by its own cost with v2, and Deep lower with a pass', () => {
    vi.stubEnv('AI_ECONOMY', 'v2');
    expect(economy()).toBe('v2');
    expect(prices(false)).toEqual([1, 2, 5]);
    expect(prices(true)).toEqual([1, 2, 3]);
  });
});
