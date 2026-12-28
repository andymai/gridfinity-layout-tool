// @vitest-environment node
import { beforeAll, expect, it } from 'vitest';
import { timeBudget } from '@/test/timeBudget';
import { deriveDimensions } from '@/features/generation/worker/generators/pipeline/context';
import { outlinesAt } from './__kernel-tests__/holeProbes';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { getGenerateBin, initBrepjs } from './__kernel-tests__/wasmInit';

beforeAll(() => initBrepjs());

it.each([8, 10])(
  'draws only the 67 holes for each cell on the floor of a bin with a side of %i cells',
  (units) => {
    const floorPattern = { enabled: true, pattern: 'round', scale: 0.5 } as const;
    const params = buildParams({ width: units, depth: units, floorPattern });
    const { baseOffsetZ: top, floorThickness } = deriveDimensions(params, false);
    expect(outlinesAt(getGenerateBin()(params), top + floorThickness)).toBe(67 * units ** 2 + 1);
  },
  timeBudget(180_000)
);
