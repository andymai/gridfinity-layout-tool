// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { measureVolume, unwrap } from 'brepjs';
import { timeBudget } from '@/test/timeBudget';
import { fusePlugs } from '@/features/generation/worker/generators/pipeline/floorPlugs';
import { deriveDimensions } from '@/features/generation/worker/generators/pipeline/context';
import { clearAllCaches, getLastSolid } from '@/features/generation/worker/generators/shapeCache';
import { outlinesAt } from './__kernel-tests__/holeProbes';
import { meshTopologyStats } from './__kernel-tests__/meshAssertions';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { getGenerateBin, getGenerateSplitPreview, initBrepjs } from './__kernel-tests__/wasmInit';

vi.mock('@/features/generation/worker/generators/pipeline/floorPlugs', { spy: true });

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
    vi.clearAllMocks();
  });

  it.each([
    { units: 1, volume: 11094.379 },
    { units: 2, volume: 36885.119 },
    { units: 3, volume: 76991.566 },
  ])('keeps the volume and the holes at $units x $units', ({ units, volume }) => {
    expectExport(units, volume);
    expect(fusePlugs).toHaveBeenCalled();
  });

  it('falls back to the plain cut when the socket cannot carry the floor', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(fusePlugs).mockImplementationOnce(() => {
      throw new Error('no fuse');
    });
    expectExport(1, 11094.379);
    expect(warn.mock.calls.flat().map(String).join(' ')).toContain('takes the plain cut');
    warn.mockRestore();
  });

  it('draws only the holes on the floor of the pieces of a split bin', () => {
    const params = floorPatterned(2);
    const { baseOffsetZ, floorThickness } = deriveDimensions(params, true);
    const { pieces } = getGenerateSplitPreview()(params, [0], []);
    const outlines = pieces.map((piece) => outlinesAt(piece, baseOffsetZ + floorThickness));
    expect(outlines).toEqual([2 * HOLES_PER_CELL + 1, 2 * HOLES_PER_CELL + 1]);
  });

  it('draws each hole and no other line on the floor of a 5 x 5 bin, in less than 30 s', () => {
    const params = floorPatterned(5);
    const { baseOffsetZ, floorThickness } = deriveDimensions(params, false);
    const start = performance.now();
    const mesh = getGenerateBin()(params);
    expect(performance.now() - start).toBeLessThan(timeBudget(30_000));
    expect(outlinesAt(mesh, baseOffsetZ + floorThickness)).toBe(HOLES_PER_CELL * 25 + 1);
  });
});
