import { describe, expect, it, vi } from 'vitest';
import type * as PlanModule from '@/shared/plan/buildPlanLayout';
import { planDrawersInput } from '../contract/planDrawers';
import { runPlanDrawers } from './planDrawers';

const builds = vi.hoisted(() => ({ count: 0 }));

vi.mock('@/shared/plan/buildPlanLayout', async (actual) => {
  const real = await actual<typeof PlanModule>();
  return {
    ...real,
    buildPlanLayout: (...args: Parameters<typeof real.buildPlanLayout>) => {
      builds.count++;
      return real.buildPlanLayout(...args);
    },
  };
});

describe('runPlanDrawers work', () => {
  it('builds 6 more plans at most for the bins that found no place', () => {
    const drawers = Array.from({ length: 8 }, (_, i) => ({
      name: `D${i}`,
      grid: { width: 3, depth: 3, height: 6 },
    }));
    const result = runPlanDrawers(
      planDrawersInput.parse({
        drawers,
        bins: [{ label: 'Tray', width: 2, depth: 2, height: 3, count: 16 }],
      }),
      { origin: 'https://example.test' }
    );
    expect(result.data?.drawers.map((drawer) => drawer.stashed.length)).toEqual(Array(8).fill(1));
    // 8 to size the drawers, 8 plans, and 6 tries.
    expect(builds.count).toBe(22);
  });
});
