// @vitest-environment node
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { fillet, getBounds, getFaces, isValid, measureArea, measureVolume, unwrap } from 'brepjs';
import type * as Brepjs from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { MeshData } from '@/features/generation/bridge/types';
import type { Cutout, CutoutScoopEdges } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { initTestKernel } from '@/test/initTestKernel';
import {
  assertWatertight,
  meshVolume,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import {
  buildParams,
  makeCutout,
} from '@/features/generation/worker/generators/__kernel-tests__/scenarioTypes';
import { generateBin } from '@/features/generation/worker/generators/binGenerator';
import { buildUngroupedCutout } from '@/features/generation/worker/generators/cutoutBuilder';

vi.mock('brepjs', async (importOriginal) => {
  const actual = await importOriginal<typeof Brepjs>();
  return { ...actual, fillet: vi.fn(actual.fillet) };
});

beforeAll(async () => {
  await initTestKernel();
}, 60_000);

const WIDTH = 20;
const LENGTH = 30;
const DEPTH = 12;

const ALL_ON: CutoutScoopEdges = { left: true, right: true, front: true, back: true };
const FRONT_OFF: CutoutScoopEdges = { ...ALL_ON, front: false };
const FRONT_ONLY: CutoutScoopEdges = { left: false, right: false, front: true, back: false };

function withPocket<T>(overrides: Partial<Cutout>, read: (tool: Shape3D) => T): T {
  const cutout = makeCutout({
    x: -WIDTH / 2,
    y: -LENGTH / 2,
    width: WIDTH,
    depth: LENGTH,
    cutDepth: DEPTH,
    ...overrides,
  });
  const tool = buildUngroupedCutout(cutout, DEPTH, 0, 0);
  if (!tool) throw new Error('the pocket was not built');
  try {
    expect(isValid(tool)).toBe(true);
    return read(tool);
  } finally {
    tool.delete();
  }
}

function flatWallStarts(tool: Shape3D) {
  const faces = getFaces(tool).map((face) => getBounds(face));
  const start = (axis: 'x' | 'y', at: number): number =>
    Math.min(
      ...faces
        .filter(
          (b) => Math.abs(b[`${axis}Min`] - at) < 0.01 && Math.abs(b[`${axis}Max`] - at) < 0.01
        )
        .map((b) => b.zMin)
    );
  return {
    left: start('x', -WIDTH / 2),
    right: start('x', WIDTH / 2),
    front: start('y', -LENGTH / 2),
    back: start('y', LENGTH / 2),
  };
}

const volumeOf = (tool: Shape3D): number => unwrap(measureVolume(tool));

function cornerAreas(tool: Shape3D): number[] {
  const faces = getFaces(tool).map((face) => ({
    bounds: getBounds(face),
    area: unwrap(measureArea(face)),
  }));
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]) =>
    faces
      .filter(
        ({ bounds: b }) =>
          Math.min(sx * b.xMin, sx * b.xMax) > 0 && Math.min(sy * b.yMin, sy * b.yMax) > 0
      )
      .reduce((sum, { area }) => sum + area, 0)
  );
}

describe.each([0, 1, 4])('the scoop of each wall, corner radius %s mm', (cornerRadius) => {
  it.each([
    { w: 3, d: 0, edges: ALL_ON, left: 3, right: 3, front: 0, back: 0 },
    { w: 0, d: 3, edges: ALL_ON, left: 0, right: 0, front: 3, back: 3 },
    { w: 3, d: 1.5, edges: ALL_ON, left: 3, right: 3, front: 1.5, back: 1.5 },
    { w: 3, d: 3, edges: FRONT_OFF, left: 3, right: 3, front: 0, back: 3 },
    { w: 3, d: 3, edges: FRONT_ONLY, left: 0, right: 0, front: 3, back: 0 },
  ])(
    'W $w, D $d: left $left, right $right, front $front, back $back',
    ({ w, d, edges, ...walls }) => {
      const scoop = { cornerRadius, scoopRadiusW: w, scoopRadiusD: d, scoopEdges: edges };
      const starts = withPocket(scoop, flatWallStarts);
      for (const wall of ['left', 'right', 'front', 'back'] as const) {
        expect(starts[wall], wall).toBeCloseTo(walls[wall], 2);
      }
    }
  );
});

describe('the scoop of a rounded pocket', () => {
  it('shrinks on each wall by the same factor when the entry edge leaves no room for it', () => {
    const scoop = { cornerRadius: 2, chamferWidth: 5, scoopRadiusW: 8, scoopRadiusD: 4 };
    const starts = withPocket(scoop, flatWallStarts);
    expect(starts.left).toBeCloseTo(6, 2);
    expect(starts.right).toBeCloseTo(6, 2);
    expect(starts.front).toBeCloseTo(3, 2);
    expect(starts.back).toBeCloseTo(3, 2);
  });

  it('tries the next smaller radius when the kernel refuses the full one', () => {
    vi.mocked(fillet).mockImplementationOnce(() => {
      throw new Error('the kernel refused the radius');
    });
    const scoop = { cornerRadius: 2, scoopRadiusW: 4, scoopRadiusD: 2 };
    const starts = withPocket(scoop, flatWallStarts);
    expect(starts.left).toBeCloseTo(3, 2);
    expect(starts.right).toBeCloseTo(3, 2);
    expect(starts.front).toBeCloseTo(1.5, 2);
    expect(starts.back).toBeCloseTo(1.5, 2);
  });

  it.each([
    { cornerRadius: 2, scoop: 5, width: 40, depth: 50 },
    { cornerRadius: 2.8, scoop: 4, width: 30, depth: 40 },
    { cornerRadius: 3.8, scoop: 4, width: 30, depth: 40 },
  ])(
    'gives each corner the same shape, corner radius $cornerRadius mm and scoop $scoop mm',
    ({ cornerRadius, scoop, width, depth }) => {
      const pocket = { x: -width / 2, y: -depth / 2, width, depth, cornerRadius };
      const { areas, volume } = withPocket(
        { ...pocket, scoopRadiusW: scoop, scoopRadiusD: scoop },
        (tool) => ({ areas: cornerAreas(tool), volume: volumeOf(tool) })
      );
      expect(volume).toBeLessThan(withPocket(pocket, volumeOf) - 100);
      expect(Math.min(...areas)).toBeGreaterThan(0);
      expect(Math.max(...areas) - Math.min(...areas)).toBeLessThan(0.001);
    }
  );

  it.each([
    { cornerRadius: 0, volume: 7017.21 },
    { cornerRadius: 1, volume: 7007.09 },
    { cornerRadius: 4, volume: 6863.44 },
  ])(
    'keeps its volume when each wall has the same one, corner radius $cornerRadius mm',
    ({ cornerRadius, volume }) => {
      const scoop = { cornerRadius, scoopRadiusW: 3, scoopRadiusD: 3 };
      expect(withPocket(scoop, volumeOf)).toBeCloseTo(volume, 1);
    }
  );
});

describe('a solid bin with a rounded pocket', () => {
  const exportPocket = (scoop: Partial<Cutout>): MeshData =>
    generateBin(
      buildParams({
        width: 2,
        depth: 2,
        height: 3,
        style: 'solid',
        base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
        cutouts: [
          makeCutout({
            x: 20,
            y: 15,
            width: 40,
            depth: 50,
            cutDepth: 10,
            cornerRadius: 2,
            ...scoop,
          }),
        ],
      }),
      undefined,
      true
    );

  it.each([
    { name: 'only the front wall', w: 5, d: 5, edges: FRONT_ONLY, from: 190, to: 215.6 },
    { name: 'a different radius on each axis', w: 5, d: 3, edges: ALL_ON, from: 620, to: 672.2 },
  ])('exports a closed mesh with a scoop on $name', ({ w, d, edges, from, to }) => {
    const mesh = exportPocket({ scoopRadiusW: w, scoopRadiusD: d, scoopEdges: edges });
    const added = meshVolume(mesh) - meshVolume(exportPocket({}));
    expect(added).toBeGreaterThan(from);
    expect(added).toBeLessThan(to);
    assertWatertight(mesh);
  });
});
