import { describe, expect, it } from 'vitest';
import { easeOutCubic } from '@/shared/utils/easing';

describe('easeOutCubic', () => {
  it('runs from 0 to 1', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
  });

  it('covers less ground in each later step', () => {
    const steps = [0, 0.25, 0.5, 0.75].map((t) => easeOutCubic(t + 0.25) - easeOutCubic(t));
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeLessThan(steps[i - 1]);
  });
});
