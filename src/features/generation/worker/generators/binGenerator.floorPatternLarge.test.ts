// @vitest-environment node
import { beforeAll, expect, it } from 'vitest';
import { timeBudget } from '@/test/timeBudget';
import { deriveDimensions } from '@/features/generation/worker/generators/pipeline/context';
import { outlinesAt } from './__kernel-tests__/holeProbes';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { getGenerateBin, initBrepjs } from './__kernel-tests__/wasmInit';

beforeAll(async () => {
  await initBrepjs();
});

it.each([
  { units: 8, holes: 4288 },
  { units: 10, holes: 6700 },
])(
  'builds the exact model of a $units x $units bin with its $holes floor holes',
  ({ units, holes }) => {
    const params = buildParams({
      width: units,
      depth: units,
      floorPattern: { enabled: true, pattern: 'round', scale: 0.5 },
    });
    const { baseOffsetZ, floorThickness } = deriveDimensions(params, false);
    expect(outlinesAt(getGenerateBin()(params), baseOffsetZ + floorThickness)).toBe(holes + 1);
  },
  timeBudget(180_000)
);
