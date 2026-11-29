/**
 * Magnets wider than the spec corner allows, probed on the exported mesh.
 *
 * A full foot's flat underside ends 17.8mm from its centre and the spec hole
 * sits 13mm out, so a mouth wider than 4.4mm would leave the flank beside it
 * thinner than FOOT_HOLE_MIN_WALL_MM. Those holes move in just far enough;
 * every other hole keeps its spec corner.
 *
 *   pnpm run test:run src/features/generation/worker/generators/binGenerator.scenario.largeMagnets
 */
// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin, getKernelName } from './__kernel-tests__/wasmInit';
import {
  assertBoundingBoxMatchesParams,
  assertStructurallyValid,
  assertWatertight,
  columnCrossings,
  meshTopologyStats,
  meshVolume,
} from './__kernel-tests__/meshAssertions';
import { clearAllCaches } from './shapeCache';
import { holeCentres, outboardWallMm, outerFaceMm } from './__kernel-tests__/holeProbes';
import { DEFAULT_BIN_PARAMS, DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import type { BaseConfig, BinParams } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import {
  FOOT_HOLE_MIN_WALL_MM,
  FOOT_UNDERSIDE_INSET_MM,
  MAGNET_FLOOR,
} from '@/shared/printSettings/gridfinityGeometry';

const PITCH = 42;
const DEPTH = DEFAULT_BIN_PARAMS.base.magnetDepth;
const LARGEST = DESIGNER_CONSTRAINTS.MAX_MAGNET_DIAMETER;
/** Just above the underside, where the bore comes closest to the flank. */
const PROBE_Z = 0.05;
/** brepkit keeps every lightweight pad whole, so the cases of the pad clip skip it. */
const itClipsPads = getKernelName() === 'brepkit' ? it.skip : it;
/** brepkit leaves every lightweight cup corner open, so the case of the kept corner skips it. */
const itKeepsCorners = getKernelName() === 'brepkit' ? it.skip : it;

beforeAll(async () => {
  await initBrepjs();
}, 120_000);

function makeParams(base: Partial<BaseConfig>, extra: Partial<BinParams> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 1,
    depth: 1,
    height: 3,
    base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet', ...base },
    ...extra,
  };
}

function parse(site: string): [number, number] {
  const [x, y] = site.split(',').map(Number);
  return [x, y];
}

/** Every hole's spec corner pattern, pulled in by `inset` on each axis. */
function corners(width: number, offset: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < width; i++) {
    const cx = (i - (width - 1) / 2) * PITCH;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const round = (v: number): number => Math.round(v * 10) / 10 + 0;
        out.push(`${round(cx + sx * offset)},${round(sy * offset)}`);
      }
    }
  }
  return out.sort();
}

/** One mesh of several parts, for probes that read a single vertex and index list. */
function mergeMeshes(
  parts: ReadonlyArray<{ readonly vertices: Float32Array; readonly indices: Uint32Array }>
): MeshData {
  const vertexCount = parts.reduce((sum, part) => sum + part.vertices.length, 0);
  const indexCount = parts.reduce((sum, part) => sum + part.indices.length, 0);
  const vertices = new Float32Array(vertexCount);
  const indices = new Uint32Array(indexCount);
  let v = 0;
  let i = 0;
  for (const part of parts) {
    vertices.set(part.vertices, v);
    for (let k = 0; k < part.indices.length; k++) indices[i + k] = part.indices[k] + v / 3;
    v += part.vertices.length;
    i += part.indices.length;
  }
  return { vertices, indices, triangleCount: indexCount / 3 } as MeshData;
}

/** Which way is out from a hole's own foot, on each axis. */
function outward(x: number, y: number, width: number): { x: 1 | -1; y: 1 | -1 } {
  const footX = Math.round(x / PITCH + (width - 1) / 2) * PITCH - ((width - 1) / 2) * PITCH;
  return { x: x >= footX ? 1 : -1, y: y >= 0 ? 1 : -1 };
}

/** The thinnest flank beside any hole, probed outward on both axes. */
function thinnestWall(mesh: MeshData, holes: string[], width: number): number {
  let thinnest = Infinity;
  for (const site of holes) {
    const [x, y] = parse(site);
    const out = outward(x, y, width);
    thinnest = Math.min(
      thinnest,
      outboardWallMm(mesh, [x, y], PROBE_Z, 'x', out.x),
      outboardWallMm(mesh, [x, y], PROBE_Z, 'y', out.y)
    );
  }
  return thinnest;
}

/**
 * How far the solid beside any hole reaches past the same bin's foot without
 * holes, probed outward on both axes through each hole's centre.
 */
function worstBulge(mesh: MeshData, control: MeshData, holes: string[], width: number): number {
  let worst = -Infinity;
  for (const site of holes) {
    const [x, y] = parse(site);
    const out = outward(x, y, width);
    for (const [axis, dir] of [
      ['x', out.x],
      ['y', out.y],
    ] as const) {
      const reach = outerFaceMm(mesh, [x, y], PROBE_Z, axis, dir);
      const foot = outerFaceMm(control, [x, y], PROBE_Z, axis, dir);
      worst = Math.max(worst, (reach - foot) * dir);
    }
  }
  return worst;
}

/**
 * Each pocket ends in a ceiling MAGNET_FLOOR thick. Read from the faces above
 * the pocket, not a parity count: the draft kernel and brepkit can leave a
 * stray face across a pocket's mouth.
 */
function expectCeilings(mesh: MeshData, holes: string[], depth: number): void {
  let minZ = Infinity;
  for (let i = 2; i < mesh.vertices.length; i += 3) minZ = Math.min(minZ, mesh.vertices[i]);
  for (const site of holes) {
    const [x, y] = parse(site);
    const above = columnCrossings(mesh, x + 0.013, y + 0.013)
      .map((z) => z - minZ)
      .filter((z) => z > depth - 0.1);
    expect(above[0]).toBeCloseTo(depth, 2);
    expect(above[1]).toBeCloseTo(depth + MAGNET_FLOOR, 2);
  }
}

describe('magnets wider than the spec corner allows', () => {
  let generateBin: ReturnType<typeof getGenerateBin>;
  beforeAll(() => {
    generateBin = getGenerateBin();
  });

  it.each([
    ['a 1x1 socketed', 1, {}],
    ['a 2x1 socketed', 2, {}],
    ['a 1x1 lightweight', 1, { lightweight: true }],
    ['a 2x1 lightweight', 2, { lightweight: true }],
  ] as const)(
    'pulls every 10mm hole of %s bin in and keeps solid around it',
    (_, width, base) => {
      const mesh = generateBin(
        makeParams({ magnetDiameter: LARGEST, ...base }, { width }),
        undefined,
        true
      );
      const holes = holeCentres(mesh, LARGEST / 2, DEPTH);
      // 21 - 3.2 (underside inset) - 5 (radius) - 0.4 (wall) = 12.4 from each foot's centre.
      expect(holes).toEqual(corners(width, 12.4));
      expect(thinnestWall(mesh, holes, width)).toBeGreaterThanOrEqual(FOOT_HOLE_MIN_WALL_MM);
      assertStructurallyValid(mesh);
      assertWatertight(mesh);
    },
    120_000
  );

  itClipsPads.each([
    ['a 1x1 lightweight', 1, {}],
    ['a 2x1 lightweight', 2, {}],
    ['a 1x1 underside-relief', 1, { lightweightMode: 'underside' }],
  ] as const)(
    'keeps the pad around every 10mm hole of %s bin inside its foot',
    (_, width, mode) => {
      const lite = { lightweight: true, ...mode };
      const mesh = generateBin(
        makeParams({ magnetDiameter: LARGEST, ...lite }, { width }),
        undefined,
        true
      );
      const control = generateBin(
        makeParams({ style: 'standard', ...lite }, { width }),
        undefined,
        true
      );
      const holes = holeCentres(mesh, LARGEST / 2, DEPTH);
      expect(holes).toEqual(corners(width, 12.4));
      // Tessellation slack only: the pad must end where the foot's own flank does.
      expect(worstBulge(mesh, control, holes, width)).toBeLessThanOrEqual(0.01);
      expect(thinnestWall(mesh, holes, width)).toBeGreaterThanOrEqual(FOOT_HOLE_MIN_WALL_MM);
      assertStructurallyValid(mesh);
      assertWatertight(mesh);
    },
    120_000
  );

  it('keeps a solid lightweight 1x1 bin with 10mm holes watertight', () => {
    const solid = { lightweight: true, solid: true };
    const mesh = generateBin(
      makeParams({ magnetDiameter: LARGEST, ...solid }, { style: 'solid' }),
      undefined,
      true
    );
    const holes = holeCentres(mesh, LARGEST / 2, DEPTH);
    expect(holes).toEqual(corners(1, 12.4));
    if (getKernelName() === 'brepkit') {
      // brepkit keeps the whole pad here, so the wall is the pad's full margin.
      expect(thinnestWall(mesh, holes, 1)).toBeCloseTo(1.2, 1);
    } else {
      const control = generateBin(
        makeParams({ style: 'standard', ...solid }, { style: 'solid' }),
        undefined,
        true
      );
      expect(worstBulge(mesh, control, holes, 1)).toBeLessThanOrEqual(0.01);
      expect(thinnestWall(mesh, holes, 1)).toBeGreaterThanOrEqual(FOOT_HOLE_MIN_WALL_MM);
    }
    assertStructurallyValid(mesh);
    assertWatertight(mesh);
  }, 120_000);

  itClipsPads(
    'keeps the ceiling over a deep 10mm pocket in a low-profile lightweight foot',
    () => {
      // A 3.8mm pocket is deeper than the 3.65mm low-profile foot, so its pad
      // rises past the foot's top into the floor opening over the cup.
      const depth = 3.8;
      const mesh = generateBin(
        makeParams({
          magnetDiameter: LARGEST,
          magnetDepth: depth,
          lightweight: true,
          lowProfile: true,
        }),
        undefined,
        true
      );
      const control = generateBin(
        makeParams({ style: 'standard', lightweight: true, lowProfile: true }),
        undefined,
        true
      );
      const holes = holeCentres(mesh, LARGEST / 2, depth);
      expect(holes).toEqual(corners(1, 12.4));
      expect(worstBulge(mesh, control, holes, 1)).toBeLessThanOrEqual(0.01);
      expectCeilings(mesh, holes, depth);
      expect(thinnestWall(mesh, holes, 1)).toBeGreaterThanOrEqual(FOOT_HOLE_MIN_WALL_MM);
      assertStructurallyValid(mesh);
      assertWatertight(mesh);
    },
    120_000
  );

  itClipsPads.each([
    ['30 x 30mm', 30, 30, ['-6.4,-6.4', '-6.4,6.4', '6.4,-6.4', '6.4,6.4']],
    ['25 x 42mm', 25, 42, ['0,-12.4', '0,12.4']],
  ] as const)(
    'keeps every pocket of a half-socket lightweight bin on a %s grid whole',
    (_, gridUnitMm, gridUnitMmY, expected) => {
      // The pads sit on the whole cell and the half sockets split it, so a pad
      // can bridge the gap between two half feet. Only the cell's own flank
      // may clip it.
      const grid = { gridUnitMm, gridUnitMmY };
      const lite = { lightweight: true, halfSockets: true };
      const mesh = generateBin(
        makeParams({ magnetDiameter: LARGEST, ...lite }, grid),
        undefined,
        true
      );
      const holes = holeCentres(mesh, LARGEST / 2, DEPTH);
      expect(holes).toEqual([...expected].sort());
      expectCeilings(mesh, holes, DEPTH);
      expect(thinnestWall(mesh, holes, 1)).toBeGreaterThanOrEqual(FOOT_HOLE_MIN_WALL_MM);
      for (const site of holes) {
        const [x, y] = parse(site);
        const out = outward(x, y, 1);
        // A hole between two half feet has no foot of a bin without magnets
        // beside it to compare with, so the bound is the cell's own flank, on
        // the small taper above the underside.
        for (const [axis, dir, pitch] of [
          ['x', out.x, gridUnitMm],
          ['y', out.y, gridUnitMmY],
        ] as const) {
          if (axis === 'x' && x === 0) continue;
          const flank = pitch / 2 - FOOT_UNDERSIDE_INSET_MM + PROBE_Z;
          expect(outerFaceMm(mesh, [x, y], PROBE_Z, axis, dir) * dir).toBeLessThanOrEqual(
            flank + 0.01
          );
        }
        // Toward the cell's centre the pad keeps its whole 1.2mm margin.
        expect(outboardWallMm(mesh, [x, y], PROBE_Z, 'y', out.y === 1 ? -1 : 1)).toBeGreaterThan(
          1.15
        );
        if (x !== 0) {
          expect(outboardWallMm(mesh, [x, y], PROBE_Z, 'x', out.x === 1 ? -1 : 1)).toBeGreaterThan(
            1.15
          );
        }
      }
      assertStructurallyValid(mesh);
      assertWatertight(mesh);
    },
    120_000
  );

  it('leaves the pad whole around a hole wider than its foot allows', () => {
    // A 10mm hole centred in a 16mm cell is wider than the foot's 9.6mm
    // underside. Clipped to the foot, its bore would open through the flank.
    const mesh = generateBin(
      makeParams({ magnetDiameter: LARGEST, lightweight: true }, { gridUnitMm: 16 }),
      undefined,
      true
    );
    const holes = holeCentres(mesh, LARGEST / 2, DEPTH);
    expect(holes).toEqual(['0,0']);
    for (const axis of ['x', 'y'] as const) {
      for (const dir of [1, -1] as const) {
        expect(outboardWallMm(mesh, [0, 0], PROBE_Z, axis, dir)).toBeGreaterThan(1.15);
      }
    }
    expectCeilings(mesh, holes, DEPTH);
    assertStructurallyValid(mesh);
    assertWatertight(mesh);
  }, 120_000);

  it('pulls a chamfered 8mm hole in by its mouth', () => {
    const mesh = generateBin(
      makeParams({ magnetDiameter: 8, magnetChamfer: true }),
      undefined,
      true
    );
    const holes = holeCentres(mesh, 4, DEPTH);
    expect(holes).toEqual(corners(1, 12.6));
    expect(thinnestWall(mesh, holes, 1)).toBeGreaterThanOrEqual(FOOT_HOLE_MIN_WALL_MM);
  }, 120_000);

  it('leaves an 8mm hole on its spec corner', () => {
    const mesh = generateBin(makeParams({ magnetDiameter: 8 }), undefined, true);
    expect(holeCentres(mesh, 4, DEPTH)).toEqual(corners(1, 13));
  }, 120_000);

  it('pulls a 10mm hole in on an exported detachable foot as well', async () => {
    const { buildAssembledFeetSolids } = await import('./detachableFeetOrchestrator');
    const { mesh } = await import('brepjs');
    const { toIndexedMeshData } = await import('./meshUtils');
    const feet = buildAssembledFeetSolids(
      makeParams({ magnetDiameter: LARGEST, feet: 'detachable' })
    );
    expect(feet).not.toBeNull();
    if (!feet) return;
    try {
      const merged = mergeMeshes(
        feet.map((foot) =>
          toIndexedMeshData(mesh(foot, { tolerance: 0.01, angularTolerance: 0.1 }))
        )
      );
      const holes = holeCentres(merged, LARGEST / 2, DEPTH);
      expect(holes).toEqual(corners(1, 12.4));
      expect(thinnestWall(merged, holes, 1)).toBeGreaterThanOrEqual(FOOT_HOLE_MIN_WALL_MM);
    } finally {
      for (const foot of feet) foot.delete();
    }
  }, 120_000);
});

describe('a lightweight pad that nearly closes the corner of its cup', () => {
  let generateBin: ReturnType<typeof getGenerateBin>;
  beforeAll(() => {
    generateBin = getGenerateBin();
  });

  // A 9mm hole moves in to 12.9mm. Its 5.7mm pad then stops 0.0012mm short of
  // the far side of the cup's 1.6mm corner round, which is centred 15.8mm out.
  it.each([
    ['a 1x1 bin', {}, {}],
    ['a 2x1 bin', {}, { width: 2 }],
    ['a half-socket 1x1 bin', { halfSockets: true }, {}],
    ['a low-profile 1x1 bin', { lowProfile: true }, {}],
    ['a 1x1 bin with 1.5mm pockets', { magnetDepth: 1.5 }, {}],
    ['a low-profile 1x1 bin with 3.8mm pockets', { lowProfile: true, magnetDepth: 3.8 }, {}],
  ] as const)(
    'meshes %s with 9mm holes watertight',
    (_, base, extra) => {
      const mesh = generateBin(
        makeParams({ magnetDiameter: 9, lightweight: true, ...base }, extra),
        undefined,
        true
      );
      assertStructurallyValid(mesh);
      assertWatertight(mesh);
    },
    120_000
  );

  it.each([
    ['end', ['-23.4,-12.9', '-23.4,12.9', '2.4,-12.9', '2.4,12.9', '21,-12.9', '21,12.9']],
    ['start', ['-2.4,-12.9', '-2.4,12.9', '-21,-12.9', '-21,12.9', '23.4,-12.9', '23.4,12.9']],
  ] as const)(
    'meshes a hollow 1.5x1 bin with 9mm holes watertight with its half cell at the %s',
    (edge, expected) => {
      const params = makeParams(
        { magnetDiameter: 9, lightweight: true },
        { width: 1.5, fractionalEdgeX: edge }
      );
      const mesh = generateBin(params, undefined, true);
      expect(holeCentres(mesh, 4.5, DEPTH)).toEqual([...expected].sort());
      assertBoundingBoxMatchesParams(mesh, params);
      assertStructurallyValid(mesh);
      assertWatertight(mesh);
    },
    120_000
  );

  it('meshes a hollow 1x1 bin watertight with every magnet from 8.5mm to 9.6mm', () => {
    for (let step = 170; step <= 192; step++) {
      const diameter = step / 20;
      const mesh = generateBin(
        makeParams({ magnetDiameter: diameter, lightweight: true }),
        undefined,
        true
      );
      expect(meshTopologyStats(mesh).boundaryEdges, `${diameter}mm`).toBe(0);
    }
  }, 300_000);

  // The 6.2mm pad leaves a 0.21mm gap to the cup's corner. Probe 6.3mm out
  // from each hole along the diagonal, inside that gap. On the 30mm grid each
  // hole sits 1.1mm inward of its half foot's centre.
  itKeepsCorners.each([
    ['a 1x1 bin', {}, {}, 12.4],
    ['a half-socket 1x1 bin on a 30mm grid', { halfSockets: true }, { gridUnitMm: 30 }, 6.4],
  ] as const)(
    'keeps the cup solid up to the pad beside each 10mm hole of %s',
    (_, base, extra, offset) => {
      const mesh = generateBin(
        makeParams({ magnetDiameter: LARGEST, lightweight: true, ...base }, extra),
        undefined,
        true
      );
      let minZ = Infinity;
      for (let i = 2; i < mesh.vertices.length; i += 3) minZ = Math.min(minZ, mesh.vertices[i]);
      const holes = holeCentres(mesh, LARGEST / 2, DEPTH);
      expect(holes).toEqual(corners(1, offset));
      const out = 6.3 * Math.SQRT1_2;
      for (const site of holes) {
        const [x, y] = parse(site);
        const crossings = columnCrossings(mesh, x + Math.sign(x) * out, y + Math.sign(y) * out);
        expect(crossings[0] - minZ).toBeCloseTo(0, 2);
        expect(crossings[1] - minZ).toBeCloseTo(DEPTH + MAGNET_FLOOR, 2);
      }
    },
    120_000
  );

  it('builds the body of each magnet anchor apart when a pad rises past its foot', () => {
    // On a 50mm grid the edge anchor puts a 9mm hole 16.9mm out, where its pad
    // nearly closes the cup's corner, and the centre anchor puts it 13mm out.
    // A 3.8mm pocket lifts the pad past the 3.65mm low-profile foot, so the
    // kept corner reaches into the body's floor.
    const params = (magnetAnchor: 'edge' | 'center'): BinParams =>
      makeParams(
        { magnetDiameter: 9, magnetDepth: 3.8, lightweight: true, lowProfile: true },
        { gridUnitMm: 50, magnetAnchor }
      );
    clearAllCaches();
    const fresh = generateBin(params('center'), undefined, true);
    clearAllCaches();
    generateBin(params('edge'), undefined, true);
    const after = generateBin(params('center'), undefined, true);
    expect(after.triangleCount).toBe(fresh.triangleCount);
    expect(meshVolume(after)).toBeCloseTo(meshVolume(fresh), 2);
  }, 120_000);
});
