// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS, DISABLED_WALL_CUTOUT, GRIDFINITY } from '@/shared/constants/bin';
import type { BinParams, WallCutout } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import {
  initBrepjs,
  getGenerateBin,
} from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import {
  assertStructurallyValid,
  assertWatertight,
  boundingBox,
  columnCrossings,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { deriveDimensions } from '@/features/generation/worker/generators/pipeline/context';
import { wallCutoutReaches } from '@/features/generation/worker/generators/wallCutoutBuilder';

const WALL = 1.2;
const HALF = (3 * GRIDFINITY.GRID_SIZE - GRIDFINITY.TOLERANCE) / 2;
const OPEN: WallCutout = { ...DISABLED_WALL_CUTOUT, enabled: true, width: 100, depth: 100 };
const PUSHED: WallCutout = { ...OPEN, width: 95, offset: -50 };

function bin(front: WallCutout, left: WallCutout, over: Partial<BinParams> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 3,
    depth: 3,
    height: 9,
    wallThickness: WALL,
    walls: {
      ...DEFAULT_BIN_PARAMS.walls,
      enabled: true,
      shape: 'u-shape',
      front,
      back: DISABLED_WALL_CUTOUT,
      left,
      right: DISABLED_WALL_CUTOUT,
      interior: DISABLED_WALL_CUTOUT,
    },
    ...over,
  };
}

const build = (params: BinParams, forExport = true): MeshData =>
  getGenerateBin()(params, undefined, forExport);

const topAt = (mesh: MeshData, x: number, y: number): number =>
  columnCrossings(mesh, x, y).at(-1) ?? -Infinity;

const STEP = 0.04;
const CORNER_SPAN = 2.4;

function cornerAreaAt(mesh: MeshData, z: number): number {
  let hits = 0;
  for (let dx = STEP / 3; dx < CORNER_SPAN; dx += STEP) {
    for (let dy = STEP / 2; dy < CORNER_SPAN; dy += STEP) {
      if (topAt(mesh, -HALF + dx, -HALF + dy) > z) hits++;
    }
  }
  return hits * STEP * STEP;
}

describe('the corner between two open sides', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  it.each([
    ['fully open', OPEN],
    ['95% and pushed against the corner', PUSHED],
  ])(
    'has no material 6 mm under the rim, in the draft and the export: %s',
    (_name, side) => {
      for (const forExport of [true, false]) {
        const mesh = build(bin(side, side), forExport);
        assertStructurallyValid(mesh, 'open corner');
        if (forExport) assertWatertight(mesh, 'open corner');
        const rimZ = boundingBox(mesh.vertices).maxZ;
        expect(cornerAreaAt(mesh, rimZ - 6), `export ${forExport}`).toBe(0);
      }
    },
    180_000
  );

  it('stays open with dividers in the path and an interior fillet', () => {
    const params = bin(PUSHED, PUSHED, {
      interiorFilletMm: 3,
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 2,
        rows: 2,
        cells: [0, 1, 2, 3],
      },
    });
    const mesh = build({ ...params, walls: { ...params.walls, interior: OPEN } });
    assertWatertight(mesh, 'open corner with dividers');
    expect(cornerAreaAt(mesh, boundingBox(mesh.vertices).maxZ - 6)).toBe(0);
  }, 120_000);

  it('keeps the corner when only one side reaches it', () => {
    const mesh = build(bin(PUSHED, DISABLED_WALL_CUTOUT));
    const rimZ = boundingBox(mesh.vertices).maxZ;
    expect(cornerAreaAt(mesh, rimZ - 6)).toBeGreaterThan(1);
  }, 120_000);

  it.each([
    [10, 20],
    [20, 10],
    [10, 10.6],
  ])(
    'ends level on the higher sill with drops of %s and %s mm',
    (frontDrop, leftDrop) => {
      const params = bin({ ...PUSHED, depthMm: frontDrop }, { ...PUSHED, depthMm: leftDrop });
      const mesh = build(params);
      const { wallTopZ } = deriveDimensions(params, true);
      const [front, left] = [wallTopZ - frontDrop, wallTopZ - leftDrop];
      const mid = WALL / 2 + 0.013;

      expect(topAt(mesh, -HALF + 1.57, -HALF + 1.61)).toBeCloseTo(Math.max(front, left), 3);
      const highIsFront = front >= left;
      for (const along of [2.03, 2.21, 2.47, 3.1, 4.3]) {
        const high = highIsFront ? [along, mid] : [mid, along];
        expect(topAt(mesh, -HALF + high[0], -HALF + high[1]), `${along} mm`).toBeCloseTo(
          Math.max(front, left),
          3
        );
        const low = highIsFront ? [mid, along] : [along, mid];
        expect(topAt(mesh, -HALF + low[0], -HALF + low[1]), `${along} mm`).toBeLessThanOrEqual(
          Math.max(front, left) + 1e-3
        );
      }
    },
    120_000
  );

  it('reports the corner cut in the reaches', () => {
    const params = bin(OPEN, OPEN);
    const inner = 2 * (HALF - WALL);
    const reaches = wallCutoutReaches(params, inner, inner, 58, 0, true, 58);
    const holdsCorner = reaches.some((r) => r.xMin <= -HALF && r.yMin <= -HALF);
    expect(holdsCorner).toBe(true);
    expect(reaches).toHaveLength(3);
  });
});
