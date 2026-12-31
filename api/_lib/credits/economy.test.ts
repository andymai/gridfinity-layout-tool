import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEEP_IN_QUESTIONS } from '../agent/index.js';
import { USE_MICRO_USD, economy } from './economy.js';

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

  it('holds for a question on Deep what the app says that it takes', () => {
    const { deep, standard } = USE_MICRO_USD;
    expect(Math.ceil(deep / standard)).toBe(DEEP_IN_QUESTIONS);
  });
});
