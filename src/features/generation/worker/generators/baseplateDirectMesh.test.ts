// @vitest-environment node
import { resolveCornerRadii } from './generatorConstants';
import { describe, it, expect, beforeAll } from 'vitest';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { ScrewHoleParams } from '@/core/types/baseplate';
import { mm } from '@/core/types';
import { pocketCornerRadius, MAGNET_FLOOR } from './generatorConstants';
import { PLATE_PROFILE_HEIGHT } from './generatorTypes';
import { CIRCLE_SEGMENTS } from './directMeshBuilder';
import { junctionBoreRadius } from './directMeshScrews';
import {
  effectiveMarginBands,
  planPieceScrews,
  resolveScrewHeadDiameter,
  screwPadThicknessMm,
} from '@/shared/generation/screwHolePlan';
import { resolveScrewHoles, screwFloorCandidates } from '@/shared/generation/screwHolePlacement';
import type { ResolvedScrewHole } from '@/shared/generation/screwHolePlacement';
import { directMeshWeighsRight } from '@/features/baseplate/utils/previewComplexity';
import { measureMesh } from '@/shared/printSettings/meshPrintVolume';
import { initTestKernel } from '@/test/initTestKernel';
import { columnCrossings } from './__kernel-tests__/meshAssertions';
import { forEachCell } from '@/shared/generation/cellDecomposition';
import {
  cellHostsAttachmentHoles,
  magnetPositionsForCell,
} from '@/shared/generation/magnetPositions';
import {
  expectChamferedSection,
  expectRibbedSection,
  sliceAround,
} from './__kernel-tests__/boreSection';
import type { MeshData } from '../../bridge/types';

// BREP generator requires OpenCascade WASM init
type BrepGenerateFn = (
  params: ResolvedBaseplateParams,
  onProgress: (stage: string, progress: number) => void,
  forExport: boolean,
  signal?: AbortSignal
) => {
  vertices: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  triangleCount: number;
  edgeVertices: Float32Array;
};

// Direct mesh generator — pure TypeScript, no WASM
type DirectGenerateFn = (
  params: ResolvedBaseplateParams,
  onProgress: (stage: string, progress: number) => void,
  signal?: AbortSignal
) => {
  vertices: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  triangleCount: number;
};

let generateBrep: BrepGenerateFn;
let generateDirect: DirectGenerateFn;

beforeAll(async () => {
  await initTestKernel();

  const brep = await import('./baseplateGenerator');
  generateBrep = brep.generateBaseplate;

  const direct = await import('./baseplateDirectMesh');
  generateDirect = direct.generateBaseplateDirect;
}, 30000);

const defaults = (overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams => ({
  width: 2,
  depth: 2,
  gridUnitMm: 42,
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2.4,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'end',
  fractionalEdgeY: 'end',
  ...overrides,
});

const noop = (): void => {};

describe('magnet pop-out holes', () => {
  it.each([1, 1.5])('opens the retaining floor in exported geometry at %s units', (width) => {
    const closed = defaults({ width, depth: 1, magnetHoles: true });
    const open = { ...closed, magnetPopOutHoles: true };
    const plain = generateBrep(closed, noop, true);
    const popped = generateBrep(open, noop, true);
    expect(horizontalFaceArea(popped, 1, MAGNET_FLOOR)).toBeLessThan(
      horizontalFaceArea(plain, 1, MAGNET_FLOOR)
    );
    expect(popped.triangleCount).toBeGreaterThan(0);
    expect(() => generateDirect(open, noop)).toThrow(/require the exact baseplate generator/);

    const positions: Array<readonly [number, number]> = [];
    forEachCell(
      width,
      1,
      (cell) => {
        if (!cellHostsAttachmentHoles(cell, closed.magnetDiameter / 2, 42, 42)) return;
        positions.push(...magnetPositionsForCell(cell, closed.magnetDiameter / 2, 42, 42));
      },
      { fractionalEdgeX: 'end', fractionalEdgeY: 'end', gridUnitMm: 42 }
    );
    expect(positions.length).toBeGreaterThan(0);
    if (width === 1.5) expect(positions.length).toBeGreaterThan(4);
    for (const [x, y] of positions) {
      const through = columnCrossings(popped, x + 0.17, y + 0.23);
      expect(through, `underside access at (${x}, ${y})`).toEqual([]);

      // The opening radius is capped at 1 mm; outside it, the retaining floor
      // still spans from the underside to the bottom of the magnet pocket.
      const retained = columnCrossings(popped, x + 1.05, y + 0.11);
      expect(retained[0], `floor underside at (${x}, ${y})`).toBeCloseTo(0, 2);
      expect(retained.at(-1), `floor top at (${x}, ${y})`).toBeCloseTo(MAGNET_FLOOR, 2);
    }
  });
});

// ─── Mesh Analysis Utilities ────────────────────────────────────────────────

interface BoundingBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function computeBounds(vertices: Float32Array): BoundingBox {
  const bb: BoundingBox = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
  };
  for (let i = 0; i < vertices.length; i += 3) {
    const x = vertices[i],
      y = vertices[i + 1],
      z = vertices[i + 2];
    if (x < bb.minX) bb.minX = x;
    if (x > bb.maxX) bb.maxX = x;
    if (y < bb.minY) bb.minY = y;
    if (y > bb.maxY) bb.maxY = y;
    if (z < bb.minZ) bb.minZ = z;
    if (z > bb.maxZ) bb.maxZ = z;
  }
  return bb;
}

interface IndexedMesh {
  vertices: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

/**
 * Sum the projected XY area of triangles whose face normal points roughly along
 * the desired Z direction (`+1` for top, `-1` for bottom). The signed-area
 * formula naturally returns positive values for triangles wound CCW from the
 * normal direction, so we take the absolute value to be agnostic to winding
 * (the lattice gussets and the padding ring use opposite winding conventions).
 *
 * `expectedZ` filters to triangles lying at a specific slab-face Z plane so
 * the magnet variant's cancel-face discs (which also face -Z but sit at a
 * different height) are excluded.
 */
function horizontalFaceArea(mesh: IndexedMesh, sign: 1 | -1, expectedZ?: number): number {
  const { vertices, normals, indices } = mesh;
  let total = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const nzA = normals[a + 2];
    const nzB = normals[b + 2];
    const nzC = normals[c + 2];
    const allMatch =
      sign > 0 ? nzA > 0.9 && nzB > 0.9 && nzC > 0.9 : nzA < -0.9 && nzB < -0.9 && nzC < -0.9;
    if (!allMatch) continue;
    if (expectedZ !== undefined) {
      const zA = vertices[a + 2];
      const zB = vertices[b + 2];
      const zC = vertices[c + 2];
      if (
        Math.abs(zA - expectedZ) > 0.1 ||
        Math.abs(zB - expectedZ) > 0.1 ||
        Math.abs(zC - expectedZ) > 0.1
      ) {
        continue;
      }
    }
    const ax = vertices[a],
      ay = vertices[a + 1];
    const bx = vertices[b],
      by = vertices[b + 1];
    const cx = vertices[c],
      cy = vertices[c + 1];
    total += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
  }
  return total;
}

/**
 * Closed-form area of a Gridfinity-style rounded rectangle (corners with
 * radius `r` clipped from a `w × d` rectangle). Used to predict the area
 * removed by each pocket opening.
 */
function roundedRectArea(w: number, d: number, r: number): number {
  if (r <= 0) return w * d;
  const clamped = Math.min(r, w / 2 - 0.01, d / 2 - 0.01);
  const effectiveR = Math.max(clamped, 0);
  // Rect minus 4 corner squares plus 4 quarter-circle arcs = w*d - 4r² + π·r².
  return w * d - 4 * effectiveR * effectiveR + Math.PI * effectiveR * effectiveR;
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('baseplateDirectMesh', () => {
  // ─── Basic mesh validity ────────────────────────────────────────────────
  it('generates non-empty mesh for 2×2 without magnets', () => {
    const mesh = generateDirect(defaults(), noop);
    expect(mesh.vertices.length).toBeGreaterThan(0);
    expect(mesh.indices.length).toBeGreaterThan(0);
    expect(mesh.triangleCount).toBeGreaterThan(0);
  });

  it('generates non-empty mesh for 2×2 with magnets', () => {
    const mesh = generateDirect(defaults({ magnetHoles: true }), noop);
    expect(mesh.vertices.length).toBeGreaterThan(0);
    expect(mesh.triangleCount).toBeGreaterThan(0);
  });

  // ─── Performance ────────────────────────────────────────────────────────
  // Absolute wall-clock timing is asserted by the load-independent
  // "direct is at least 10x faster than BREP" ratio test below; an absolute
  // threshold here only flaked on main's coverage-instrumented full run.
  it('generates a non-empty 8×8 mesh', () => {
    const mesh = generateDirect(defaults({ width: 8, depth: 8, magnetHoles: true }), noop);
    expect(mesh.vertices.length).toBeGreaterThan(0);
  });

  // ─── Comparison: bounding boxes ─────────────────────────────────────────
  it('2×2 no magnets: bounding box matches BREP', () => {
    const params = defaults();
    const brep = generateBrep(params, noop, false);
    const direct = generateDirect(params, noop);

    const brepBB = computeBounds(brep.vertices);
    const directBB = computeBounds(direct.vertices);

    // X/Y extents should match within 1mm (corner arc approximation)
    expect(directBB.minX).toBeCloseTo(brepBB.minX, 0);
    expect(directBB.maxX).toBeCloseTo(brepBB.maxX, 0);
    expect(directBB.minY).toBeCloseTo(brepBB.minY, 0);
    expect(directBB.maxY).toBeCloseTo(brepBB.maxY, 0);
    // Z extents should match closely
    expect(directBB.minZ).toBeCloseTo(brepBB.minZ, 1);
    expect(directBB.maxZ).toBeCloseTo(brepBB.maxZ, 1);
  });

  it('2×2 with magnets: bounding box matches BREP', () => {
    const params = defaults({ magnetHoles: true });
    const brep = generateBrep(params, noop, false);
    const direct = generateDirect(params, noop);

    const brepBB = computeBounds(brep.vertices);
    const directBB = computeBounds(direct.vertices);

    expect(directBB.minX).toBeCloseTo(brepBB.minX, 0);
    expect(directBB.maxX).toBeCloseTo(brepBB.maxX, 0);
    expect(directBB.minY).toBeCloseTo(brepBB.minY, 0);
    expect(directBB.maxY).toBeCloseTo(brepBB.maxY, 0);
    expect(directBB.minZ).toBeCloseTo(brepBB.minZ, 0);
    expect(directBB.maxZ).toBeCloseTo(brepBB.maxZ, 0);
  });

  it('2×2 with solid floor (no magnets): draft height matches BREP', () => {
    const params = defaults({ solidFloor: true, solidFloorThickness: 0.8 });
    const brep = generateBrep(params, noop, false);
    const direct = generateDirect(params, noop);

    const brepBB = computeBounds(brep.vertices);
    const directBB = computeBounds(direct.vertices);

    // Draft and export must agree on the taller, floored slab.
    expect(directBB.minZ).toBeCloseTo(brepBB.minZ, 1);
    expect(directBB.maxZ).toBeCloseTo(brepBB.maxZ, 1);
    expect(directBB.maxZ).toBeCloseTo(PLATE_PROFILE_HEIGHT + 0.8, 1);
  });

  const SCREWS: ScrewHoleParams = { enabled: true, diameter: mm(3.4), headStyle: 'countersink' };
  const JOINED = {
    connectorNubs: true,
    edges: { left: 'exterior', right: 'join', front: 'exterior', back: 'join' },
  } as const;

  // ─── Comparison: volume and surface ──────────────────────────────────────
  // The print estimate measures this mesh until the exact one is there.
  it.each([
    ['plain', {}],
    ['with padding', { paddingLeft: mm(12), paddingBack: mm(7) }],
    ['with a solid floor', { solidFloor: true }],
    ['with magnets in a full floor', { magnetHoles: true, lightweight: false }],
    ['with a floor and screws', { solidFloor: true, screwHoles: SCREWS, screwPadThicknessMm: 3 }],
    ['trimmed for a stack', { stackSeamTrimMm: 0.4 }],
    ['with grooves for keys', { ...JOINED, connectorStyle: 'dovetailKey' }],
    ['with pockets for clips', { ...JOINED, connectorStyle: 'snapClip' }],
  ] as const)('2×2 %s: has the volume of the exact plate', (_, rest) => {
    const params = defaults(rest);
    expect(directMeshWeighsRight(params)).toBe(true);
    const exact = measureMesh(generateBrep(params, noop, true));
    const direct = measureMesh(generateDirect(params, noop));
    expect(Math.abs(direct.volumeMm3 / exact.volumeMm3 - 1)).toBeLessThan(0.03);
    expect(Math.abs(direct.areaMm2 / exact.areaMm2 - 1)).toBeLessThan(0.1);
  });

  it('has far more material than a plate with a floor for its screws only', () => {
    const params = defaults({ width: 3, depth: 3, screwHoles: SCREWS, screwPadThicknessMm: 3 });
    expect(directMeshWeighsRight(params)).toBe(false);
    const exact = measureMesh(generateBrep(params, noop, true));
    const direct = measureMesh(generateDirect(params, noop));
    expect(direct.volumeMm3).toBeGreaterThan(1.5 * exact.volumeMm3);
  });

  // ─── Comparison: triangle counts ─────────────────────────────────────────
  it('2×2 no magnets: triangle count in same order of magnitude as BREP', () => {
    const params = defaults();
    const brep = generateBrep(params, noop, false);
    const direct = generateDirect(params, noop);

    // Direct mesh should have similar order of magnitude triangles
    // BREP preview uses very coarse tessellation (tolerance=0.5, angular=45°)
    // so the direct mesh may have more or fewer triangles
    expect(direct.triangleCount).toBeGreaterThan(brep.triangleCount * 0.1);
    expect(direct.triangleCount).toBeLessThan(brep.triangleCount * 10);
  });

  it('2×2 with magnets: triangle count in same order of magnitude as BREP', () => {
    const params = defaults({ magnetHoles: true });
    const brep = generateBrep(params, noop, false);
    const direct = generateDirect(params, noop);

    expect(direct.triangleCount).toBeGreaterThan(brep.triangleCount * 0.1);
    expect(direct.triangleCount).toBeLessThan(brep.triangleCount * 10);
  });

  // ─── Comparison: with padding ───────────────────────────────────────────
  it('2×2 with padding: bounding box matches BREP', () => {
    const params = defaults({
      paddingLeft: 5,
      paddingRight: 3,
      paddingFront: 2,
      paddingBack: 4,
    });
    const brep = generateBrep(params, noop, false);
    const direct = generateDirect(params, noop);

    const brepBB = computeBounds(brep.vertices);
    const directBB = computeBounds(direct.vertices);

    expect(directBB.minX).toBeCloseTo(brepBB.minX, 0);
    expect(directBB.maxX).toBeCloseTo(brepBB.maxX, 0);
    expect(directBB.minY).toBeCloseTo(brepBB.minY, 0);
    expect(directBB.maxY).toBeCloseTo(brepBB.maxY, 0);
  });

  // ─── Comparison: fractional edges ───────────────────────────────────────
  it('2.5×2.5 with magnets: bounding box matches BREP', () => {
    const params = defaults({ width: 2.5, depth: 2.5, magnetHoles: true });
    const brep = generateBrep(params, noop, false);
    const direct = generateDirect(params, noop);

    const brepBB = computeBounds(brep.vertices);
    const directBB = computeBounds(direct.vertices);

    expect(directBB.minX).toBeCloseTo(brepBB.minX, 0);
    expect(directBB.maxX).toBeCloseTo(brepBB.maxX, 0);
    expect(directBB.minY).toBeCloseTo(brepBB.minY, 0);
    expect(directBB.maxY).toBeCloseTo(brepBB.maxY, 0);
    expect(directBB.minZ).toBeCloseTo(brepBB.minZ, 0);
    expect(directBB.maxZ).toBeCloseTo(brepBB.maxZ, 0);
  });

  // ─── Connector nubs ────────────────────────────────────────────────────

  it('connector nubs increase triangle count on split piece', () => {
    const base = defaults({
      width: 3,
      depth: 2,
      edges: { left: 'join', right: 'exterior', front: 'join', back: 'exterior' },
    });
    const withNubs = { ...base, connectorNubs: true };
    const withoutNubs = { ...base, connectorNubs: false };

    const meshWith = generateDirect(withNubs, noop);
    const meshWithout = generateDirect(withoutNubs, noop);

    expect(meshWith.triangleCount).toBeGreaterThan(meshWithout.triangleCount);
  });

  it('nubs expand bounding box on left join edge', () => {
    const base = defaults({
      width: 3,
      depth: 2,
      edges: { left: 'join', right: 'exterior', front: 'exterior', back: 'exterior' },
      connectorNubs: true,
    });
    const noNubs = { ...base, connectorNubs: false };

    const bbWith = computeBounds(generateDirect(base, noop).vertices);
    const bbWithout = computeBounds(generateDirect(noNubs, noop).vertices);

    // Left-edge nubs protrude in -X direction, so minX should decrease
    expect(bbWith.minX).toBeLessThan(bbWithout.minX);
  });

  it('no connectors on unsplit baseplate (no edges)', () => {
    const withNubs = defaults({ connectorNubs: true });
    const withoutNubs = defaults({ connectorNubs: false });

    const meshWith = generateDirect(withNubs, noop);
    const meshWithout = generateDirect(withoutNubs, noop);

    expect(meshWith.triangleCount).toBe(meshWithout.triangleCount);
  });

  it('marks the outer edges of a plate in one piece as those of a fully outer piece', () => {
    const slotted = defaults({
      width: 5,
      depth: 4,
      paddingLeft: 5,
      connectorNubs: true,
      connectorStyle: 'snapClip',
      connectorSlotsAllEdges: true,
    });
    const bare = generateDirect({ ...slotted, connectorSlotsAllEdges: undefined }, noop);
    const whole = generateDirect(slotted, noop);
    const outerPiece = generateDirect(
      {
        ...slotted,
        edges: { left: 'exterior', right: 'exterior', front: 'exterior', back: 'exterior' },
      },
      noop
    );

    expect(whole.triangleCount).toBeGreaterThan(bare.triangleCount);
    expect(whole.vertices).toEqual(outerPiece.vertices);
  });

  it('marks the middle of a 1-unit seam for the integral styles only', () => {
    const base = defaults({
      width: 1,
      depth: 1,
      edges: { left: 'join', right: 'join', front: 'join', back: 'join' },
      connectorNubs: true,
    });
    const plain = generateDirect({ ...base, connectorNubs: false }, noop);
    const integral = generateDirect(base, noop);
    const keyed = generateDirect({ ...base, connectorStyle: 'dovetailKey' }, noop);

    // No interior cell boundary on any edge: a seated key has no site at all.
    expect(integral.triangleCount).toBeGreaterThan(plain.triangleCount);
    expect(keyed.triangleCount).toBe(plain.triangleCount);
  });

  it('connectors work alongside magnet holes', () => {
    const params = defaults({
      width: 3,
      depth: 3,
      magnetHoles: true,
      edges: { left: 'join', right: 'join', front: 'join', back: 'join' },
      connectorNubs: true,
    });

    const mesh = generateDirect(params, noop);
    expect(mesh.vertices.length).toBeGreaterThan(0);
    expect(mesh.triangleCount).toBeGreaterThan(0);
  });

  it('2.5-unit dimension gets 2 connectors (full + fractional boundary)', () => {
    // 2.5 units → ceil(2.5)-1 = 2 interior boundaries per join edge
    const withNubs = defaults({
      width: 2.5,
      depth: 1,
      edges: { left: 'exterior', right: 'exterior', front: 'join', back: 'join' },
      connectorNubs: true,
    });
    const noNubs = { ...withNubs, connectorNubs: false };

    const countWith = generateDirect(withNubs, noop).triangleCount;
    const countWithout = generateDirect(noNubs, noop).triangleCount;
    const diff = countWith - countWithout;

    // 2 edges (front+back) × 2 boundaries each = 4 connectors total
    // Each connector adds a fixed number of triangles (cylinder + caps)
    // Nub: NUB_CIRCLE_SEGMENTS * 2 (wall) + NUB_CIRCLE_SEGMENTS * 2 (both caps) = 48
    // Hole: NUB_CIRCLE_SEGMENTS (cancel) + NUB_CIRCLE_SEGMENTS * 2 (wall) + NUB_CIRCLE_SEGMENTS (floor) = 48
    // Front = male (48 each × 2 = 96), Back = female (48 each × 2 = 96) → total 192
    expect(diff).toBe(192);
  });

  it('nubs expand bounding box on front join edge (-Y)', () => {
    const base = defaults({
      width: 2,
      depth: 3,
      edges: { left: 'exterior', right: 'exterior', front: 'join', back: 'exterior' },
      connectorNubs: true,
    });
    const noNubs = { ...base, connectorNubs: false };

    const bbWith = computeBounds(generateDirect(base, noop).vertices);
    const bbWithout = computeBounds(generateDirect(noNubs, noop).vertices);

    // Front-edge nubs protrude in -Y direction, so minY should decrease
    expect(bbWith.minY).toBeLessThan(bbWithout.minY);
  });

  it('holes expand bounding box on back join edge (+Y)', () => {
    // Back edge = female (hole), but the cancel face is flush with the wall.
    // The hole goes inward, so the bounding box should NOT expand in +Y.
    // This verifies the hole geometry is inward, not outward.
    const base = defaults({
      width: 2,
      depth: 3,
      edges: { left: 'exterior', right: 'exterior', front: 'exterior', back: 'join' },
      connectorNubs: true,
    });
    const noNubs = { ...base, connectorNubs: false };

    const bbWith = computeBounds(generateDirect(base, noop).vertices);
    const bbWithout = computeBounds(generateDirect(noNubs, noop).vertices);

    // Hole is inward — maxY should remain the same (within tolerance)
    expect(bbWith.maxY).toBeCloseTo(bbWithout.maxY, 1);
  });

  it('nubs expand bounding box on right join edge (+X) — female hole does not', () => {
    // Right edge = female (hole). Holes go inward, so maxX should not increase.
    const base = defaults({
      width: 3,
      depth: 2,
      edges: { left: 'exterior', right: 'join', front: 'exterior', back: 'exterior' },
      connectorNubs: true,
    });
    const noNubs = { ...base, connectorNubs: false };

    const bbWith = computeBounds(generateDirect(base, noop).vertices);
    const bbWithout = computeBounds(generateDirect(noNubs, noop).vertices);

    // Right edge has holes (female) which go inward — maxX should not expand
    expect(bbWith.maxX).toBeCloseTo(bbWithout.maxX, 1);
  });

  // ─── Validation ────────────────────────────────────────────────────────
  it('throws for zero or negative dimensions', () => {
    expect(() => generateDirect(defaults({ width: 0 }), noop)).toThrow(
      /Invalid baseplate dimensions/
    );
    expect(() => generateDirect(defaults({ depth: -1 }), noop)).toThrow(
      /Invalid baseplate dimensions/
    );
  });

  it('throws when dimensions exceed MAX_BASEPLATE_GRID', () => {
    expect(() => generateDirect(defaults({ width: 51 }), noop)).toThrow(/exceed maximum/);
    expect(() => generateDirect(defaults({ depth: 999 }), noop)).toThrow(/exceed maximum/);
  });

  // ─── Speed comparison ──────────────────────────────────────────────────
  it('4×4 with magnets: direct is at least 10x faster than BREP', () => {
    const params = defaults({ width: 4, depth: 4, magnetHoles: true });

    const brepStart = performance.now();
    generateBrep(params, noop, false);
    const brepTime = performance.now() - brepStart;

    const directStart = performance.now();
    generateDirect(params, noop);
    const directTime = performance.now() - directStart;

    const speedup = brepTime / directTime;
    expect(speedup).toBeGreaterThan(10);
  });

  // ─── Top/bottom face lattice ────────────────────────────────────────────
  // The top face (and the bottom face on through-cut variants) must equal
  // the slab outline minus the union of pocket openings. Earlier versions of
  // the direct generator only emitted a padding ring at the top, leaving
  // visible holes wherever rounded pocket corners met the cell rectangles
  // (especially at 4-way cell intersections).

  // Polygon-approximation residual: 8-segment arcs slightly under-approximate
  // each quarter-circle (~0.08 mm² per quarter at R=4mm), so accumulated error
  // across all the rounded corners + gussets in a small grid is a few mm². The
  // tolerance is large enough to swallow that residual but tight enough to
  // catch a single missing grid-corner gusset (~3.43 mm²) or a duplicated face
  // (much larger).
  const AREA_TOL_MM2 = 5;

  it('through-cut 3×3: top face area equals outer area minus pocket area', () => {
    const grid = 3;
    const cell = 42;
    const params = defaults({ width: grid, depth: grid, gridUnitMm: cell });
    const mesh = generateDirect(params, noop);

    const outerArea = roundedRectArea(grid * cell, grid * cell, 4); // PLATE_CORNER_RADIUS
    const pocketArea = roundedRectArea(cell, cell, pocketCornerRadius(cell, cell));
    const expected = outerArea - grid * grid * pocketArea;

    const actual = horizontalFaceArea(mesh, 1, PLATE_PROFILE_HEIGHT);
    expect(actual).toBeGreaterThan(0);
    expect(Math.abs(actual - expected)).toBeLessThan(AREA_TOL_MM2);
  });

  it('through-cut 2×2: the underside reaches in to the narrow end of each pocket', () => {
    const params = defaults({ width: 2, depth: 2, magnetHoles: false });
    const draft = horizontalFaceArea(generateDirect(params, noop), -1, 0);
    const exact = horizontalFaceArea(generateBrep(params, noop, true), -1, 0);

    expect(draft).toBeGreaterThan(1000);
    expect(Math.abs(draft - exact)).toBeLessThan(AREA_TOL_MM2);
  });

  it('magnet 2×2: bottom face is fully closed (slab outline area)', () => {
    const params = defaults({ width: 2, depth: 2, magnetHoles: true });
    const mesh = generateDirect(params, noop);

    // Filter to the actual slab bottom (z=0); the magnet cancel discs face -Z
    // too but live at z = floorDepth − cancel epsilon, so they're excluded.
    const bottom = horizontalFaceArea(mesh, -1, 0);
    const expected = roundedRectArea(2 * 42, 2 * 42, 4);

    expect(Math.abs(bottom - expected)).toBeLessThan(AREA_TOL_MM2);
  });

  it('asymmetric padding: top face lattice scales with the shifted slab', () => {
    // When paddingLeft ≠ paddingRight, the slab shifts but the grid stays at
    // the origin. The top face area should equal (totalW × totalD with rounded
    // corners) minus the pocket cutouts — independent of the shift direction.
    // (Regression test for the addRingFace bug where the inner clamp rectangle
    // was incorrectly slab-centered instead of grid-centered.)
    const params = defaults({
      width: 2,
      depth: 2,
      paddingLeft: 5,
      paddingRight: 15,
      paddingFront: 8,
      paddingBack: 4,
    });
    const mesh = generateDirect(params, noop);

    const totalW = 2 * 42 + 5 + 15;
    const totalD = 2 * 42 + 8 + 4;
    const outerArea = roundedRectArea(totalW, totalD, 4);
    const pocketArea = roundedRectArea(42, 42, pocketCornerRadius(42, 42));
    const expected = outerArea - 4 * pocketArea;

    const actual = horizontalFaceArea(mesh, 1, PLATE_PROFILE_HEIGHT);
    expect(Math.abs(actual - expected)).toBeLessThan(AREA_TOL_MM2);
  });

  it('through-cut 4×4: lattice produces top-face vertices at interior cell intersections', () => {
    // Verifies the lattice actually emits geometry where four pockets meet —
    // the spot where the previous broken implementation left visible holes.
    // For a 4-cell grid centered at origin with 42mm cells, interior cell
    // corners sit at multiples of 42mm offset from origin: (±42, 0), (0, ±42),
    // (±42, ±42). We check that at least one upward-facing vertex lies near
    // each of these positions.
    const params = defaults({ width: 4, depth: 4, magnetHoles: false });
    const mesh = generateDirect(params, noop);
    const interiorCorners: ReadonlyArray<readonly [number, number]> = [
      [-42, -42],
      [42, -42],
      [-42, 42],
      [42, 42],
      [0, 0],
      [-42, 0],
      [42, 0],
      [0, -42],
      [0, 42],
    ];

    for (const [tx, ty] of interiorCorners) {
      let found = false;
      for (let i = 0; i < mesh.vertices.length; i += 3) {
        if (mesh.normals[i + 2] < 0.9) continue; // top-facing only
        const dx = mesh.vertices[i] - tx;
        const dy = mesh.vertices[i + 1] - ty;
        if (dx * dx + dy * dy < 0.01) {
          found = true;
          break;
        }
      }
      expect(found, `expected top-face vertex at interior corner (${tx}, ${ty})`).toBe(true);
    }
  });
});

describe('direct mesh — over-tile margin pockets', () => {
  it('adds margin pockets (more triangles) while keeping the slab footprint', () => {
    const padded = generateDirect(
      defaults({ paddingLeft: 12, paddingRight: 12, paddingFront: 12, paddingBack: 12 }),
      noop
    );
    const tiled = generateDirect(
      defaults({
        paddingLeft: 12,
        paddingRight: 12,
        paddingFront: 12,
        paddingBack: 12,
        overTile: true,
      }),
      noop
    );

    // Frame pockets cut into the margin → strictly more geometry.
    expect(tiled.triangleCount).toBeGreaterThan(padded.triangleCount);
    // Same outer slab footprint (additive — margins gain pockets, slab unchanged).
    const a = computeBounds(padded.vertices);
    const b = computeBounds(tiled.vertices);
    expect(b.maxX - b.minX).toBeCloseTo(a.maxX - a.minX, 1);
    expect(b.maxY - b.minY).toBeCloseTo(a.maxY - a.minY, 1);
  });

  it('leaves a sub-threshold margin alone (no pockets added)', () => {
    const off = defaults({ paddingLeft: 3, paddingRight: 3, paddingFront: 3, paddingBack: 3 });
    const on = defaults({
      paddingLeft: 3,
      paddingRight: 3,
      paddingFront: 3,
      paddingBack: 3,
      overTile: true,
    });
    // 3mm margins are below the printable threshold → no frame pockets either way.
    expect(generateDirect(on, noop).triangleCount).toBe(generateDirect(off, noop).triangleCount);
  });

  it('half-grid keeps half-sockets open when a margin leaves a sub-threshold sliver (#2380)', () => {
    // 25mm margin = a 21mm half-socket + a 4mm sub-printable sliver. The solid
    // ring must fill only the sliver, not cap the half-socket: the open socket
    // removes top-face area that the (old) full-margin ring would have capped.
    const solid = generateDirect(defaults({ paddingLeft: 25 }), noop);
    const halfGrid = generateDirect(
      defaults({ paddingLeft: 25, overTile: true, overTileHalfGrid: true }),
      noop
    );
    // Top face sits at the slab height; derive it from the mesh so the assertion
    // doesn't depend on the generator's socket-height constant.
    const topZ = computeBounds(solid.vertices).maxZ;
    const solidTop = horizontalFaceArea(solid, 1, topZ);
    const halfGridTop = horizontalFaceArea(halfGrid, 1, topZ);
    // Two nominal rows each expose a ~21×42mm half-socket; well over 500mm² total.
    expect(halfGridTop).toBeLessThan(solidTop - 500);
  });

  it('half-grid solid-leftover drops the leftover tile magnets too (preview matches export)', () => {
    // A 33mm left margin packs one 21mm half-socket + a 12mm leftover strip
    // (>= MIN_PRINTABLE_TILE_MM, so it seats magnets). With
    // `overTileHalfGridSolidLeftover` that strip stays solid (no pocket) — so it
    // must not receive magnet holes either, matching the BREP export which drops
    // the cell entirely.
    //
    // Every magnet hole leaves a +Z retaining-floor disc at exactly
    // z = MAGNET_FLOOR (created only by addMagnetHoleAt), so filtering upward
    // faces at that plane counts magnet holes with no pocket-geometry confound.
    // Dropping the leftover tile must remove its magnets → strictly less
    // magnet-floor area. Regression for the direct-mesh magnet pass omitting the
    // solid-leftover flag, which drilled magnets the exported plate lacked.
    const base = {
      paddingLeft: 33,
      overTile: true,
      overTileHalfGrid: true,
      magnetHoles: true,
    };
    const magnetFloorArea = (solidLeftover: boolean): number =>
      horizontalFaceArea(
        generateDirect(defaults({ ...base, overTileHalfGridSolidLeftover: solidLeftover }), noop),
        1,
        MAGNET_FLOOR
      );

    // Sanity: keeping the leftover tile does seat magnets on it.
    expect(magnetFloorArea(false)).toBeGreaterThan(0);
    // Dropping it as solid leftover removes those magnets from the preview too.
    expect(magnetFloorArea(true)).toBeLessThan(magnetFloorArea(false));
  });
});

describe('direct mesh mount-down screw holes (#3425)', () => {
  const SCREWS: ScrewHoleParams = {
    enabled: true,
    diameter: mm(3.4),
    headStyle: 'countersink',
  };
  const PAD = screwPadThicknessMm(SCREWS, 0);

  /**
   * The positions the exact build cuts, derived through the same planner the
   * draft is wired to. Divergence here means the preview is lying about where
   * the plate will be drilled.
   */
  function expectedHoles(
    params: ResolvedBaseplateParams,
    screws: ScrewHoleParams
  ): ResolvedScrewHole[] {
    const totalW = params.width * params.gridUnitMm + params.paddingLeft + params.paddingRight;
    const totalD = params.depth * params.gridUnitMm + params.paddingFront + params.paddingBack;
    const headRadius = resolveScrewHeadDiameter(screws.headStyle, screws.headDiameter) / 2;
    return resolveScrewHoles(
      planPieceScrews(screws, {
        widthMm: totalW,
        depthMm: totalD,
        bands: effectiveMarginBands(params),
        // The radii the rounding cut uses, not the raw per-corner field —
        // in the linked mode that field is absent and the containment test
        // would treat every uniform radius as square corners.
        cornerRadii: resolveCornerRadii(params, Math.min(totalW, totalD) / 2 - 0.1),
        floorPadProvisioned: true,
      }),
      screwFloorCandidates(
        params.width,
        params.depth,
        Math.max(headRadius, params.magnetDiameter / 2),
        {
          fractionalEdgeX: params.fractionalEdgeX,
          fractionalEdgeY: params.fractionalEdgeY,
          gridUnitMm: params.gridUnitMm,
        }
      )
    );
  }

  /**
   * Centres of the horizontal cancel discs sitting at plane `z` and facing
   * `sign`. A disc's rim points cancel around its axis, so the mean of a
   * cluster is its centre.
   */
  function discCentresAt(
    mesh: IndexedMesh,
    z: number,
    sign: 1 | -1
  ): Array<readonly [number, number]> {
    const groups: Array<Array<readonly [number, number]>> = [];
    for (let i = 0; i < mesh.vertices.length; i += 3) {
      if (Math.abs(mesh.vertices[i + 2] - z) > 1e-3) continue;
      const nz = mesh.normals[i + 2];
      if (sign > 0 ? nz < 0.9 : nz > -0.9) continue;
      const pt = [mesh.vertices[i], mesh.vertices[i + 1]] as const;
      const group = groups.find((g) => Math.hypot(g[0][0] - pt[0], g[0][1] - pt[1]) < 10);
      if (group) group.push(pt);
      else groups.push([pt]);
    }
    return groups.map(
      (g) =>
        [
          g.reduce((sum, p) => sum + p[0], 0) / g.length,
          g.reduce((sum, p) => sum + p[1], 0) / g.length,
        ] as const
    );
  }

  const keys = (points: ReadonlyArray<readonly [number, number]>): string[] =>
    points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).sort();

  it('sites margin screws off a LINKED corner radius, not just per-corner radii', () => {
    // `cornerRadii` is only populated in the unlinked mode; the linked slider
    // writes the scalar. Feeding the plan the raw field told it every linked
    // radius was zero, so a 25mm uniform corner kept its margin screw at the
    // square-corner position — 2.4mm outside the plate the arc actually cut.
    const base = defaults({
      width: 8,
      depth: 5,
      paddingLeft: 12,
      paddingRight: 12,
      paddingFront: 12,
      paddingBack: 12,
      screwHoles: SCREWS,
      screwPadThicknessMm: PAD,
    });
    const square = expectedHoles(base, SCREWS);
    const rounded = expectedHoles({ ...base, cornerRadius: 25 }, SCREWS);
    expect(keys(rounded.map((h) => [h.x, h.y] as const))).not.toEqual(
      keys(square.map((h) => [h.x, h.y] as const))
    );
    // And every rounded-plate hole stays inside the arc: the corner centre is
    // (±(halfW-25), ±(halfD-25)) with radius 25.
    const halfW = (8 * 42 + 24) / 2;
    const halfD = (5 * 42 + 24) / 2;
    for (const hole of rounded) {
      const cx = Math.sign(hole.x) * (halfW - 25);
      const cy = Math.sign(hole.y) * (halfD - 25);
      const inCornerZone = Math.abs(hole.x) > Math.abs(cx) && Math.abs(hole.y) > Math.abs(cy);
      if (inCornerZone) {
        expect(Math.hypot(hole.x - cx, hole.y - cy)).toBeLessThanOrEqual(25);
      }
    }
  });

  it('adds geometry rather than silently rendering a solid plate', () => {
    const plain = defaults({ width: 3, depth: 3 });
    const screwed = { ...plain, screwHoles: SCREWS, screwPadThicknessMm: PAD };

    const withoutScrews = generateDirect({ ...plain, solidFloor: true }, noop);
    const withScrews = generateDirect(screwed, noop);

    expect(withScrews.triangleCount).toBeGreaterThan(withoutScrews.triangleCount);
    expect(withScrews.vertices.length).toBeGreaterThan(withoutScrews.vertices.length);
  });

  it('drills the floor sites the exact build resolves, at the pocket floor', () => {
    const params = defaults({
      width: 3,
      depth: 3,
      screwHoles: SCREWS,
      screwPadThicknessMm: PAD,
    });
    const holes = expectedHoles(params, SCREWS);
    expect(holes).toHaveLength(4);
    expect(holes.every((h) => h.site === 'floor')).toBe(true);

    const mesh = generateDirect(params, noop);
    // Entry: a floor screw opens at the pocket floor (z = PAD), never at the
    // top face, or the cone would carve through the socket a bin seats in.
    expect(keys(discCentresAt(mesh, PAD, -1))).toEqual(keys(holes.map((h) => [h.x, h.y] as const)));
    // Exit: the shaft has to punch the slab bottom too.
    expect(keys(discCentresAt(mesh, 0, 1))).toEqual(keys(holes.map((h) => [h.x, h.y] as const)));
  });

  it('drills the margin sites at the top face when the padding hosts them', () => {
    const params = defaults({
      width: 3,
      depth: 3,
      paddingLeft: 14,
      paddingRight: 14,
      paddingFront: 14,
      paddingBack: 14,
      screwHoles: SCREWS,
      screwPadThicknessMm: 0,
    });
    const holes = expectedHoles(params, SCREWS);
    expect(holes).toHaveLength(4);
    expect(holes.every((h) => h.site === 'margin')).toBe(true);

    const mesh = generateDirect(params, noop);
    expect(keys(discCentresAt(mesh, PLATE_PROFILE_HEIGHT, -1))).toEqual(
      keys(holes.map((h) => [h.x, h.y] as const))
    );
    expect(keys(discCentresAt(mesh, 0, 1))).toEqual(keys(holes.map((h) => [h.x, h.y] as const)));
  });

  it('keeps every hole inside the slab it was cut from', () => {
    const params = defaults({
      width: 3,
      depth: 3,
      screwHoles: SCREWS,
      screwPadThicknessMm: PAD,
    });
    const bare = computeBounds(generateDirect({ ...params, screwHoles: undefined }, noop).vertices);
    const bb = computeBounds(generateDirect(params, noop).vertices);

    expect(bb.minZ).toBeCloseTo(bare.minZ, 6);
    expect(bb.maxZ).toBeCloseTo(bare.maxZ, 6);
    expect(bb.minX).toBeCloseTo(bare.minX, 6);
    expect(bb.maxX).toBeCloseTo(bare.maxX, 6);
  });

  it('gives a counterbore the flat shoulder its head seats on', () => {
    const bore: ScrewHoleParams = { ...SCREWS, headStyle: 'counterbore' };
    const params = defaults({
      width: 3,
      depth: 3,
      screwHoles: bore,
      screwPadThicknessMm: screwPadThicknessMm(bore, 0),
    });
    const mesh = generateDirect(params, noop);
    const floorZ = screwPadThicknessMm(bore, 0);

    expect(discCentresAt(mesh, floorZ, -1)).toHaveLength(4);
    // The flat shoulder a socket head seats on: one +Z annulus per hole.
    const shoulderZ = floorZ - 3;
    let shoulderVerts = 0;
    for (let i = 0; i < mesh.vertices.length; i += 3) {
      if (Math.abs(mesh.vertices[i + 2] - shoulderZ) > 1e-3) continue;
      if (mesh.normals[i + 2] > 0.9) shoulderVerts++;
    }
    expect(shoulderVerts).toBe(4 * 2 * CIRCLE_SEGMENTS);
  });

  it('leaves the plate untouched when screws are disabled', () => {
    const off: ScrewHoleParams = { ...SCREWS, enabled: false };
    const plain = defaults({ width: 3, depth: 3 });
    expect(generateDirect({ ...plain, screwHoles: off }, noop).triangleCount).toBe(
      generateDirect(plain, noop).triangleCount
    );
  });

  it('drills an M3 flat head at each crossing of a stock plate, exiting the underside', () => {
    const m3: ScrewHoleParams = { ...SCREWS, headDiameter: mm(6) };
    const params = defaults({ width: 3, depth: 3, screwHoles: m3, screwPadThicknessMm: 0 });
    const mesh = generateDirect(params, noop);
    const junctions = keys([
      [-21, -21],
      [21, -21],
      [-21, 21],
      [21, 21],
    ]);
    expect(keys(discCentresAt(mesh, 0, 1))).toEqual(junctions);
    // No entry face is punched: the post is a knife edge at the top.
    expect(discCentresAt(mesh, PLATE_PROFILE_HEIGHT, -1)).toEqual([]);
    expect(computeBounds(mesh.vertices).maxZ).toBeCloseTo(PLATE_PROFILE_HEIGHT, 6);
  });
});

describe('mount magnets in the draft', () => {
  const magnets = { enabled: true, diameter: mm(6.5), depth: mm(2.5) };

  it('adds the same holes the BREP plate cuts, ceiling at the hole depth', () => {
    const plain = generateDirect(defaults({ width: 3, depth: 3 }), noop);
    const drafted = generateDirect(defaults({ width: 3, depth: 3, mountMagnets: magnets }), noop);
    // Four holes: a cancel disc, a bore band and a ceiling disc each.
    expect(drafted.triangleCount - plain.triangleCount).toBe(4 * 4 * CIRCLE_SEGMENTS);

    let ceilingVerts = 0;
    for (let i = 0; i < drafted.vertices.length; i += 3) {
      const [x, y, z] = [drafted.vertices[i], drafted.vertices[i + 1], drafted.vertices[i + 2]];
      if (
        Math.abs(z - 2.5) < 1e-4 &&
        Math.hypot(Math.abs(x) - 21, Math.abs(y) - 21) <= 3.25 + 1e-4
      ) {
        ceilingVerts++;
      }
    }
    expect(ceilingVerts).toBeGreaterThan(0);
  });

  it('adds the chamfer band when asked', () => {
    const plain = generateDirect(defaults({ width: 3, depth: 3, mountMagnets: magnets }), noop);
    const chamfered = generateDirect(
      defaults({ width: 3, depth: 3, mountMagnets: { ...magnets, chamfer: true } }),
      noop
    );
    expect(chamfered.triangleCount - plain.triangleCount).toBe(4 * 2 * CIRCLE_SEGMENTS);
  });

  it('shapes the underside bore with crush ribs', () => {
    const drafted = generateDirect(
      defaults({ width: 3, depth: 3, mountMagnets: { ...magnets, crushRibs: true } }),
      noop
    );
    expectRibbedSection(sliceAround(drafted, 21, 21, 1.5, 3.75), 3.25, 'direct mesh mount magnet');
  });

  it('keeps the mouth circular before a ribbed bore when both options are enabled', () => {
    const drafted = generateDirect(
      defaults({
        width: 3,
        depth: 3,
        mountMagnets: { ...magnets, crushRibs: true, chamfer: true },
      }),
      noop
    );
    expectChamferedSection(
      sliceAround(drafted, 21, 21, 0.4, 3.7),
      3.25,
      0.4,
      'direct mesh ribbed mount magnet mouth'
    );
    expectRibbedSection(
      sliceAround(drafted, 21, 21, 1.5, 3.75),
      3.25,
      'direct mesh ribbed mount magnet bore'
    );
    let ledgeTriangles = 0;
    for (let i = 0; i < drafted.indices.length; i += 3) {
      const points = [0, 1, 2].map((offset) => {
        const v = drafted.indices[i + offset] * 3;
        return [drafted.vertices[v], drafted.vertices[v + 1], drafted.vertices[v + 2]];
      });
      if (
        !points.every(([x, y, z]) => Math.abs(z - 0.8) < 1e-4 && Math.hypot(x - 21, y - 21) < 3.3)
      ) {
        continue;
      }
      const [a, b, c] = points;
      const crossZ = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      expect(crossZ).toBeLessThan(-1e-6);
      ledgeTriangles++;
    }
    expect(ledgeTriangles).toBeGreaterThan(0);
  });

  it('adds nothing on a single-cell plate, which has no interior junction', () => {
    const plain = generateDirect(defaults({ width: 1, depth: 1 }), noop);
    const drafted = generateDirect(defaults({ width: 1, depth: 1, mountMagnets: magnets }), noop);
    expect(drafted.triangleCount).toBe(plain.triangleCount);
  });
});

describe('junction screws in the draft', () => {
  // A stock 3x3 frame-only plate with M3 flat heads: every screw sits at one of
  // the four crossings, and the export opens each one head-wide from the top.
  const m3: ScrewHoleParams = {
    enabled: true,
    diameter: mm(3.4),
    headStyle: 'countersink',
    headDiameter: mm(6),
  };
  const plate = (): ResolvedBaseplateParams =>
    defaults({ width: 3, depth: 3, screwHoles: m3, screwPadThicknessMm: 0 });
  const junctions = [
    [-21, -21],
    [21, -21],
    [-21, 21],
    [21, 21],
  ] as const;
  type Mesh = Pick<MeshData, 'vertices' | 'indices'>;
  const crossings = (mesh: Mesh, x: number, y: number): number[] =>
    columnCrossings(
      {
        ...mesh,
        normals: new Float32Array(0),
        edgeVertices: new Float32Array(0),
        triangleCount: 0,
      },
      x,
      y
    );

  it('leaves no top face over a crossing, where the export is open', () => {
    const draft = generateDirect(plate(), noop);
    const exported = generateBrep(plate(), noop, true);
    const above = (zs: number[]): number[] => zs.filter((z) => z > 0.5);
    for (const [jx, jy] of junctions) {
      const x = jx + 0.37;
      const y = jy + 0.21;
      expect(above(crossings(exported, x, y))).toEqual([]);
      expect(above(crossings(draft, x, y))).toEqual([]);
    }
  });

  it('stops every top-face triangle at the bore rim', () => {
    // The fan ray that crosses the rim between two arc samples is the case: a
    // gusset that keeps its arc chord there pokes a sliver into the bore.
    const draft = generateDirect(plate(), noop);
    const { vertices: v, indices } = draft;
    let topZ = -Infinity;
    for (let i = 2; i < v.length; i += 3) topZ = Math.max(topZ, v[i]);
    const rim = junctionBoreRadius(m3);
    const intrusions: number[] = [];
    for (let t = 0; t < indices.length; t += 3) {
      const corners = [indices[t], indices[t + 1], indices[t + 2]];
      if (!corners.every((k) => Math.abs(v[k * 3 + 2] - topZ) < 1e-4)) continue;
      for (const k of corners) {
        for (const [jx, jy] of junctions) {
          const d = Math.hypot(v[k * 3] - jx, v[k * 3 + 1] - jy);
          if (d < rim - 1e-3) intrusions.push(d);
        }
      }
    }
    expect(intrusions).toEqual([]);
  });

  it('notches the pocket corners inside the bore down to where the export does', () => {
    // 2.5mm out along a cell diagonal the pocket corner is air at the top; the
    // export's bore takes the post below it too, so the first surface going
    // down is the countersink. An unnotched pocket wall sits 0.9mm higher.
    const draft = generateDirect(plate(), noop);
    const exported = generateBrep(plate(), noop, true);
    const top = (mesh: Mesh, x: number, y: number): number => Math.max(...crossings(mesh, x, y));
    for (const [jx, jy] of junctions) {
      for (const [sx, sy] of [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const x = jx + (sx * 2.5) / Math.SQRT2;
        const y = jy + (sy * 2.5) / Math.SQRT2;
        expect(top(draft, x, y)).toBeCloseTo(top(exported, x, y), 1);
      }
    }
  });
});
