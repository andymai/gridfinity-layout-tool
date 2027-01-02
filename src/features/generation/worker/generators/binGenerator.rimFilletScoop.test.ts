// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { measureVolume, unwrap } from 'brepjs';
import { analyze } from '@/features/generation/worker/generators/__kernel-tests__/exportIntegrityRunner';
import { columnCrossings } from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { initBrepjs } from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import { exportBin, generateBin } from '@/features/generation/worker/generators/binGenerator';
import { clearAllCaches, getLastSolid } from '@/features/generation/worker/generators/shapeCache';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, ScoopSide } from '@/shared/types/bin';

beforeAll(initBrepjs, 60_000);
beforeEach(clearAllCaches);

interface Row {
  readonly name: string;
  readonly size: readonly [number, number, number];
  readonly grid?: readonly [number, number, number[]];
  readonly side: ScoopSide;
  readonly wall?: number;
  readonly volume?: number;
}

function binParams({ size, grid = [1, 1, [0]], side, wall = 1.2 }: Row): BinParams {
  const [width, depth, height] = size;
  const [cols, rows, cells] = grid;
  return {
    ...DEFAULT_BIN_PARAMS,
    width,
    depth,
    height,
    wallThickness: wall,
    interiorFilletMm: 1,
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols, rows, cells },
    scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true, style: 'curved', side },
    base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false, rimFillet: true, rimFilletRadius: 1 },
    label: { ...DEFAULT_BIN_PARAMS.label, enabled: false },
  };
}

async function expectSoundExport(params: BinParams, name: string): Promise<number> {
  const { data } = await exportBin(params, 'stl');
  const stats = analyze(data, name);
  expect(stats.boundaryEdges).toBe(0);
  expect(stats.nonManifoldEdges).toBe(0);
  expect(stats.minFinite).toBe(true);
  return stats.volume;
}

const REFUSED: readonly Row[] = [
  { name: '2x2x2 front', size: [2, 2, 2], side: 'front' },
  { name: '2x2x2 left', size: [2, 2, 2], side: 'left' },
  { name: '1x1x2 left', size: [1, 1, 2], side: 'left' },
  { name: '2x2x3, 2 columns, left', size: [2, 2, 3], grid: [2, 1, [0, 1]], side: 'left' },
  { name: '2x2x3, 2 rows, front', size: [2, 2, 3], grid: [1, 2, [0, 1]], side: 'front' },
  { name: '2x2x2 front, 1 mm radius', size: [2, 2, 2], side: 'front', wall: 2.4 },
];

const ACCEPTED: readonly Row[] = [
  { name: '2x2x3 front', size: [2, 2, 3], side: 'front', volume: 52316.479 },
  {
    name: '2x2x6, 3 columns, left',
    size: [2, 2, 6],
    grid: [4, 1, [0, 0, 1, 2]],
    side: 'left',
    volume: 68512.355,
  },
];

describe('rim fillet over an interior fillet and a scoop', () => {
  it.each(REFUSED)('exports $name with its rim round on every wall', async (row) => {
    const params = binParams(row);
    const volume = await expectSoundExport(params, row.name);
    const solid = getLastSolid();
    if (!solid) throw new Error('no exported solid');
    const exact = unwrap(measureVolume(solid));
    expect(Math.abs(volume - exact) / exact).toBeLessThan(0.01);

    const mesh = generateBin(params, undefined, true);
    const radius = params.wallThickness === 1.2 ? 0.59 : 1;
    const top = params.height * 7;
    const drop = radius - Math.sqrt(radius ** 2 - (0.75 * radius) ** 2);
    const outer = params.width * 21 - 0.25;
    const insets = [0.25 * radius, params.wallThickness - 0.25 * radius];
    for (const inset of insets) {
      for (const along of [-0.98, -0.4, 0.13, 0.55, 0.98].map((f) => f * (outer - 3.75))) {
        const at = outer - inset;
        for (const [x, y] of [
          [along, -at],
          [along, at],
          [-at, along],
          [at, along],
        ]) {
          expect(columnCrossings(mesh, x, y).at(-1), `${x}, ${y}`).toBeCloseTo(top - drop, 1);
        }
      }
    }
  });

  it('leaves a loop the kernel refuses square and rounds the others', async () => {
    const grid = [2, 2, [0, 1, 2, 3]] as const;
    const base = binParams({
      name: 'shallow',
      size: [3, 1, 2],
      grid: [grid[0], grid[1], [...grid[2]]],
      side: 'front',
      wall: 3,
    });
    const params: BinParams = {
      ...base,
      compartments: { ...base.compartments, thickness: 2.4 },
      scoop: { ...base.scoop, style: 'straight', sides: ['front', 'back'], radius: 14, run: 15 },
    };
    await expectSoundExport(params, 'shallow straight ramps');

    const mesh = generateBin(params, undefined, true);
    const topAt = (y: number): number | undefined => columnCrossings(mesh, 30, y).at(-1);
    expect(topAt(-20.7)).toBeLessThan(13.5);
    expect(topAt(20.7)).toBeLessThan(13.5);
    expect(topAt(-17.8)).toBeCloseTo(14, 2);
  });

  it.each(ACCEPTED)('leaves $name as it was', async (row) => {
    expect(await expectSoundExport(binParams(row), row.name)).toBeCloseTo(row.volume ?? 0, 0);
  });
});
