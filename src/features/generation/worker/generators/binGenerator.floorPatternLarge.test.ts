// @vitest-environment node
import { expect, it } from 'vitest';
import { timeBudget } from '@/test/timeBudget';
import { floorHoles } from './__kernel-tests__/holeProbes';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { getGenerateBin, initBrepjs } from './__kernel-tests__/wasmInit';

it.each([8, 10])(
  'draws only the 67 holes for each cell on the floor of a bin with a side of %i cells',
  async (units) => {
    await initBrepjs();
    const floorPattern = { enabled: true, pattern: 'round', scale: 0.5 } as const;
    const params = buildParams({ width: units, depth: units, floorPattern });
    expect(floorHoles(getGenerateBin()(params))).toBe(67 * units ** 2);
  },
  timeBudget(180_000)
);
