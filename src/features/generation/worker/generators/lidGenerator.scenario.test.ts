import { loadTestFonts } from '@/test/loadTestFonts';
/**
 * Lid generation scenario tests.
 *
 * Runs the actual brepjs build (Node + OpenCascade WASM) and asserts the
 * lid mesh comes out structurally valid: positive triangle count, no NaN,
 * consistent vertex/normal/index counts, sensible bounding box.
 *
 *   pnpm run test:run -- src/features/generation/worker/generators/lidGenerator.scenario
 */
// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import {
  assertStructurallyValid,
  assertWatertight,
  boundingBox,
  meshVolume,
  verticalSolidSpans,
  triangleArea,
} from './__kernel-tests__/meshAssertions';
import { FeatureTag } from './featureTags';
import { LID_STACK_GRID_HEIGHT_MM } from '@/shared/printSettings/gridfinityGeometry';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import {
  LID_FIT_CLEARANCE,
  LID_MAGNETIC_EXTRA_CLEARANCE,
  LID_TOP_THICKNESS_MAX_MM,
  lidWallBottomZ,
  resolveLidCavityExtraMm,
} from '@/shared/types/bin';
import type { BinParams, LidConfig } from '@/features/bin-designer/types';
import type { CellMask } from '@/shared/utils/cellMask';

/** Build a cellMask at half-bin resolution from a 2D array (row 0 = top). */
function buildMask(rows: (0 | 1)[][]): CellMask {
  const bottomFirst = rows.slice().reverse();
  const cols = bottomFirst[0]?.length ?? 0;
  return { cols, rows: bottomFirst.length, cells: bottomFirst.flat() };
}

/** 3×3 L-shape with the bottom-right 1×1 cell removed (6×6 mask). */
const L_SHAPE_MASK: CellMask = buildMask([
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 0, 0],
  [1, 1, 1, 1, 0, 0],
]);

/** 3×3 U-shape: open at the top middle (6×6 mask). */
const U_SHAPE_MASK: CellMask = buildMask([
  [1, 1, 0, 0, 1, 1],
  [1, 1, 0, 0, 1, 1],
  [1, 1, 0, 0, 1, 1],
  [1, 1, 0, 0, 1, 1],
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 1, 1],
]);

/**
 * X extent of the vertices lying on a given Z plane. Probes the feature
 * itself, which a bounding box can't — that only ever sees the outer slab.
 * Returns an empty range (`minX === Infinity`) when the plane holds nothing,
 * so callers must assert they found something before comparing.
 */
function xRangeAtZ(
  vertices: ArrayLike<number>,
  z: number,
  tolerance = 0.05
): { minX: number; maxX: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < vertices.length; i += 3) {
    if (Math.abs(vertices[i + 2] - z) > tolerance) continue;
    minX = Math.min(minX, vertices[i]);
    maxX = Math.max(maxX, vertices[i]);
  }
  return { minX, maxX };
}

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts();
}, 30_000);

function makeParams(lid: Partial<LidConfig>, extra: Partial<BinParams> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    ...extra,
    // Notching path by default: several cases here count rails per
    // wall, which the interior relief deliberately changes. A case that wants
    // the relief passes it through `lid`.
    lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, relieveInterior: false, ...lid },
  };
}

describe('lid generation and export scenarios', () => {
  it('returns null when lid is disabled', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    expect(generateLid(DEFAULT_BIN_PARAMS)).toBeNull();
  });

  it('returns null when bin has no stacking lip', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const params = makeParams(
      { enabled: true },
      { base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false } }
    );
    expect(generateLid(params)).toBeNull();
  });

  it('produces a valid mesh for a basic 2x2 lid', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const result = generateLid(makeParams({}, { width: 2, depth: 2, height: 3 }));
    expect(result).not.toBeNull();
    assertStructurallyValid(result!, '2x2 lid');
  });

  it('produces a valid mesh for a 3x2 rectangular lid', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const result = generateLid(makeParams({}, { width: 3, depth: 2, height: 4 }));
    expect(result).not.toBeNull();
    assertStructurallyValid(result!, '3x2 lid');
  });

  it('produces a valid mesh for a 1x1 lid (smallest case)', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const result = generateLid(makeParams({}, { width: 1, depth: 1, height: 2 }));
    expect(result).not.toBeNull();
    assertStructurallyValid(result!, '1x1 lid');
  });

  it('lid Z extent matches the configured height unit (~1U + extras)', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const result = generateLid(makeParams({}, { width: 2, depth: 2, height: 3 }));
    expect(result).not.toBeNull();
    const bb = boundingBox(result!.vertices);
    const heightUnit = DEFAULT_BIN_PARAMS.heightUnitMm; // 7mm
    // Lid lives roughly between Z = -heightUnit (rails extend a bit further)
    // and Z = +LIP_HEIGHT (4.4mm) when stack grid is enabled, or Z=topThickness when not.
    expect(bb.minZ).toBeGreaterThan(-heightUnit - 5); // not absurdly deep
    expect(bb.minZ).toBeLessThan(0); // walls extend below floor
    expect(bb.maxZ).toBeLessThan(heightUnit); // doesn't exceed 1U upward
    // Sanity: lid should be tall enough to engage the lip
    expect(bb.maxZ - bb.minZ).toBeGreaterThan(4); // at least lip-height tall
  });

  it('relieves a magnetic lid on its plug, not its perimeter (#2761, #4118)', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const dims = { width: 6, depth: 4, height: 6 } as const;
    const frictionParams = makeParams({ enabled: true, attachment: 'friction' }, dims);
    const magneticParams = makeParams({ enabled: true, attachment: 'magnetic' }, dims);
    const friction = generateLid(frictionParams);
    const magnetic = generateLid(magneticParams);
    expect(friction).not.toBeNull();
    expect(magnetic).not.toBeNull();
    assertStructurallyValid(magnetic!, '6x4 magnetic lid');

    const f = boundingBox(friction!.vertices);
    const m = boundingBox(magnetic!.vertices);
    // The perimeter is the seam the user looks at, so it is the bin's own
    // `w*42 - CLEARANCE` whatever holds the lid on.
    expect(m.maxX - m.minX).toBeCloseTo(6 * 42 - 2 * LID_FIT_CLEARANCE, 3);
    expect(m.maxY - m.minY).toBeCloseTo(4 * 42 - 2 * LID_FIT_CLEARANCE, 3);
    expect(m.maxX - m.minX).toBeCloseTo(f.maxX - f.minX, 3);
    expect(m.maxY - m.minY).toBeCloseTo(f.maxY - f.minY, 3);

    // The relief is still there, one band down: the plug that grips the lip
    // stands clear of where a friction lid's grips. Both lids put that band at
    // the same Z, since the anchor never took the relief.
    const wallBottom = lidWallBottomZ(
      DEFAULT_BIN_PARAMS.heightUnitMm,
      LID_FIT_CLEARANCE,
      resolveLidCavityExtraMm(magneticParams)
    );
    const mPlug = xRangeAtZ(magnetic!.vertices, wallBottom);
    const fPlug = xRangeAtZ(friction!.vertices, wallBottom);
    expect(mPlug.maxX).toBeLessThan(Infinity);
    expect(fPlug.maxX).toBeLessThan(Infinity);
    // Sampled at the wall's bottom, which is where the offset of the lip's
    // convex corner has ALREADY swung diagonally: the relief is perpendicular
    // to each face, so by this plane the plug has moved in by
    // `relief * sqrt(2)` rather than the `relief` its vertical stretch shows
    // higher up. Measuring the flat number here is what let the flare come out
    // the tightest face on the plug.
    expect(fPlug.maxX - mPlug.maxX).toBeCloseTo(LID_MAGNETIC_EXTRA_CLEARANCE * Math.SQRT2, 3);

    // The lid's own top must not move — the relief never touches the anchor, so
    // both lids are the same height. Bosses hang below the friction lid's
    // floor, so compare the TOP face rather than the full Z extent.
    expect(m.maxZ).toBeCloseTo(f.maxZ, 3);
  });

  it('a thicker floor plate deepens the lid without touching the fit (#2761)', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const dims = { width: 6, depth: 4, height: 6 } as const;
    const thin = generateLid(makeParams({ topThicknessMm: 0.8 }, dims));
    const thick = generateLid(makeParams({ topThicknessMm: 2.4 }, dims));
    expect(thin).not.toBeNull();
    expect(thick).not.toBeNull();
    assertStructurallyValid(thick!, '6x4 lid with 2.4mm plate');

    const a = boundingBox(thin!.vertices);
    const b = boundingBox(thick!.vertices);
    // 1.6mm of extra plate makes the lid 1.6mm deeper overall: the top face
    // stays at Z=0 and the mating shell shifts down to keep the cavity.
    expect(b.maxZ - b.minZ - (a.maxZ - a.minZ)).toBeCloseTo(1.6, 3);
    expect(b.maxZ).toBeCloseTo(a.maxZ, 6);
    // Footprint is untouched — thickness is a Z-only knob.
    expect(b.maxX - b.minX).toBeCloseTo(a.maxX - a.minX, 6);
  });

  it('builds the thickest plate as one closed lid under the same top face', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const dims = { width: 2, depth: 2, height: 3 } as const;
    const thin = generateLid(makeParams({ topThicknessMm: 0.8 }, dims));
    const thickest = generateLid(makeParams({ topThicknessMm: LID_TOP_THICKNESS_MAX_MM }, dims));
    if (!thin || !thickest) throw new Error('expected both lids to build');
    assertStructurallyValid(thickest, 'lid with the thickest plate');
    assertWatertight(thickest, 'lid with the thickest plate');

    const a = boundingBox(thin.vertices);
    const b = boundingBox(thickest.vertices);
    expect(b.maxZ).toBeCloseTo(a.maxZ, 6);
    expect(a.minZ - b.minZ).toBeCloseTo(LID_TOP_THICKNESS_MAX_MM - 0.8, 3);
    const plate = verticalSolidSpans(thickest, 5.3, 3.7);
    expect(plate).toHaveLength(1);
    expect(plate[0][1] - plate[0][0]).toBeCloseTo(LID_TOP_THICKNESS_MAX_MM, 3);
  });

  // The plate is built downward from the top face (Z ∈ [-plate, 0]) while the
  // bin's lip enters the cavity from below and tops out at `anchorZ`. If the
  // plate ever reaches past the anchor it fills the lip's space and the lid
  // cannot seat — a solid block that `assertStructurallyValid` happily accepts,
  // which is how the magnet-pocket and tray paths shipped broken.
  describe('floor plate never intrudes into the lip cavity (#2761)', () => {
    // The last element is the expected plate thickness. Required, not optional:
    // the cavity-gap assertion below is algebraically independent of the plate
    // (`topThickness` cancels), so without it a case added to cover a thickness
    // rule would assert nothing about that rule.
    const CASES: ReadonlyArray<readonly [string, Partial<LidConfig>, Partial<BinParams>, number]> =
      [
        ['baseline', {}, {}, 0.8],
        ['thick plate', { topThicknessMm: 2.4 }, {}, 2.4],
        ['max plate', { topThicknessMm: 10 }, {}, 10],
        ['extra height + thick plate', { topThicknessMm: 3, extraHeightMm: 10 }, {}, 3],
        [
          // 2.5mm magnet + the 0.6mm sealed ceiling.
          'stack magnet pockets',
          { stackableTop: true, magnetHoles: true },
          { base: { ...DEFAULT_BIN_PARAMS.base, magnetDepth: 2.5 } },
          3.1,
        ],
        // 4mm recess + the 1.6mm minimum floor.
        ['tray recess', { tray: { enabled: true, depthMm: 4, wallMm: 2 } }, {}, 5.6],
        // 4mm recess + a 5mm floor: the knob moves the plate, and the anchor
        // has to keep tracking it well past any older value.
        [
          'tray recess + thick floor',
          { tray: { enabled: true, depthMm: 4, wallMm: 2 }, topThicknessMm: 5 },
          {},
          9,
        ],
        [
          'deep tray recess',
          { tray: { enabled: true, depthMm: 30, wallMm: 2 } },
          { height: 8 },
          31.6,
        ],
        ['magnetic retention', { attachment: 'magnetic', topThicknessMm: 2 }, {}, 2],
      ];

    it.each(CASES)(
      '%s',
      async (
        label: string,
        lid: Partial<LidConfig>,
        extra: Partial<BinParams>,
        expectedPlate: number
      ) => {
        const { resolveLidInputs } = await import('./lidBuilder');
        const inputs = resolveLidInputs(
          makeParams(lid, { width: 4, depth: 3, height: 5, ...extra })
        );
        // The plate underside must clear the anchor plane with room to spare —
        // 1.293mm on a stock lid, plus whatever `extraHeightMm` deepened the
        // cavity. The anchor moves in lockstep with the plate, so that margin
        // holds no matter how thick the plate gets.
        const extraHeightMm = lid.extraHeightMm ?? 0;
        expect(-inputs.topThickness).toBeGreaterThan(inputs.anchorZ);
        expect(-inputs.topThickness - inputs.anchorZ).toBeCloseTo(1.293 + extraHeightMm, 3);
        // The gap above holds for ANY plate the anchor tracks — `topThickness`
        // cancels out of it — so pin the plate itself as well, or a case added to
        // cover a thickness rule would assert nothing about that rule.
        expect(inputs.topThickness).toBeCloseTo(expectedPlate, 3);
      }
    );
  });

  it('lid XY footprint is approximately the bin outer footprint', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const params = makeParams({}, { width: 2, depth: 2, height: 3 });
    const result = generateLid(params);
    expect(result).not.toBeNull();
    const bb = boundingBox(result!.vertices);
    const expectedW = params.width * params.gridUnitMm;
    const expectedD = params.depth * params.gridUnitMm;
    const widthMm = bb.maxX - bb.minX;
    const depthMm = bb.maxY - bb.minY;
    // Within 1mm of expected (lid uses tighter clearance than bin)
    expect(Math.abs(widthMm - expectedW)).toBeLessThan(2);
    expect(Math.abs(depthMm - expectedD)).toBeLessThan(2);
  });

  it('mesh changes when stackable top toggle differs', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const withGrid = generateLid(
      makeParams({ stackableTop: true }, { width: 2, depth: 2, height: 3 })
    );
    const withoutGrid = generateLid(
      makeParams({ stackableTop: false }, { width: 2, depth: 2, height: 3 })
    );
    expect(withGrid).not.toBeNull();
    expect(withoutGrid).not.toBeNull();
    // Stack grid adds geometry → more triangles
    expect(withGrid!.triangleCount).toBeGreaterThan(withoutGrid!.triangleCount);
    // And extends Z+ above the lid floor
    const withBB = boundingBox(withGrid!.vertices);
    const withoutBB = boundingBox(withoutGrid!.vertices);
    expect(withBB.maxZ).toBeGreaterThan(withoutBB.maxZ);
  });

  it('stack grid stays inside the lid outer footprint (no protrusion)', async () => {
    // Regression: the lip profile is swept INWARD from the perimeter
    // (negative profile X = inward from path), so the stack grid's outer
    // face must coincide with the lid's outer perimeter — never extend
    // past it. Compare bounding boxes of stack-on vs stack-off lids:
    // adding the stack grid must not widen the X/Y footprint.
    const { generateLid } = await import('./lidOrchestrator');
    const withGrid = generateLid(
      makeParams({ stackableTop: true }, { width: 2, depth: 2, height: 3 })
    );
    const withoutGrid = generateLid(
      makeParams({ stackableTop: false }, { width: 2, depth: 2, height: 3 })
    );
    expect(withGrid).not.toBeNull();
    expect(withoutGrid).not.toBeNull();
    const withBB = boundingBox(withGrid!.vertices);
    const withoutBB = boundingBox(withoutGrid!.vertices);
    // Within tessellation tolerance, the stack grid must sit at or inside
    // the existing footprint — never widen it.
    const tolerance = 0.01;
    expect(withBB.maxX).toBeLessThanOrEqual(withoutBB.maxX + tolerance);
    expect(withBB.minX).toBeGreaterThanOrEqual(withoutBB.minX - tolerance);
    expect(withBB.maxY).toBeLessThanOrEqual(withoutBB.maxY + tolerance);
    expect(withBB.minY).toBeGreaterThanOrEqual(withoutBB.minY - tolerance);
  });

  describe('stacking-lip-only top (#2930)', () => {
    const DIMS = { width: 3, depth: 2, height: 3 } as const;
    /**
     * Z the perimeter lip tops out at — the grid's own top face.
     *
     * The pocket is cut at full size and overhangs the slab, so at the slab's
     * top the cut has reached exactly `LID_FIT_CLEARANCE`, which is where the
     * lid outline already sits inside the nominal socket grid. The ring is a
     * knife edge there and gains width going down, so the lip tops out flush
     * with the lands rather than below them.
     */
    const LIP_EDGE_Z = LID_STACK_GRID_HEIGHT_MM;

    /** Count vertices matching a predicate. Locates the pocket itself, which
     *  the bounding box can't: that only ever sees the slab. */
    function verticesNear(
      vertices: ArrayLike<number>,
      match: (x: number, y: number, z: number) => boolean
    ): number {
      let count = 0;
      for (let i = 0; i < vertices.length; i += 3) {
        if (match(vertices[i], vertices[i + 1], vertices[i + 2])) count++;
      }
      return count;
    }

    /** Leftmost point of the lip's knife edge. */
    function lipEdgeMinX(vertices: ArrayLike<number>): number {
      return xRangeAtZ(vertices, LIP_EDGE_Z).minX;
    }

    it('drops the interior grid but keeps the lid Z extent and footprint', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const grid = generateLid(makeParams({ stackableTop: true }, DIMS));
      const lipOnly = generateLid(makeParams({ stackableTop: true, stackLipOnly: true }, DIMS));
      expect(grid).not.toBeNull();
      expect(lipOnly).not.toBeNull();
      assertStructurallyValid(lipOnly!, '3x2 lip-only lid');

      // One pocket instead of six — strictly less geometry on the top face.
      expect(lipOnly!.triangleCount).toBeLessThan(grid!.triangleCount);

      const g = boundingBox(grid!.vertices);
      const l = boundingBox(lipOnly!.vertices);
      expect(l.minZ).toBeCloseTo(g.minZ, 3);
      expect(l.maxX - l.minX).toBeCloseTo(g.maxX - g.minX, 3);
      expect(l.maxY - l.minY).toBeCloseTo(g.maxY - g.minY, 3);

      // Both top out at the grid's height: lip-only is the SAME pocket grid
      // with its interior dividers dropped, so its ring is the perimeter of
      // that grid and ends where the lands do. The triangle-count assertion
      // above is what distinguishes the two, not the height.
      expect(g.maxZ).toBeCloseTo(LID_STACK_GRID_HEIGHT_MM, 3);
      expect(l.maxZ).toBeCloseTo(LIP_EDGE_Z, 3);
    });

    it('changes nothing at 1x1, where the grid is already a single pocket', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const one = { width: 1, depth: 1, height: 2 } as const;
      const grid = generateLid(makeParams({ stackableTop: true }, one));
      const lipOnly = generateLid(makeParams({ stackableTop: true, stackLipOnly: true }, one));
      expect(grid).not.toBeNull();
      expect(lipOnly).not.toBeNull();
      // Same shape within float noise: at 1×1 the per-cell path cuts a single
      // pocket on the nominal grid and `stackLipOnly` cuts one footprint-wide
      // pocket on the same grid — same footprint, same top height.
      const g = boundingBox(grid!.vertices);
      const l = boundingBox(lipOnly!.vertices);
      expect(l.minX).toBeCloseTo(g.minX, 1);
      expect(l.maxX).toBeCloseTo(g.maxX, 1);
      expect(l.minY).toBeCloseTo(g.minY, 1);
      expect(l.maxY).toBeCloseTo(g.maxY, 1);
      expect(l.maxZ).toBeCloseTo(g.maxZ, 0);
      expect(meshVolume(lipOnly!)).toBeCloseTo(meshVolume(grid!), 2);
    });

    it('follows the polygon outline on a cellMask lid', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const lipOnly = generateLid(
        makeParams(
          { stackableTop: true, stackLipOnly: true },
          { width: 3, depth: 3, height: 3, cellMask: L_SHAPE_MASK }
        )
      );
      expect(lipOnly).not.toBeNull();
      assertStructurallyValid(lipOnly!, 'L-shape lip-only lid');

      // The mask removes the bottom-right 1u cell, so the polygon turns a
      // concave corner at (+21, -21) and runs a vertical edge down from it.
      // The lip has to follow that inner edge, not just the bounding box —
      // a plain rounded-rect cutter would leave the concave edges lipless
      // while still passing every bbox check.
      const unit = DEFAULT_BIN_PARAMS.gridUnitMm;
      const concaveEdgeX = unit / 2 - LID_FIT_CLEARANCE; // slab face at x=+20.75
      const onConcaveEdge = verticesNear(
        lipOnly!.vertices,
        (x, y, z) =>
          Math.abs(z - LIP_EDGE_Z) < 0.05 && Math.abs(x - concaveEdgeX) < 0.2 && y < -unit / 2
      );
      expect(onConcaveEdge).toBeGreaterThan(0);

      // And nothing at all intrudes into the removed cell.
      const inRemovedCell = verticesNear(
        lipOnly!.vertices,
        (x, y) => x > unit / 2 + 1 && y < -unit / 2 - 1
      );
      expect(inRemovedCell).toBe(0);
    });

    it('keeps the lip on the socket grid under asymmetric overhang', async () => {
      // The slab follows the lid's overhang-shifted perimeter, but the pocket
      // must stay on the nominal socket grid — that's what an upper bin's feet
      // sit on. Cutting it from the shifted perimeter would drag the lip
      // sideways with the overhang and the bin would no longer seat.
      const { generateLid } = await import('./lidOrchestrator');
      const plain = generateLid(makeParams({ stackableTop: true, stackLipOnly: true }, DIMS));
      const shifted = generateLid(
        makeParams(
          { stackableTop: true, stackLipOnly: true },
          { ...DIMS, overhang: { left: 0, right: 8, front: 0, back: 0 } }
        )
      );
      expect(plain).not.toBeNull();
      expect(shifted).not.toBeNull();
      assertStructurallyValid(shifted!, 'overhang lip-only lid');

      // Overhang grows the perimeter on +X only, so the -X lip is untouched.
      // A perimeter-anchored pocket would have moved with it, pushing the -X
      // knife edge inboard (and off LIP_EDGE_Z entirely) — probe the edge rather
      // than the bounding box, which only sees the slab.
      const plainEdge = lipEdgeMinX(plain!.vertices);
      expect(plainEdge).toBeLessThan(Infinity); // else the compare below is Infinity === Infinity
      expect(lipEdgeMinX(shifted!.vertices)).toBeCloseTo(plainEdge, 2);

      // The +X strip beyond the socket grid is never reached by the pocket, so
      // it stays a full-height ledge — same as the per-cell path does today.
      expect(boundingBox(shifted!.vertices).maxZ).toBeCloseTo(LID_STACK_GRID_HEIGHT_MM, 3);
    });

    it('spans a fractional footprint as one pocket', async () => {
      // The per-cell path decomposes 2.5u into 1u + 1u + 0.5u sub-cells;
      // lip-only skips `forEachCell` entirely, so the half-unit edge must
      // still come out as plain footprint rather than a dropped cell.
      const { generateLid } = await import('./lidOrchestrator');
      const params = makeParams(
        { stackableTop: true, stackLipOnly: true },
        { width: 2.5, depth: 2, height: 3 }
      );
      const lipOnly = generateLid(params);
      expect(lipOnly).not.toBeNull();
      assertStructurallyValid(lipOnly!, '2.5x2 lip-only lid');
      const bb = boundingBox(lipOnly!.vertices);
      expect(bb.maxX - bb.minX).toBeCloseTo(2.5 * params.gridUnitMm - 0.5, 1);
      expect(bb.maxZ).toBeCloseTo(LIP_EDGE_Z, 3);
    });

    it('splits off as a valid glue-on plate', async () => {
      const { generateStackPlate } = await import('./lidOrchestrator');
      const plate = generateStackPlate(
        makeParams({ stackableTop: true, stackLipOnly: true, separateStackPlate: true }, DIMS)
      );
      expect(plate).not.toBeNull();
      assertStructurallyValid(plate!, '3x2 lip-only baseplate');
      const bb = boundingBox(plate!.vertices);
      expect(bb.minZ).toBeGreaterThan(-0.5);
      // Pinned exactly, not as a range: the plate is only as tall as the grid,
      // so a loose bound would accept a slab that never got its pocket cut.
      expect(bb.maxZ).toBeCloseTo(LIP_EDGE_Z, 3);
    });

    it('leaves the top flat when the stack top is off', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      // A persisted flag with no stackable top — reachable, and must be inert.
      const flat = generateLid(makeParams({ stackableTop: false, stackLipOnly: true }, DIMS));
      const plain = generateLid(makeParams({ stackableTop: false }, DIMS));
      expect(flat).not.toBeNull();
      expect(plain).not.toBeNull();
      expect(flat!.triangleCount).toBe(plain!.triangleCount);
    });
  });

  describe('flat stack-grid top (#4234)', () => {
    // Highest solid top at (x,y) within the stack-grid slab band.
    const crestZ = (
      mesh: { vertices: Float32Array; indices: Uint32Array },
      x: number,
      y: number
    ) => {
      let top = -Infinity;
      for (const [lo, hi] of verticalSolidSpans(mesh as never, x, y)) {
        if (hi <= 5.05 && hi > 0.01 && hi > top && lo < hi) top = hi;
      }
      return top;
    };
    // Max crest in a ±0.3mm box — tight enough that it cannot reach a neighbouring
    // divider (21mm away) or the perimeter, so a flush reading is the target's own,
    // yet wide enough to tolerate float noise on the exact line position.
    const crestNear = (
      mesh: { vertices: Float32Array; indices: Uint32Array },
      x: number,
      y: number
    ) => {
      let m = -Infinity;
      for (let dx = -0.3; dx <= 0.3; dx += 0.15)
        for (let dy = -0.3; dy <= 0.3; dy += 0.15) m = Math.max(m, crestZ(mesh, x + dx, y + dy));
      return m;
    };
    // Near-zero-area triangles are the sliver signature the dropped pocket growth
    // used to fight; the land inset must keep them away on its own.
    const sliverCount = (mesh: { vertices: Float32Array; indices: Uint32Array }) => {
      const { vertices, indices } = mesh;
      let n = 0;
      for (let i = 0; i < indices.length; i += 3) {
        const a = triangleArea(vertices, indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3);
        if (a > 0 && a < 0.02) n++;
      }
      return n;
    };

    it('interior dividers, crossings and T-junctions all top out flush at the grid height', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      // 3×3: pitch-42 grid, interior divider lines at x,y = ±21, interior
      // crossings at (±21, ±21), slab edge at 3·42/2 − LID_FIT_CLEARANCE = 62.75.
      // Dividers (mid-run), crossings and edge T-junctions must all read one
      // height, and that height must be the grid's — a genuinely flat top.
      const mesh = generateLid(
        makeParams({ stackableTop: true }, { width: 3, depth: 3, height: 3 })
      );
      expect(mesh).not.toBeNull();
      assertStructurallyValid(mesh!, '3x3 stackable lid');

      for (const [x, y] of [
        [21, 0], // divider mid-run (X)
        [0, 21], // divider mid-run (Y)
        [21, 21], // interior crossing
        [21, -21],
        [-21, 21],
        [-21, -21],
        [21, 62], // T-junction: X divider into +Y edge
        [-21, 62],
        [62, 21], // T-junction: Y divider into +X edge
        [62, -21],
      ] as const) {
        expect(crestNear(mesh!, x, y)).toBeCloseTo(LID_STACK_GRID_HEIGHT_MM, 1);
      }
      // The whole top's high-water mark is exactly the grid height.
      expect(boundingBox(mesh!.vertices).maxZ).toBeCloseTo(LID_STACK_GRID_HEIGHT_MM, 3);
    });

    it('keeps the flush top on a half-grid off the integer pitch', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      // 2.5×2.5, half cell at the end: forEachCell splits each axis into
      // 1u + 1u + 0.5u, so the interior crossings land off the integer pitch —
      // the path the 3×3 case never exercises.
      const mesh = generateLid(
        makeParams(
          { stackableTop: true },
          { width: 2.5, depth: 2.5, height: 3, fractionalEdgeX: 'end', fractionalEdgeY: 'end' }
        )
      );
      expect(mesh).not.toBeNull();
      assertStructurallyValid(mesh!, '2.5x2.5 stackable lid');
      expect(boundingBox(mesh!.vertices).maxZ).toBeCloseTo(LID_STACK_GRID_HEIGHT_MM, 3);

      // Sub-cell edges at pitch 42, centred: -52.5, -10.5, 31.5, 52.5 → interior
      // lines at -10.5 and 31.5. Divider mid-run and every crossing are flush.
      expect(crestNear(mesh!, -10.5, 10.5)).toBeCloseTo(LID_STACK_GRID_HEIGHT_MM, 1);
      for (const [x, y] of [
        [-10.5, -10.5],
        [-10.5, 31.5],
        [31.5, -10.5],
        [31.5, 31.5],
      ] as const) {
        expect(crestNear(mesh!, x, y)).toBeCloseTo(LID_STACK_GRID_HEIGHT_MM, 1);
      }
    });

    it('leaves no sliver triangles and a genuine hole per pocket (probe discriminates)', async () => {
      // The standalone plate is only the grid, so this isolates its geometry.
      // Dropping the pocket growth removed the sliver fix, so the land must keep
      // slivers away on its own; and the crest probe must distinguish a solid land
      // from an open pocket, or the flush assertions above would prove nothing.
      const { generateStackPlate } = await import('./lidOrchestrator');
      const plate = generateStackPlate(
        makeParams(
          { stackableTop: true, separateStackPlate: true },
          { width: 3, depth: 3, height: 3 }
        )
      );
      expect(plate).not.toBeNull();
      expect(sliverCount(plate!)).toBe(0);
      // The centre cell (0,0) is an open pocket: the probe finds no top there,
      // where a divider or crossing reads the grid height.
      expect(crestZ(plate!, 0, 0)).toBe(-Infinity);
      expect(crestNear(plate!, 21, 0)).toBeCloseTo(LID_STACK_GRID_HEIGHT_MM, 1);
    });
  });

  describe('separate stack-grid baseplate', () => {
    it('generateStackPlate returns null unless the lid opts in', async () => {
      const { generateStackPlate } = await import('./lidOrchestrator');
      // Lid disabled entirely.
      expect(generateStackPlate(DEFAULT_BIN_PARAMS)).toBeNull();
      // Stackable top on but not split → grid stays fused, no standalone plate.
      expect(
        generateStackPlate(
          makeParams({ stackableTop: true, separateStackPlate: false }, { width: 2, depth: 2 })
        )
      ).toBeNull();
      // separateStackPlate on but no stackable top → nothing to split.
      expect(
        generateStackPlate(
          makeParams({ stackableTop: false, separateStackPlate: true }, { width: 2, depth: 2 })
        )
      ).toBeNull();
    });

    it('produces a valid, print-ready slab when opted in', async () => {
      const { generateStackPlate } = await import('./lidOrchestrator');
      const plate = generateStackPlate(
        makeParams(
          { stackableTop: true, separateStackPlate: true },
          { width: 2, depth: 2, height: 3 }
        )
      );
      expect(plate).not.toBeNull();
      assertStructurallyValid(plate!, '2x2 separate baseplate');
      const bb = boundingBox(plate!.vertices);
      // Built glue-face down: flat bottom at Z≈0, slab ~LID_STACK_GRID_HEIGHT_MM tall,
      // pockets opening upward — already its ideal print orientation.
      expect(bb.minZ).toBeGreaterThan(-0.5);
      expect(bb.minZ).toBeLessThan(0.5);
      expect(bb.maxZ).toBeGreaterThan(4);
      expect(bb.maxZ).toBeLessThan(6);
    });

    it('slab footprint matches the bin (flush glue edges)', async () => {
      const { generateStackPlate } = await import('./lidOrchestrator');
      const params = makeParams(
        { stackableTop: true, separateStackPlate: true },
        { width: 3, depth: 2, height: 3 }
      );
      const plate = generateStackPlate(params);
      expect(plate).not.toBeNull();
      const bb = boundingBox(plate!.vertices);
      const expectedW = params.width * params.gridUnitMm;
      const expectedD = params.depth * params.gridUnitMm;
      expect(Math.abs(bb.maxX - bb.minX - expectedW)).toBeLessThan(2);
      expect(Math.abs(bb.maxY - bb.minY - expectedD)).toBeLessThan(2);
    });

    it('removes the grid from the lid when the baseplate is split off', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const base = { width: 2, depth: 2, height: 3 };
      const fused = generateLid(
        makeParams({ stackableTop: true, separateStackPlate: false }, base)
      );
      const split = generateLid(makeParams({ stackableTop: true, separateStackPlate: true }, base));
      const noGrid = generateLid(makeParams({ stackableTop: false }, base));
      expect(fused).not.toBeNull();
      expect(split).not.toBeNull();
      expect(noGrid).not.toBeNull();
      // Splitting the grid off leaves a flat-topped lid — its Z extent drops
      // back to the grid-less lid, well below the fused (grid-on-top) lid.
      const fusedBB = boundingBox(fused!.vertices);
      const splitBB = boundingBox(split!.vertices);
      const noGridBB = boundingBox(noGrid!.vertices);
      expect(splitBB.maxZ).toBeLessThan(fusedBB.maxZ);
      expect(splitBB.maxZ).toBeCloseTo(noGridBB.maxZ, 1);
    });
  });

  it('magnet holes add cuts (mesh changes meaningfully)', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    // Pockets only exist atop a stack grid, so both sides need `stackableTop`
    // — without it `magnetHoles` is gated off and the two lids are identical.
    const without = generateLid(
      makeParams({ stackableTop: true, magnetHoles: false }, { width: 2, depth: 2, height: 3 })
    );
    const withMagnets = generateLid(
      makeParams({ stackableTop: true, magnetHoles: true }, { width: 2, depth: 2, height: 3 })
    );
    expect(without).not.toBeNull();
    expect(withMagnets).not.toBeNull();
    // Mesh should be different (magnets add face groups)
    expect(withMagnets!.triangleCount).not.toBe(without!.triangleCount);
  });

  it('cuts lid magnets on a non-square grid at the correct cell centers', async () => {
    // Regression: lidMagnets positioned magnet cells with the X pitch on both
    // axes, so on a non-square grid the holes landed at 42mm Y spacing on a
    // shallower lid — off the cells entirely (few/no cuts). With the per-axis
    // pitch, a realistic non-square grid (42x36) cuts the full magnet pattern.
    const { generateLid } = await import('./lidOrchestrator');
    const nsBase = { width: 2, depth: 2, height: 3, gridUnitMmY: 36 };
    const without = generateLid(makeParams({ stackableTop: true, magnetHoles: false }, nsBase));
    const withMagnets = generateLid(makeParams({ stackableTop: true, magnetHoles: true }, nsBase));
    expect(without).not.toBeNull();
    expect(withMagnets).not.toBeNull();
    assertStructurallyValid(withMagnets!, 'non-square lid + magnets');
    // The magnet pattern must add a meaningful number of triangles — a
    // mis-positioned pattern (pre-fix) added far fewer or none.
    expect(withMagnets!.triangleCount - without!.triangleCount).toBeGreaterThan(1500);
  });

  it('a square-Y non-square grid (gridUnitMmY === gridUnitMm) matches the square lid', async () => {
    // Guards the pitch plumbing: setting gridUnitMmY equal to the X pitch must
    // reproduce the square lid exactly (no drift from the anisotropic path).
    const { generateLid } = await import('./lidOrchestrator');
    const square = generateLid(
      makeParams({ stackableTop: true, magnetHoles: true }, { width: 2, depth: 2, height: 3 })
    );
    const explicitY = generateLid(
      makeParams(
        { stackableTop: true, magnetHoles: true },
        { width: 2, depth: 2, height: 3, gridUnitMmY: 42 }
      )
    );
    expect(square).not.toBeNull();
    expect(explicitY).not.toBeNull();
    // The anisotropic path runs different code; a matching triangle count alone
    // wouldn't catch NaN vertices or mismatched normals, so validate structure too.
    assertStructurallyValid(explicitY!, 'square-Y non-square lid');
    expect(explicitY!.triangleCount).toBe(square!.triangleCount);
  });

  it('exports STL for stackable lid with magnet holes (regression #1655)', async () => {
    // Stackable top + magnet holes used to fuse the slab BEFORE cutting
    // magnet pockets, leaving each cylinder's coplanar-margin overshoot
    // hanging inside the pocket cavity (a void inside the body's bounding
    // volume). OCCT/WASM builds varied on whether they could trim that
    // configuration cleanly — Firefox succeeded, some Chrome builds failed
    // with STL_EXPORT_FAILED. Now the magnet cut runs against the
    // floor-only body so the overshoot lands in empty space above the
    // body, which is a topologically simpler through-cut.
    const { exportLid } = await import('./lidOrchestrator');
    const result = await exportLid(
      makeParams(
        { stackableTop: true, magnetHoles: true },
        {
          width: 2,
          depth: 1,
          height: 4,
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet' },
        }
      ),
      'stl'
    );
    expect(result).not.toBeNull();
    expect(result!.data.byteLength).toBeGreaterThan(0);
  }, 60_000);

  it('builds a valid mesh for half-bin width (2.5×2) with magnets', async () => {
    // Regression: prior to the forEachCell-based magnet iteration, the
    // hole loop ran `for (cx = 0; cx < cellsX; cx++)` over a fractional
    // `cellsX = 2.5`, placing the trailing-cell magnets OUTSIDE the lid
    // footprint. cutAll silently drops cutters that miss the body, so the
    // bug was invisible to a structural check — but the lid's magnet
    // pattern was asymmetric and didn't mate with the bin's base sockets.
    // Today the lid uses `forEachCell` and skips non-1u cells, matching
    // the bin's base-socket convention.
    const { generateLid } = await import('./lidOrchestrator');
    const result = generateLid(
      makeParams({ magnetHoles: true }, { width: 2.5, depth: 2, height: 3 })
    );
    expect(result).not.toBeNull();
    assertStructurallyValid(result!, '2.5×2 lid');
  });

  describe('fractional foot edge — magnet hole alignment', () => {
    // A 2.5×1 lid floor is X-symmetric apart from the magnet holes, which only
    // cut the full (1u) cells. So the side the holes cluster on is a proxy for
    // where the bin's half foot sits: 'end' (½ sliver on +X) puts the full
    // cells — and their magnets — on −X; 'start' mirrors that. Counting mesh
    // vertices either side of X=0 gives an integer bias that flips with the
    // edge, proving cutMagnetHoles honours fractionalEdge end-to-end (and thus
    // the lid magnets stay mated with the bin's base sockets, GH).
    const vertexBiasX = (vertices: ArrayLike<number>): number => {
      let left = 0;
      let right = 0;
      for (let i = 0; i < vertices.length; i += 3) {
        if (vertices[i] < -1e-6) left++;
        else if (vertices[i] > 1e-6) right++;
      }
      return left - right;
    };

    it('shifts magnet holes to the opposite side when the edge flips', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const lid = (edge: 'start' | 'end') =>
        generateLid(
          makeParams(
            { magnetHoles: true, stackableTop: true },
            { width: 2.5, depth: 1, height: 3, fractionalEdgeX: edge }
          )
        );
      const end = lid('end');
      const start = lid('start');
      expect(end).not.toBeNull();
      expect(start).not.toBeNull();
      assertStructurallyValid(end!, '2.5×1 lid (edge=end)');
      assertStructurallyValid(start!, '2.5×1 lid (edge=start)');

      // 'end' → full cells (with magnets) on −X ⇒ left-biased; 'start' mirrors.
      expect(vertexBiasX(end!.vertices)).toBeGreaterThan(0);
      expect(vertexBiasX(start!.vertices)).toBeLessThan(0);
    });

    it('leaves whole-unit lids identical regardless of the edge setting', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const lid = (edge: 'start' | 'end') =>
        generateLid(
          makeParams(
            { magnetHoles: true, stackableTop: true },
            { width: 2, depth: 1, height: 3, fractionalEdgeX: edge }
          )
        );
      const end = lid('end');
      const start = lid('start');
      expect(end).not.toBeNull();
      expect(start).not.toBeNull();
      // No fractional cell ⇒ same decomposition ⇒ identical, symmetric mesh.
      expect(start!.triangleCount).toBe(end!.triangleCount);
      expect(vertexBiasX(end!.vertices)).toBe(0);
      expect(vertexBiasX(start!.vertices)).toBe(0);
    });
  });

  it('per-side click rails — disabling sides reduces the rail count monotonically', async () => {
    // Regression for the per-side rail refactor: each disabled side
    // should remove exactly one rail's worth of geometry. We don't need
    // exact triangle counts — just monotonic ordering: all-on > 3-on >
    // 2-on > 1-on > 0-on (friction-fit). At 0-on the rail-fuse step is
    // skipped entirely, so the mesh is the smallest of the set.
    const { generateLid } = await import('./lidOrchestrator');
    const allOn = generateLid(
      makeParams(
        { clickRails: { front: true, back: true, left: true, right: true } },
        { width: 3, depth: 2, height: 3 }
      )
    );
    const threeOn = generateLid(
      makeParams(
        { clickRails: { front: true, back: true, left: true, right: false } },
        { width: 3, depth: 2, height: 3 }
      )
    );
    const oneOn = generateLid(
      makeParams(
        { clickRails: { front: false, back: true, left: false, right: false } },
        { width: 3, depth: 2, height: 3 }
      )
    );
    const noneOn = generateLid(
      makeParams(
        { clickRails: { front: false, back: false, left: false, right: false } },
        { width: 3, depth: 2, height: 3 }
      )
    );
    expect(allOn).not.toBeNull();
    expect(threeOn).not.toBeNull();
    expect(oneOn).not.toBeNull();
    expect(noneOn).not.toBeNull();
    assertStructurallyValid(allOn!, 'all-on rails');
    assertStructurallyValid(threeOn!, '3-on rails');
    assertStructurallyValid(oneOn!, '1-on rails');
    assertStructurallyValid(noneOn!, 'no rails (friction-fit)');
    // Each rail adds geometry; fewer rails ⇒ fewer triangles.
    expect(allOn!.triangleCount).toBeGreaterThan(threeOn!.triangleCount);
    expect(threeOn!.triangleCount).toBeGreaterThan(oneOn!.triangleCount);
    expect(oneOn!.triangleCount).toBeGreaterThan(noneOn!.triangleCount);
  });

  it('label tabs auto-skip only the BACK rail (front + sides keep theirs)', async () => {
    // Regression for the omitFrontBackRails → disabledRails refactor:
    // the previous logic disabled BOTH front and back rails whenever
    // label tabs were enabled. The new behavior only disables back,
    // since label tabs sit on the back wall only.
    const { generateLid } = await import('./lidOrchestrator');
    const noLabel = generateLid(
      makeParams(
        { clickRails: { front: true, back: true, left: true, right: true } },
        { width: 3, depth: 2, height: 3 }
      )
    );
    const withLabel = generateLid(
      makeParams(
        { clickRails: { front: true, back: true, left: true, right: true } },
        {
          width: 3,
          depth: 2,
          height: 3,
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        }
      )
    );
    expect(noLabel).not.toBeNull();
    expect(withLabel).not.toBeNull();
    assertStructurallyValid(noLabel!, 'no label, all rails');
    assertStructurallyValid(withLabel!, 'with label, back rail skipped');
    // Skipping one rail (back) must reduce triangle count vs all-4.
    expect(withLabel!.triangleCount).toBeLessThan(noLabel!.triangleCount);
    // And the rail-skip should be EXACTLY one wall, not two — compare
    // against the previously-tested 3-on configuration which also has
    // three rails. Counts should be in the same ballpark (within 10%).
    const threeOn = generateLid(
      makeParams(
        { clickRails: { front: true, back: true, left: true, right: false } },
        { width: 3, depth: 2, height: 3 }
      )
    );
    expect(threeOn).not.toBeNull();
    const ratio = withLabel!.triangleCount / threeOn!.triangleCount;
    expect(ratio).toBeGreaterThan(0.9);
    expect(ratio).toBeLessThan(1.1);
  });

  describe('polygon (cellMask) lids', () => {
    it('produces a valid mesh for a 3×3 L-shape lid', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(
        makeParams({}, { width: 3, depth: 3, height: 3, cellMask: L_SHAPE_MASK })
      );
      expect(result).not.toBeNull();
      assertStructurallyValid(result!, 'L-shape lid');
    });

    it('produces a valid mesh for a 3×3 U-shape lid', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(
        makeParams({}, { width: 3, depth: 3, height: 3, cellMask: U_SHAPE_MASK })
      );
      expect(result).not.toBeNull();
      assertStructurallyValid(result!, 'U-shape lid');
    });

    it('L-shape lid footprint follows the polygon (not bounding rect)', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const rect = generateLid(makeParams({}, { width: 3, depth: 3, height: 3 }));
      const lShape = generateLid(
        makeParams({}, { width: 3, depth: 3, height: 3, cellMask: L_SHAPE_MASK })
      );
      expect(rect).not.toBeNull();
      expect(lShape).not.toBeNull();
      // L-shape has less material than 3×3 rectangle → fewer triangles or
      // (more likely) a different mesh entirely. Either way, NOT identical.
      expect(lShape!.triangleCount).not.toBe(rect!.triangleCount);
    });

    it('L-shape lid stays within the 3×3 bounding box', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(
        makeParams({}, { width: 3, depth: 3, height: 3, cellMask: L_SHAPE_MASK })
      );
      expect(result).not.toBeNull();
      const bb = boundingBox(result!.vertices);
      const expected = 3 * DEFAULT_BIN_PARAMS.gridUnitMm;
      expect(bb.maxX - bb.minX).toBeLessThanOrEqual(expected + 0.01);
      expect(bb.maxY - bb.minY).toBeLessThanOrEqual(expected + 0.01);
    });

    it('lid mesh exposes face groups for downstream rendering', async () => {
      // We populate face-group provenance via collectOrigins (LID_BODY,
      // LID_RAIL) so consumers have face-level structure even though brepjs
      // currently collapses fresh-shape origins to 0 (last-writer-wins).
      // The hover-glow path renders whole-mesh emissive instead of relying
      // on per-face tags — see LidMesh.tsx.
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(makeParams({}, { width: 2, depth: 2, height: 3 }));
      expect(result).not.toBeNull();
      expect(result!.faceGroups).toBeDefined();
      expect(result!.faceGroups!.length).toBeGreaterThan(0);
    });

    it('polygon lid magnet holes only cut filled cells', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      // Bin with magnets enabled on the lid. L-shape has 8 filled cells
      // (out of 9), so 8 sets of 4 magnets = 32 holes vs 36 for a 3×3.
      const lShape = generateLid(
        makeParams({ magnetHoles: true }, { width: 3, depth: 3, height: 3, cellMask: L_SHAPE_MASK })
      );
      const rect = generateLid(
        makeParams({ magnetHoles: true }, { width: 3, depth: 3, height: 3 })
      );
      expect(lShape).not.toBeNull();
      expect(rect).not.toBeNull();
      // Different magnet counts → different mesh
      expect(lShape!.triangleCount).not.toBe(rect!.triangleCount);
    });
  });

  describe('overhang', () => {
    it('grows the lid footprint to match an overhang-expanded bin body', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const base = generateLid(makeParams({}, { width: 2, depth: 2, height: 3 }));
      const expanded = generateLid(
        makeParams(
          {},
          {
            width: 2,
            depth: 2,
            height: 3,
            overhang: { left: 5, right: 5, front: 4, back: 4 },
          }
        )
      );
      expect(base).not.toBeNull();
      expect(expanded).not.toBeNull();
      assertStructurallyValid(expanded!, 'overhang lid');
      const baseBB = boundingBox(base!.vertices);
      const expBB = boundingBox(expanded!.vertices);
      // Footprint grows by left+right (=10mm) in width and front+back (=8mm)
      // in depth, within tessellation tolerance.
      const widthDelta = expBB.maxX - expBB.minX - (baseBB.maxX - baseBB.minX);
      const depthDelta = expBB.maxY - expBB.minY - (baseBB.maxY - baseBB.minY);
      expect(widthDelta).toBeGreaterThan(9);
      expect(widthDelta).toBeLessThan(11);
      expect(depthDelta).toBeGreaterThan(7);
      expect(depthDelta).toBeLessThan(9);
    });

    it('shifts the lid perimeter for asymmetric overhang (heavier side reaches further)', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const base = generateLid(makeParams({}, { width: 2, depth: 2, height: 3 }));
      const rightHeavy = generateLid(
        makeParams(
          {},
          {
            width: 2,
            depth: 2,
            height: 3,
            overhang: { left: 0, right: 8, front: 0, back: 0 },
          }
        )
      );
      expect(base).not.toBeNull();
      expect(rightHeavy).not.toBeNull();
      assertStructurallyValid(rightHeavy!, 'asymmetric overhang lid');
      const baseBB = boundingBox(base!.vertices);
      const rhBB = boundingBox(rightHeavy!.vertices);
      // All 8mm of growth is on +X (right side); the left edge barely moves —
      // the perimeter is grown by 8 and re-centered by +4, so -X is unchanged.
      expect(rhBB.maxX - baseBB.maxX).toBeGreaterThan(7);
      expect(Math.abs(rhBB.minX - baseBB.minX)).toBeLessThan(1);
    });

    it('ignores overhang for polygon (cellMask) lids — matches the box builder', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const noOverhang = generateLid(
        makeParams({}, { width: 3, depth: 3, height: 3, cellMask: L_SHAPE_MASK })
      );
      const withOverhang = generateLid(
        makeParams(
          {},
          {
            width: 3,
            depth: 3,
            height: 3,
            cellMask: L_SHAPE_MASK,
            overhang: { left: 5, right: 5, front: 5, back: 5 },
          }
        )
      );
      expect(noOverhang).not.toBeNull();
      expect(withOverhang).not.toBeNull();
      // Polygon bins suppress overhang in boxBuilder; the lid mirrors that, so
      // the two meshes are identical. triangleCount alone is a coarse proxy
      // (distinct geometry can tessellate to the same count), so also assert
      // the bounding boxes match — a stray overhang shift/scale would move an
      // edge here.
      expect(withOverhang!.triangleCount).toBe(noOverhang!.triangleCount);
      const a = boundingBox(noOverhang!.vertices);
      const b = boundingBox(withOverhang!.vertices);
      expect(Math.abs(b.minX - a.minX)).toBeLessThan(0.01);
      expect(Math.abs(b.maxX - a.maxX)).toBeLessThan(0.01);
      expect(Math.abs(b.minY - a.minY)).toBeLessThan(0.01);
      expect(Math.abs(b.maxY - a.maxY)).toBeLessThan(0.01);
    });
  });

  describe('STEP combined export (lid-only path)', () => {
    // Before the lid PR, the STEP combined-export branch was only reached
    // when dividers existed; a lid-enabled bin with no dividers now also
    // hits it. This test exercises the buildLid → translate → compound →
    // exportSTEP sequence end-to-end so the new branch has scenario
    // coverage and any boolean/compound failure surfaces in CI.
    it('builds a non-empty STEP buffer for bin + lid (no dividers)', async () => {
      const { compound, exportSTEP, translate, unwrap } = await import('brepjs');
      const { buildLid } = await import('./lidBuilder');
      const { lidAnchorZ } = await import('./lidConstants');
      const { generateBin } = await import('./binOrchestrator');
      const { getLastSolid, clearAllCaches } = await import('./shapeCache');
      const { LID_FIT_CLEARANCE } = await import('@/shared/types/bin');

      clearAllCaches();
      const params = makeParams(
        // Standard 2×2 bin, lid enabled, no dividers (default style is
        // 'standard', not 'slotted'). This is the exact configuration that
        // didn't have a STEP path before the lid PR.
        { enabled: true },
        { width: 2, depth: 2, height: 3 }
      );
      generateBin(params, undefined, true);
      const binSolid = getLastSolid();
      expect(binSolid).not.toBeNull();

      const totalHeight = params.height * params.heightUnitMm;
      const fitClearance = LID_FIT_CLEARANCE;
      const lidZ = totalHeight - lidAnchorZ(params.heightUnitMm, fitClearance);

      const lidSolid = buildLid(params);
      try {
        const positioned = translate(lidSolid, [0, 0, lidZ]);
        lidSolid.delete();
        const assembly = compound([binSolid!, positioned]);
        const blob = unwrap(exportSTEP(assembly));
        const buffer = await blob.arrayBuffer();
        // Sanity: a STEP file with a real assembly is at minimum a few KB.
        expect(buffer.byteLength).toBeGreaterThan(1024);
        positioned.delete();
      } catch (err) {
        // Defensive cleanup if anything between buildLid and the final
        // delete throws — mirrors the try/finally in handleExportCombined.
        lidSolid.delete();
        throw err;
      }
    }, 60_000);
  });

  describe('extended lid coverage', () => {
    it('builds a valid lid for a 1.5×1.5 half-bin', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(makeParams({}, { width: 1.5, depth: 1.5, height: 3 }));
      expect(result).not.toBeNull();
      assertStructurallyValid(result!, '1.5x1.5 lid');
    });

    it('builds a valid lid for a tall (height 10) bin', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(makeParams({}, { width: 2, depth: 2, height: 10 }));
      expect(result).not.toBeNull();
      assertStructurallyValid(result!, 'tall lid');
      // Lid Z thickness is bin-height-independent — the lid mesh is the
      // same vertical extent whether the bin is 3U or 10U.
      const bb = boundingBox(result!.vertices);
      expect(bb.maxZ - bb.minZ).toBeGreaterThan(4);
      expect(bb.maxZ - bb.minZ).toBeLessThan(DEFAULT_BIN_PARAMS.heightUnitMm * 2);
    });

    it('builds a valid lid for a custom heightUnitMm (10mm)', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(
        makeParams({}, { width: 2, depth: 2, height: 3, heightUnitMm: 10 })
      );
      expect(result).not.toBeNull();
      assertStructurallyValid(result!, 'custom heightUnitMm lid');
    });

    it('builds a valid lid for an L-shape polygon + magnet holes', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(
        makeParams({ magnetHoles: true }, { width: 3, depth: 3, height: 3, cellMask: L_SHAPE_MASK })
      );
      expect(result).not.toBeNull();
      assertStructurallyValid(result!, 'L+magnet lid');
    });

    it('builds a valid lid for a U-shape polygon', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(
        makeParams({}, { width: 3, depth: 3, height: 3, cellMask: U_SHAPE_MASK })
      );
      expect(result).not.toBeNull();
      assertStructurallyValid(result!, 'U-shape lid');
    });

    it('builds a valid lid for a slotted bin (lid is independent of bin style)', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(
        makeParams({}, { width: 2, depth: 2, height: 4, style: 'slotted' })
      );
      expect(result).not.toBeNull();
      assertStructurallyValid(result!, 'slotted-bin lid');
    });

    it('builds a valid lid with thick walls (2.4mm) — lip clearance check', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(
        makeParams({}, { width: 2, depth: 2, height: 3, wallThickness: 2.4 })
      );
      expect(result).not.toBeNull();
      assertStructurallyValid(result!, 'thick-wall lid');
    });

    it('builds a valid lid with only-front click rail enabled', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(
        makeParams(
          { clickRails: { front: true, back: false, left: false, right: false } },
          { width: 2, depth: 2, height: 3 }
        )
      );
      expect(result).not.toBeNull();
      assertStructurallyValid(result!, 'front-only-rail lid');
    });

    it('lid mesh is deterministic: identical inputs produce the same triangle count', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const a = generateLid(makeParams({}, { width: 2, depth: 2, height: 3 }));
      const b = generateLid(makeParams({}, { width: 2, depth: 2, height: 3 }));
      expect(a).not.toBeNull();
      expect(b).not.toBeNull();
      expect(a!.triangleCount).toBe(b!.triangleCount);
    });
  });

  describe('lid text (#2695)', () => {
    // Text builds require fonts in the brepjs registry — without them
    // buildTextSolid returns null and the lid silently ships textless,
    // which is exactly the failure mode these tests must not mask.
    beforeAll(async () => {
      const { readFileSync } = await import('fs');
      const { resolve } = await import('path');
      const { loadFont, isErr } = await import('brepjs');
      for (const [file, family] of [
        ['AtkinsonHyperlegible-Regular.ttf', 'atkinson'],
        // through-cut auto-swaps to the stencil font (resolveEffectiveFont).
        ['AllertaStencil-Regular.ttf', 'allerta-stencil'],
      ] as const) {
        const buf = readFileSync(resolve(__dirname, `../../../../shared/fonts/assets/${file}`));
        const result = await loadFont(
          buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
          family
        );
        if (isErr(result)) throw new Error(`Font load failed: ${result.error.message}`);
      }
    }, 30_000);

    const BASE = { width: 2, depth: 2, height: 3 } as const;

    describe('flat', () => {
      const FLAT = { ...DEFAULT_BIN_PARAMS.textDefaults, mode: 'flat' as const };
      const textZs = (m: {
        vertices: ArrayLike<number>;
        indices: ArrayLike<number>;
        faceGroups?: readonly { tag: number; start: number; count: number }[];
      }): number[] => {
        const zs: number[] = [];
        for (const g of m.faceGroups ?? []) {
          if (g.tag !== FeatureTag.TEXT) continue;
          for (let i = g.start; i < g.start + g.count; i++)
            zs.push(m.vertices[m.indices[i] * 3 + 2]);
        }
        return zs;
      };
      const caption = { lidText: 'ABC' };
      const element = {
        id: 't1',
        shape: 'text' as const,
        x: 20,
        y: 30,
        width: 30,
        depth: 12,
        cutDepth: 0,
        rotation: 0,
        cornerRadius: 0,
        label: 'AB',
        engraveLabel: true,
        groupId: null,
      };

      it.each([
        ['the plain top', {}, {}, { surfaceText: caption }],
        [
          'a tray floor',
          { tray: { enabled: true, depthMm: 4, wallMm: 2 } },
          {},
          { surfaceText: caption },
        ],
        [
          'a lip-only stack floor',
          { stackableTop: true, stackLipOnly: true },
          {},
          { surfaceText: caption },
        ],
        ['a text element', {}, { cutouts: [element] }, {}],
      ] as const)(
        'lays text flat on %s without changing the volume',
        async (_name, lid, withLid, withExtra) => {
          const { generateLid } = await import('./lidOrchestrator');
          const extra = { ...BASE, textDefaults: FLAT };
          const plain = generateLid(makeParams(lid, extra));
          const flat = generateLid(
            makeParams({ ...lid, ...withLid } as Partial<LidConfig>, { ...extra, ...withExtra })
          );
          expect(plain).not.toBeNull();
          expect(flat).not.toBeNull();
          if (!plain || !flat) return;
          assertStructurallyValid(flat, 'flat lid text');
          const zs = textZs(flat);
          expect(zs.length).toBeGreaterThan(0);
          expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(1e-3);
          const before = meshVolume(plain);
          expect(Math.abs(meshVolume(flat) - before)).toBeLessThan(before * 1e-5);
        }
      );
      it.each([
        [
          'the lid caption',
          {},
          { surfaceText: { lidText: 'WWWW', lidStyle: { anchor: 'center' } } },
        ],
        ['a lid text element', { cutouts: [{ ...element, x: 10, y: 25, width: 60 }] }, {}],
      ] as const)(
        'lets a lid hole cut through %s instead of refilling it',
        async (_name, lid, extra) => {
          const { generateLid } = await import('./lidOrchestrator');
          const hole = {
            id: 'h1',
            shape: 'rectangle' as const,
            x: 36,
            y: 5,
            width: 6,
            depth: 70,
            cutDepth: 5,
            rotation: 0,
            cornerRadius: 0,
            label: '',
            groupId: null,
          };
          const withHole = (more: Partial<LidConfig>) => ({
            ...more,
            cutouts: [hole, ...((more as { cutouts?: unknown[] }).cutouts ?? [])],
          });
          const base = { ...BASE, textDefaults: FLAT };
          const holed = generateLid(makeParams(withHole({}) as Partial<LidConfig>, base));
          const flat = generateLid(
            makeParams(withHole(lid as Partial<LidConfig>) as Partial<LidConfig>, {
              ...base,
              ...extra,
            })
          );
          expect(holed).not.toBeNull();
          expect(flat).not.toBeNull();
          if (!holed || !flat) return;
          expect(textZs(flat).length).toBeGreaterThan(0);
          const before = meshVolume(holed);
          expect(Math.abs(meshVolume(flat) - before)).toBeLessThan(before * 1e-5);
        }
      );

      it.each([
        [
          'caption',
          [],
          {
            surfaceText: {
              lidText: 'II',
              lidStyle: { anchor: 'center', sizeMode: 'fixed', fixedSize: 6 },
            },
          },
        ],
        ['text element', [{ ...element, x: 30, y: 35, width: 20, depth: 10, label: 'II' }], {}],
      ] as const)(
        'drops a flat %s that sits wholly over a hole, and the lid still builds',
        async (_name, text, extra) => {
          const { generateLid } = await import('./lidOrchestrator');
          const bigHole = {
            id: 'h1',
            shape: 'rectangle' as const,
            x: 15,
            y: 15,
            width: 50,
            depth: 50,
            cutDepth: 5,
            rotation: 0,
            cornerRadius: 0,
            label: '',
            groupId: null,
          };
          const base = { ...BASE, textDefaults: FLAT };
          const holed = generateLid(makeParams({ cutouts: [bigHole] }, base));
          const withText = generateLid(
            makeParams(
              { cutouts: [bigHole, ...text] },
              {
                ...base,
                ...extra,
              }
            )
          );
          expect(holed).not.toBeNull();
          expect(withText).not.toBeNull();
          if (!holed || !withText) return;
          expect(textZs(withText)).toHaveLength(0);
          expect(withText.triangleCount).toBe(holed.triangleCount);
        }
      );
    });

    it('engraved text changes the mesh without raising the top', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const plain = generateLid(makeParams({}, BASE));
      const engraved = generateLid(makeParams({}, { ...BASE, surfaceText: { lidText: 'ABC' } }));
      expect(plain).not.toBeNull();
      expect(engraved).not.toBeNull();
      assertStructurallyValid(engraved!, 'engraved lid text');
      expect(engraved!.triangleCount).not.toBe(plain!.triangleCount);
      // Engraving recesses into the floor — the outer bbox must not move.
      const a = boundingBox(plain!.vertices);
      const b = boundingBox(engraved!.vertices);
      expect(Math.abs(b.maxZ - a.maxZ)).toBeLessThan(0.01);
    });

    it('embossed text raises the top by the emboss depth', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const plain = generateLid(makeParams({}, BASE));
      const embossed = generateLid(
        makeParams({}, { ...BASE, surfaceText: { lidText: 'ABC', lidStyle: { mode: 'emboss' } } })
      );
      expect(plain).not.toBeNull();
      expect(embossed).not.toBeNull();
      assertStructurallyValid(embossed!, 'embossed lid text');
      // Default text depth is 0.4mm; raised glyphs extend the bbox upward.
      const delta = boundingBox(embossed!.vertices).maxZ - boundingBox(plain!.vertices).maxZ;
      expect(delta).toBeGreaterThan(0.3);
      expect(delta).toBeLessThan(0.5);
    });

    // Guards the cap-height datum at the lid level. Two runs in the same face at
    // the same size must share a CAP LINE and a BASELINE, so a descender hangs
    // below the baseline rather than pushing the whole run up to keep its own
    // ink box centred. Centring each run's ink instead (what this did before)
    // is what made `AB` and `Ay` sit at visibly different heights.
    it('shares a cap line and baseline between runs, letting descenders hang', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const plainTop = boundingBox(
        (generateLid(makeParams({}, BASE)) as NonNullable<ReturnType<typeof generateLid>>).vertices
      ).maxZ;

      const inkSpan = (text: string): { minY: number; maxY: number } => {
        const lid = generateLid(
          makeParams(
            {},
            {
              ...BASE,
              // Case pinned: the shipped default upper-cases, which would turn
              // the descender run into caps and quietly delete the thing under
              // test.
              surfaceText: { lidText: text, lidStyle: { mode: 'emboss', textCase: 'as-typed' } },
            }
          )
        );
        if (!lid) throw new Error(`expected a lid for "${text}"`);
        let minY = Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < lid.vertices.length; i += 3) {
          // Raised glyphs only: everything at or below the plain top is lid body.
          if (lid.vertices[i + 2] <= plainTop + 1e-3) continue;
          const y = lid.vertices[i + 1];
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        if (minY > maxY) throw new Error(`no raised glyphs for "${text}"`);
        return { minY, maxY };
      };

      const caps = inkSpan('AB');
      const withDescender = inkSpan('Ay');
      // Both runs lead with a capital, so their cap lines coincide. Under
      // ink-box centring the descender would have lifted the whole second run.
      expect(withDescender.maxY).toBeCloseTo(caps.maxY, 1);
      // And the descender hangs BELOW the shared baseline rather than being
      // squeezed into the same band.
      expect(withDescender.minY).toBeLessThan(caps.minY - 0.5);
    });

    it('through-cut text produces a valid pierced mesh (stencil auto-swap)', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const plain = generateLid(makeParams({}, BASE));
      const pierced = generateLid(
        makeParams(
          {},
          { ...BASE, surfaceText: { lidText: 'AB', lidStyle: { mode: 'through-cut' } } }
        )
      );
      expect(plain).not.toBeNull();
      expect(pierced).not.toBeNull();
      assertStructurallyValid(pierced!, 'through-cut lid text');
      expect(pierced!.triangleCount).not.toBe(plain!.triangleCount);
    });

    it('tray lid engraves the tray floor (no bbox change)', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const tray = { tray: { enabled: true, depthMm: 4, wallMm: 2 } };
      const plain = generateLid(makeParams(tray, BASE));
      const engraved = generateLid(makeParams(tray, { ...BASE, surfaceText: { lidText: 'ABC' } }));
      expect(plain).not.toBeNull();
      expect(engraved).not.toBeNull();
      assertStructurallyValid(engraved!, 'tray-floor lid text');
      expect(engraved!.triangleCount).not.toBe(plain!.triangleCount);
      const a = boundingBox(plain!.vertices);
      const b = boundingBox(engraved!.vertices);
      expect(Math.abs(b.maxZ - a.maxZ)).toBeLessThan(0.01);
    });

    it('a full stack grid ignores text (no flat surface left)', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const plain = generateLid(makeParams({ stackableTop: true }, BASE));
      const withText = generateLid(
        makeParams({ stackableTop: true }, { ...BASE, surfaceText: { lidText: 'ABC' } })
      );
      expect(plain).not.toBeNull();
      expect(withText).not.toBeNull();
      expect(withText!.triangleCount).toBe(plain!.triangleCount);
    });

    describe('lip-only stack top (#2930)', () => {
      const LIP_ONLY = { stackableTop: true, stackLipOnly: true } as const;

      it('engraves into the recessed floor without disturbing the lip', async () => {
        const { generateLid } = await import('./lidOrchestrator');
        const { resolveLidInputs } = await import('./lidBuilder');
        expect(
          resolveLidInputs(makeParams(LIP_ONLY, { ...BASE, surfaceText: { lidText: 'ABC' } })).text
            ?.value
        ).toBe('ABC');

        const plain = generateLid(makeParams(LIP_ONLY, BASE));
        const engraved = generateLid(
          makeParams(LIP_ONLY, { ...BASE, surfaceText: { lidText: 'ABC' } })
        );
        expect(plain).not.toBeNull();
        expect(engraved).not.toBeNull();
        assertStructurallyValid(engraved!, 'lip-only lid with text');
        expect(engraved!.triangleCount).not.toBe(plain!.triangleCount);

        // The cut goes DOWN into the floor, so the lip and footprint are
        // untouched — a text pass that nudged either would break stacking.
        const a = boundingBox(plain!.vertices);
        const b = boundingBox(engraved!.vertices);
        expect(b.maxZ).toBeCloseTo(a.maxZ, 3);
        expect(b.maxX - b.minX).toBeCloseTo(a.maxX - a.minX, 3);
        expect(b.maxY - b.minY).toBeCloseTo(a.maxY - a.minY, 3);
      });

      it('fits text in the grid frame, not the overhang-shifted perimeter', async () => {
        const { generateLid } = await import('./lidOrchestrator');
        const { resolveLidInputs } = await import('./lidBuilder');
        const overhang = { left: 0, right: 8, front: 0, back: 0 };
        const params = makeParams(LIP_ONLY, {
          ...BASE,
          overhang,
          // Anchor pinned to centred: this test is about WHICH FRAME the fit box
          // comes from, and the shipped default anchors to a corner, which moves
          // the glyphs for a reason that has nothing to do with the frame.
          surfaceText: { lidText: 'ABC', lidStyle: { anchor: 'center' } },
        });

        // The perimeter frame really did move, so a fit box derived from it
        // would be both wider than the floor and off-centre from it.
        const inputs = resolveLidInputs(params);
        expect(inputs.outerOffsetX).not.toBe(0);
        expect(inputs.lidOuterW).toBeGreaterThan(
          resolveLidInputs(makeParams(LIP_ONLY, BASE)).lidOuterW
        );

        const engraved = generateLid(params);
        expect(engraved).not.toBeNull();
        assertStructurallyValid(engraved!, 'overhang lip-only lid with text');

        // Locate the glyph recesses by their floor — the only geometry at
        // Z = -depth, since the plate's own faces sit at 0 and -topThickness.
        // Their midpoint is the answer: centred on the grid (0) if the fit box
        // came from the socket frame, dragged to `outerOffsetX` if it came from
        // the perimeter. Asserting "the mesh changed" cannot tell those apart.
        const depth = DEFAULT_BIN_PARAMS.textDefaults.depth;
        const { minX, maxX } = xRangeAtZ(engraved!.vertices, -depth);
        expect(minX).toBeLessThan(Infinity); // glyph floors were found at all
        // Loose tolerance on purpose: glyph ink sits slightly off-centre in its
        // layout box (~0.3mm for "ABC"). The two frames are 4mm apart, so this
        // still separates them cleanly.
        const glyphMidX = (minX + maxX) / 2;
        expect(Math.abs(glyphMidX)).toBeLessThan(1);
        expect(Math.abs(glyphMidX - inputs.outerOffsetX)).toBeGreaterThan(3);
      });

      it.each(['emboss', 'through-cut'] as const)(
        'builds a valid lid with %s text on the lip floor',
        async (mode) => {
          // Emboss fuses glyphs INTO the pocket cavity after the slab is
          // already fused; through-cut pierces the floor into the mating
          // cavity. Both are new geometry paths for this host face.
          const { generateLid } = await import('./lidOrchestrator');
          const mesh = generateLid(
            makeParams(LIP_ONLY, { ...BASE, surfaceText: { lidText: 'ABC', lidStyle: { mode } } })
          );
          expect(mesh).not.toBeNull();
          assertStructurallyValid(mesh!, `lip-only lid with ${mode} text`);
        }
      );

      it('survives text sharing the floor with magnet pockets', async () => {
        // Engraved text and stack magnet pockets both land on the Z=0 floor
        // here. Overlapping cutters are a legal boolean, but assert it.
        const { generateLid } = await import('./lidOrchestrator');
        const mesh = generateLid(
          makeParams(
            { ...LIP_ONLY, magnetHoles: true },
            { ...BASE, surfaceText: { lidText: 'ABC' } }
          )
        );
        expect(mesh).not.toBeNull();
        assertStructurallyValid(mesh!, 'lip-only lid with text + magnet pockets');
      });
    });

    it('polygon (cellMask) lids skip text', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const base = { width: 3, depth: 3, height: 3, cellMask: L_SHAPE_MASK };
      const plain = generateLid(makeParams({}, base));
      const withText = generateLid(makeParams({}, { ...base, surfaceText: { lidText: 'ABC' } }));
      expect(plain).not.toBeNull();
      expect(withText).not.toBeNull();
      expect(withText!.triangleCount).toBe(plain!.triangleCount);
    });

    it('non-square grid lid text stays valid', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const base = { ...BASE, gridUnitMmY: 36 };
      const plain = generateLid(makeParams({}, base));
      const engraved = generateLid(makeParams({}, { ...base, surfaceText: { lidText: 'ABC' } }));
      expect(plain).not.toBeNull();
      expect(engraved).not.toBeNull();
      assertStructurallyValid(engraved!, 'non-square lid text');
      expect(engraved!.triangleCount).not.toBe(plain!.triangleCount);
    });

    it('exports a valid STL for an engraved lid', async () => {
      const { exportLid } = await import('./lidOrchestrator');
      const result = await exportLid(
        makeParams({}, { ...BASE, surfaceText: { lidText: 'Cables' } }),
        'stl'
      );
      expect(result).not.toBeNull();
      expect(result!.data.byteLength).toBeGreaterThan(0);
    }, 60_000);
  });

  describe('extra lid height (tall lid, issue #2482)', () => {
    it('builds a valid mesh with a large extra height', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const result = generateLid(
        makeParams({ extraHeightMm: 45 }, { width: 1, depth: 1, height: 3 })
      );
      expect(result).not.toBeNull();
      assertStructurallyValid(result!, 'tall lid (extra 45mm)');
    });

    it('deepens the lid Z extent by ~the added millimetres', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const base = generateLid(makeParams({ extraHeightMm: 0 }, { width: 2, depth: 2, height: 3 }));
      const tall = generateLid(
        makeParams({ extraHeightMm: 40 }, { width: 2, depth: 2, height: 3 })
      );
      expect(base).not.toBeNull();
      expect(tall).not.toBeNull();
      const baseBB = boundingBox(base!.vertices);
      const tallBB = boundingBox(tall!.vertices);
      // The extra height lengthens the wall downward (more negative minZ); the
      // floor top (maxZ) is unchanged. Delta ≈ the requested 40mm.
      const heightDelta = tallBB.maxZ - tallBB.minZ - (baseBB.maxZ - baseBB.minZ);
      expect(heightDelta).toBeGreaterThan(39);
      expect(heightDelta).toBeLessThan(41);
      // Only the bottom grows — the floor top stays put.
      expect(Math.abs(tallBB.maxZ - baseBB.maxZ)).toBeLessThan(0.01);
      expect(baseBB.minZ - tallBB.minZ).toBeGreaterThan(39);
    });

    it('extra height leaves the XY footprint unchanged (only the cavity deepens)', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const base = generateLid(makeParams({ extraHeightMm: 0 }, { width: 2, depth: 2, height: 3 }));
      const tall = generateLid(
        makeParams({ extraHeightMm: 40 }, { width: 2, depth: 2, height: 3 })
      );
      expect(base).not.toBeNull();
      expect(tall).not.toBeNull();
      const a = boundingBox(base!.vertices);
      const b = boundingBox(tall!.vertices);
      expect(Math.abs(b.maxX - b.minX - (a.maxX - a.minX))).toBeLessThan(0.01);
      expect(Math.abs(b.maxY - b.minY - (a.maxY - a.minY))).toBeLessThan(0.01);
    });

    it('extraHeightMm: 0 reproduces the standard lid exactly', async () => {
      const { generateLid } = await import('./lidOrchestrator');
      const standard = generateLid(makeParams({}, { width: 2, depth: 2, height: 3 }));
      const explicitZero = generateLid(
        makeParams({ extraHeightMm: 0 }, { width: 2, depth: 2, height: 3 })
      );
      expect(standard).not.toBeNull();
      expect(explicitZero).not.toBeNull();
      // No behavioural change for existing designs: identical mesh.
      expect(explicitZero!.triangleCount).toBe(standard!.triangleCount);
      const a = boundingBox(standard!.vertices);
      const b = boundingBox(explicitZero!.vertices);
      expect(Math.abs(b.minZ - a.minZ)).toBeLessThan(1e-6);
      expect(Math.abs(b.maxZ - a.maxZ)).toBeLessThan(1e-6);
    });
  });
});
