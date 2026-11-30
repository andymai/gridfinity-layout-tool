// @vitest-environment node
/**
 * A trapezoid pocket measured against the trapezoid drawn by hand, never
 * against `cutoutTrapezoid`: what each case removes from a solid block, where
 * a sharp pocket's floor corners land, and that the export stays closed.
 *
 * The host is flat and lipless, so the fill surface is the box top and the
 * floor of a pocket is the only face at `top - cutDepth`.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import type { BinParams, Cutout } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { initTestKernel } from '@/test/initTestKernel';
import { assertWatertight, boundingBox, meshVolume } from './__kernel-tests__/meshAssertions';

let generateBin: (params: BinParams, onProgress?: undefined, forExport?: boolean) => MeshData;

beforeAll(async () => {
  await initTestKernel();
  generateBin = (await import('./binOrchestrator')).generateBin;
}, 60000);

const WALL = DEFAULT_BIN_PARAMS.wallThickness;
const DEPTH = 8;
/** 24 wide at the bottom and 12 at the top, 50 long, its box at (20, 10). */
const BOTTOM = 24;
const TOP = 12;
const LENGTH = 50;
const BOX = { x: 20, y: 10 };
const AREA = ((BOTTOM + TOP) / 2) * LENGTH;
/** dx/dy of a slanted side, and its length per mm of height. */
const SLOPE = (TOP - BOTTOM) / 2 / LENGTH;
const SIDE = Math.hypot(1, SLOPE);
const PERIMETER = BOTTOM + TOP + 2 * LENGTH * SIDE;

function trapezoid(overrides: Partial<Cutout> = {}): Cutout {
  return {
    id: 'chisel',
    shape: 'trapezoid',
    x: BOX.x,
    y: BOX.y,
    width: BOTTOM,
    depth: LENGTH,
    taper: 1 - TOP / BOTTOM,
    cutDepth: DEPTH,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    scoopRadiusW: 0,
    scoopRadiusD: 0,
    ...overrides,
  };
}

function host(cutouts: Cutout[]): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    style: 'solid',
    height: 4,
    base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat', solid: true, stackingLip: false },
    cutouts,
  };
}

function exportMesh(cutouts: Cutout[]): MeshData {
  return generateBin(host(cutouts), undefined, true);
}

let blockVolume = 0;

beforeAll(() => {
  blockVolume = meshVolume(exportMesh([]));
}, 120000);

function removed(mesh: MeshData): number {
  return blockVolume - meshVolume(mesh);
}

/** The distinct vertices on the plane `z`, rounded to 1e-4 mm. */
function verticesAt(mesh: MeshData, z: number): { x: number; y: number }[] {
  const seen = new Map<string, { x: number; y: number }>();
  const v = mesh.vertices;
  for (let i = 0; i < v.length; i += 3) {
    if (Math.abs(v[i + 2] - z) > 1e-3) continue;
    const p = { x: Math.round(v[i] * 1e4) / 1e4, y: Math.round(v[i + 1] * 1e4) / 1e4 };
    seen.set(`${p.x},${p.y}`, p);
  }
  return [...seen.values()];
}

/** The pocket's corners in the mesh frame, turned clockwise by `rotation` about the box centre. */
function expectedCorners(mesh: MeshData, rotation: number): { x: number; y: number }[] {
  const bb = boundingBox(mesh.vertices);
  const originX = -(bb.maxX - bb.minX - 2 * WALL) / 2;
  const originY = -(bb.maxY - bb.minY - 2 * WALL) / 2;
  const cx = originX + BOX.x + BOTTOM / 2;
  const cy = originY + BOX.y + LENGTH / 2;
  const a = (rotation * Math.PI) / 180;
  const local = [
    [-BOTTOM / 2, -LENGTH / 2],
    [BOTTOM / 2, -LENGTH / 2],
    [TOP / 2, LENGTH / 2],
    [-TOP / 2, LENGTH / 2],
  ];
  return local.map(([dx, dy]) => ({
    x: cx + dx * Math.cos(a) + dy * Math.sin(a),
    y: cy - dx * Math.sin(a) + dy * Math.cos(a),
  }));
}

function expectSameCorners(
  actual: readonly { x: number; y: number }[],
  expected: readonly { x: number; y: number }[]
): void {
  expect(actual).toHaveLength(expected.length);
  for (const e of expected) {
    const nearest = Math.min(...actual.map((p) => Math.hypot(p.x - e.x, p.y - e.y)));
    expect(nearest).toBeLessThan(1e-3);
  }
}

describe('trapezoid cutout', () => {
  it('cuts the trapezoid, with its floor corners where the shape puts them', () => {
    const mesh = exportMesh([trapezoid()]);
    expect(removed(mesh)).toBeCloseTo(AREA * DEPTH, 0);
    const top = boundingBox(mesh.vertices).maxZ;
    expectSameCorners(verticesAt(mesh, top - DEPTH), expectedCorners(mesh, 0));
    assertWatertight(mesh, 'sharp');
  }, 120000);

  it('turns about its own centre', () => {
    const mesh = exportMesh([trapezoid({ rotation: 30 })]);
    expect(removed(mesh)).toBeCloseTo(AREA * DEPTH, 0);
    const top = boundingBox(mesh.vertices).maxZ;
    expectSameCorners(verticesAt(mesh, top - DEPTH), expectedCorners(mesh, 30));
    assertWatertight(mesh, 'turned');
  }, 120000);

  it('rounds its corners by the corner radius', () => {
    const r = 3;
    // A fillet of radius r in a corner of angle θ takes r²·(cot(θ/2) − (π − θ)/2);
    // the four angles of an isosceles trapezoid sum to 2π.
    const bottomAngle = Math.atan2(1, -SLOPE);
    const cot = (t: number) => 1 / Math.tan(t);
    const fillets =
      r * r * (2 * cot(bottomAngle / 2) + 2 * cot((Math.PI - bottomAngle) / 2) - Math.PI);
    const mesh = exportMesh([trapezoid({ cornerRadius: r })]);
    expect(removed(mesh) / ((AREA - fillets) * DEPTH)).toBeCloseTo(1, 3);
    assertWatertight(mesh, 'rounded');
  }, 120000);

  it('grows every edge by half the clearance', () => {
    const g = 0.2;
    // A mitred offset of a convex polygon adds g along each edge and a kite of
    // g²·cot(θ/2) at each corner.
    const bottomAngle = Math.atan2(1, -SLOPE);
    const corners =
      2 * (1 / Math.tan(bottomAngle / 2)) + 2 * (1 / Math.tan((Math.PI - bottomAngle) / 2));
    const grown = AREA + PERIMETER * g + corners * g * g;
    const mesh = exportMesh([trapezoid({ clearance: 2 * g })]);
    expect(removed(mesh)).toBeCloseTo(grown * DEPTH, 0);
    assertWatertight(mesh, 'cleared');
  }, 120000);

  it('flares its rim by the entry chamfer', () => {
    const c = 1;
    const plain = removed(exportMesh([trapezoid()]));
    const mesh = exportMesh([trapezoid({ chamferWidth: c })]);
    // Each height h up the chamfer is the wall's outline offset by h.
    const bottomAngle = Math.atan2(1, -SLOPE);
    const corners =
      2 * (1 / Math.tan(bottomAngle / 2)) + 2 * (1 / Math.tan((Math.PI - bottomAngle) / 2));
    const band = (PERIMETER * c * c) / 2 + (corners * c ** 3) / 3;
    expect(removed(mesh) - plain).toBeCloseTo(band, 1);
    assertWatertight(mesh, 'chamfered');
  }, 120000);

  it('unites with another member of its group, turned', () => {
    // Turned a half turn, the wide end is at the top. A rectangle crosses the
    // narrow end between y = 12 and 20, where the pocket is 12.48 to 14.4 wide.
    const pocket = trapezoid({ rotation: 180, groupId: 'g', groupOp: 'union' });
    const bar = trapezoid({
      id: 'bar',
      shape: 'rectangle',
      x: 14,
      y: 12,
      width: 36,
      depth: 8,
      groupId: 'g',
      groupOp: 'union',
    });
    const widthAt = (y: number) => TOP + (BOTTOM - TOP) * ((y - BOX.y) / LENGTH);
    const overlap = ((widthAt(12) + widthAt(20)) / 2) * 8;
    const mesh = exportMesh([pocket, bar]);
    expect(removed(mesh)).toBeCloseTo((AREA + 36 * 8 - overlap) * DEPTH, 0);
    assertWatertight(mesh, 'group');
  }, 120000);

  it('repeats along a row', () => {
    const narrow = trapezoid({
      x: 4,
      width: 20,
      taper: 0.5,
      array: {
        mode: 'grid',
        cols: 3,
        rows: 1,
        pitchX: 25,
        pitchY: 0,
        count: 3,
        radius: 20,
        startAngle: 0,
        rotateToCenter: false,
      },
    });
    const mesh = exportMesh([narrow]);
    expect(removed(mesh)).toBeCloseTo(3 * ((20 + 10) / 2) * LENGTH * DEPTH, 0);
    assertWatertight(mesh, 'repeat');
  }, 120000);
});
