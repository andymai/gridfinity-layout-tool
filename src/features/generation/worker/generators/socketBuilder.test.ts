// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import type { Shape3D } from 'brepjs';
import type * as SocketBuilder from './socketBuilder';
import { initTestKernel } from '@/test/initTestKernel';

interface CellInfoLike {
  widthUnits: number;
  depthUnits: number;
  centerX: number;
  centerY: number;
}

const GRID_PLAN: SocketBuilder.SocketCellPlan = {
  halfSockets: false,
  latticeX: 'grid',
  latticeY: 'grid',
};
const plan = (
  latticeX: SocketBuilder.FootLattice,
  latticeY: SocketBuilder.FootLattice
): SocketBuilder.SocketCellPlan => ({ halfSockets: false, latticeX, latticeY });
const ALL_PLAN: SocketBuilder.SocketCellPlan = {
  halfSockets: true,
  latticeX: 'grid',
  latticeY: 'grid',
};

type BuildCellSocketFn = (cellW_mm: number, cellD_mm: number) => Shape3D;
type BuildBaseSocketFn = (
  gridW: number,
  gridD: number,
  withMagnet: boolean,
  withScrew: boolean,
  magnetRadius: number,
  magnetDepth: number,
  screwRadius: number,
  forExport?: boolean,
  plan?: SocketBuilder.SocketCellPlan
) => Shape3D;

let buildBaseSocket: BuildBaseSocketFn;
let buildSingleCellSocket: BuildCellSocketFn;
let buildSimplifiedCellSocket: BuildCellSocketFn;

let meshShape: (shape: unknown) => { vertices: ArrayLike<number>; triangles: ArrayLike<number> };

beforeAll(async () => {
  const { mesh: meshFn } = await import('brepjs');
  await initTestKernel();

  const mod = await import('./socketBuilder');
  buildBaseSocket = mod.buildBaseSocket;
  buildSingleCellSocket = mod.buildSingleCellSocket;
  buildSimplifiedCellSocket = mod.buildSimplifiedCellSocket;

  meshShape = (shape) => meshFn(shape as never, { tolerance: 1, angularTolerance: 30 });
}, 30000);

describe('buildSingleCellSocket', () => {
  it('builds a valid solid for a full-size cell', () => {
    const shape = buildSingleCellSocket(41.5, 41.5);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
    expect(result.triangles.length).toBeGreaterThan(0);
  });

  it('builds a valid solid for a half-size cell', () => {
    const shape = buildSingleCellSocket(20.5, 20.5);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
    expect(result.triangles.length).toBeGreaterThan(0);
  });
});

describe('buildSimplifiedCellSocket', () => {
  it('builds a valid solid for a full-size cell', () => {
    const shape = buildSimplifiedCellSocket(41.5, 41.5);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
  });

  it('produces fewer triangles than full socket', () => {
    const full = meshShape(buildSingleCellSocket(41.5, 41.5));
    const simplified = meshShape(buildSimplifiedCellSocket(41.5, 41.5));
    expect(simplified.triangles.length).toBeLessThanOrEqual(full.triangles.length);
  });
});

describe('buildBaseSocket', () => {
  it('builds a 1x1 socket grid', () => {
    const shape = buildBaseSocket(1, 1, false, false, 3.1, 2, 1.25, false, GRID_PLAN);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
    expect(result.triangles.length).toBeGreaterThan(0);
  });

  it('builds a 2x2 socket grid with magnets', () => {
    const shape = buildBaseSocket(2, 2, true, false, 3.1, 2, 1.25, false, GRID_PLAN);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
  }, 60000);

  it('builds a 1.5x1 socket grid with mixed cell sizes', () => {
    const shape = buildBaseSocket(1.5, 1, false, false, 3.1, 2, 1.25, false, GRID_PLAN);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
  });

  it('builds a 2x2 socket grid in half-sockets mode', () => {
    const shape = buildBaseSocket(2, 2, false, false, 3.1, 2, 1.25, false, ALL_PLAN);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
  }, 60000);

  it('throws on zero-dimension grid', () => {
    expect(() => buildBaseSocket(0, 0, false, false, 3.1, 2, 1.25, false, GRID_PLAN)).toThrow(
      'at least one cell required'
    );
  });

  // A uniform grid is one repeated cell loft. The template cache should
  // loft it once and clone the rest, rather than re-lofting every cell.
  it('lofts one cell-socket template and clones the rest for a uniform grid', async () => {
    const { clearAllCaches, resetAllShapeCacheStats, getAllShapeCacheStats } =
      await import('./shapeCache');
    clearAllCaches(); // cold socketCache so the cell loop actually runs
    resetAllShapeCacheStats();

    // 3×3 uniform export grid → 9 identical full-size cells.
    buildBaseSocket(3, 3, false, false, 3.1, 2, 1.25, true, GRID_PLAN);

    const stats = getAllShapeCacheStats().find((s) => s.name === 'cell-socket-template');
    expect(stats?.misses).toBe(1); // one loft built
    expect(stats?.hits).toBe(8); // remaining 8 cells cloned from it
  }, 60000);
});
