import { inject } from 'vitest';
import { cpuTimeMs, timeBudget } from '@/test/timeBudget';

describe('timeBudget', () => {
  it('grows a budget only under coverage', () => {
    expect(timeBudget(1000)).toBe(inject('coverage') ? 10_000 : 1000);
  });
});

describe('cpuTimeMs', () => {
  it('counts the work of this thread, and not the time that it waits', async () => {
    const start = cpuTimeMs();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const waited = cpuTimeMs() - start;
    expect(waited).toBeLessThan(150);

    const until = performance.now() + 100;
    while (performance.now() < until);
    expect(cpuTimeMs() - start).toBeGreaterThan(waited);
  });
});
