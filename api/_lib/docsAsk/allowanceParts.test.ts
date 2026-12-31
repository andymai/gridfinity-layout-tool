import { describe, expect, it } from 'vitest';
import { ALLOWANCE_PARTS } from '../agent/index.js';
import { USE_MICRO_USD } from '../credits/economy.js';

describe('the parts that the app counts the allowance in', () => {
  it('are in the ratio of what a trace and a question on Standard hold', () => {
    const { trace, standard } = USE_MICRO_USD;
    expect(trace * ALLOWANCE_PARTS.questions).toBe(standard * ALLOWANCE_PARTS.traces);
  });
});
