// @vitest-environment node
import { beforeAll, expect, it } from 'vitest';
import { cpuTimeMs, timeBudget } from '@/test/timeBudget';
import { deriveDimensions } from '@/features/generation/worker/generators/pipeline/context';
import { outlinesAt } from './__kernel-tests__/holeProbes';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { getGenerateBin, initBrepjs } from './__kernel-tests__/wasmInit';

beforeAll(() => initBrepjs());

it.each([
  { units: 5, holes: 1675, seconds: 30 },
  { units: 8, holes: 4288, seconds: 90 },
  { units: 10, holes: 6700, seconds: 150 },
])(
  'draws only the $holes holes on the floor of a $units x $units bin, in less than $seconds s',
  ({ units, holes, seconds }) => {
    const floorPattern = { enabled: true, pattern: 'round', scale: 0.5 } as const;
    const params = buildParams({ width: units, depth: units, floorPattern });
    const { baseOffsetZ, floorThickness } = deriveDimensions(params, false);
    const start = cpuTimeMs();
    const mesh = getGenerateBin()(params);
    expect(cpuTimeMs() - start).toBeLessThan(timeBudget(seconds * 1000));
    expect(outlinesAt(mesh, baseOffsetZ + floorThickness)).toBe(holes + 1);
  },
  timeBudget(180_000)
);
