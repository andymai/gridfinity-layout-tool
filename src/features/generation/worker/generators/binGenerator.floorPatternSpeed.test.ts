// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { measureVolume, unwrap } from 'brepjs';
import { clearAllCaches, getLastSolid } from '@/features/generation/worker/generators/shapeCache';
import { meshTopologyStats } from './__kernel-tests__/meshAssertions';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { getGenerateBin, initBrepjs } from './__kernel-tests__/wasmInit';

const HOLES_PER_CELL = 67;

const floorPatterned = (units: number) =>
  buildParams({
    width: units,
    depth: units,
    floorPattern: { enabled: true, pattern: 'round', scale: 0.5 },
  });

function expectExport(units: number, volume: number): void {
  const mesh = getGenerateBin()(floorPatterned(units), undefined, true);
  const solid = getLastSolid();
  if (!solid) throw new Error('expected an exported solid');
  expect(unwrap(measureVolume(solid))).toBeCloseTo(volume, 2);
  expect(meshTopologyStats(mesh)).toMatchObject({
    boundaryEdges: 0,
    nonManifoldEdges: 0,
    eulerCharacteristic: 2 - 2 * HOLES_PER_CELL * units ** 2,
  });
}

describe('exact model of a bin with the default floor pattern', () => {
  beforeAll(async () => {
    await initBrepjs();
  });

  beforeEach(() => {
    clearAllCaches();
  });

  it.each([
    { units: 1, volume: 11094.379 },
    { units: 2, volume: 36885.119 },
  ])('keeps the volume and the holes at $units x $units', ({ units, volume }) => {
    expectExport(units, volume);
  });
});
