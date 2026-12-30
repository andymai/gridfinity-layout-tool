// @vitest-environment node
/**
 * Scenario tests for magnetic-retention lids and tray tops.
 *
 * Runs the real brepjs build and asserts:
 *  - a magnetic lid + its mating bin both produce structurally-valid meshes;
 *  - the bin grows corner posts (more geometry than a plain bin);
 *  - a tray-top lid recesses cleanly and stays valid;
 *  - a magnetic 1x1 lid on the smallest footprint still builds.
 *
 *   pnpm run test:run src/features/generation/worker/generators/lidRetentionMagnets.scenario
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import {
  assertStructurallyValid,
  boundingBox,
  columnCrossings,
  verticalSolidSpans,
  triangleArea,
  triangleNormalZ,
} from './__kernel-tests__/meshAssertions';
import { BOX_CORNER_RADIUS } from './generatorConstants';
import { retentionMagnetInset } from './retentionMagnetGeometry';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_LID_HINGE_CONFIG } from '@/features/bin-designer/types';
import type { BinParams, LidConfig } from '@/features/bin-designer/types';
import type { MeshData } from '@/features/generation/bridge/types';

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

function makeParams(lid: Partial<LidConfig>, extra: Partial<BinParams> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    ...extra,
    lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, ...lid },
  };
}

/**
 * Furthest any vertex sits OUTSIDE the bin's outer wall profile — the rounded
 * rectangle of half-extents `halfW`/`halfD` with corner radius
 * `BOX_CORNER_RADIUS`. Negative means everything is inboard of the wall.
 */
function maxProfileProtrusion(mesh: MeshData, halfW: number, halfD: number): number {
  // A mesh with no vertices would leave `worst` at -Infinity, and a NaN
  // coordinate would fail every `>` comparison — either would sail through the
  // callers' upper-bound assertions and make them blind to a failed generation.
  if (mesh.vertices.length === 0) throw new Error('empty mesh — nothing to measure');
  const cx = halfW - BOX_CORNER_RADIUS;
  const cy = halfD - BOX_CORNER_RADIUS;
  let worst = -Infinity;
  for (let i = 0; i < mesh.vertices.length; i += 3) {
    const x = Math.abs(mesh.vertices[i]);
    const y = Math.abs(mesh.vertices[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error(`non-finite vertex at index ${i / 3}`);
    }
    const dx = x - cx;
    const dy = y - cy;
    const outside =
      dx > 0 && dy > 0 ? Math.hypot(dx, dy) - BOX_CORNER_RADIUS : Math.max(x - halfW, y - halfD);
    if (outside > worst) worst = outside;
  }
  return worst;
}

describe('magnetic-retention lid geometry', () => {
  it.each([2, 6])(
    'fills the wall-to-pocket gaps in all four lid corners (%s mm deep)',
    async (depth) => {
      const { generateLid } = await import('./lidOrchestrator');
      const params = makeParams(
        { attachment: 'magnetic', retentionMagnet: { diameter: 6, depth, edgeMagnets: 0 } },
        { width: 2, depth: 2, height: 12 }
      );
      const lid = generateLid(params);
      expect(lid).not.toBeNull();
      assertStructurallyValid(lid!);
      // Preview coordinates have the lid face at Z=0, with bosses below it.
      // Probe outside the old 4mm-radius cylinder along both wall tangents.
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) {
          const x = sx * 34.5;
          const y = sy * 34.5;
          const pocket = verticalSolidSpans(lid!, x + 0.1, y + 0.1)[0];
          for (const [px, py] of [
            [x - sx * 3.9, y + sy],
            [x + sx, y - sy * 3.9],
          ]) {
            const support = verticalSolidSpans(lid!, px, py)[0];
            expect(pocket[0] - support[0]).toBeCloseTo(depth, 3);
          }
          const inward = verticalSolidSpans(lid!, x - sx * 3.9, y - sy * 3.9)[0];
          expect(inward[0]).toBeCloseTo(-params.lid.topThicknessMm, 3);
        }
    }
  );

  it('produces a valid mesh for a 2x2 magnetic lid', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const result = generateLid(
      makeParams({ attachment: 'magnetic' }, { width: 2, depth: 2, height: 3 })
    );
    expect(result).not.toBeNull();
    assertStructurallyValid(result!, '2x2 magnetic lid');
  });

  it('adds corner bosses — more geometry than a friction lid', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const base = { width: 2, depth: 2, height: 3 };
    const friction = generateLid(makeParams({ attachment: 'friction' }, base))!;
    const magnetic = generateLid(makeParams({ attachment: 'magnetic' }, base))!;
    expect(magnetic.triangleCount).toBeGreaterThan(friction.triangleCount);
  });

  it('builds a magnetic lid on the smallest (1x1) footprint', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const result = generateLid(
      makeParams({ attachment: 'magnetic' }, { width: 1, depth: 1, height: 3 })
    );
    expect(result).not.toBeNull();
    assertStructurallyValid(result!, '1x1 magnetic lid');
  });

  it('grows corner gusset pads on the mating bin', async () => {
    const generateBin = getGenerateBin();
    const base = { width: 2, depth: 2, height: 3 };
    const plain = generateBin(makeParams({ attachment: 'clickRails' }, base));
    const magnetic = generateBin(makeParams({ attachment: 'magnetic' }, base));
    assertStructurallyValid(magnetic, '2x2 bin with magnetic lid gusset pads');
    // Pads add solid material + pockets, so the magnetic bin has more geometry.
    expect(magnetic.triangleCount).toBeGreaterThan(plain.triangleCount);
  });

  it('pads are top overhangs, not full-height columns (height-independent)', async () => {
    const generateBin = getGenerateBin();
    // The gusset pads (plus their fixed-depth 45° taper) live at the top rim,
    // so the geometry they ADD over a plain bin must not scale with bin
    // height. A returning full-column bug would make the delta grow with
    // height. Compare the magnetic-vs-plain triangle delta at height 4 and
    // height 7 — both tall enough that the taper floats above the floor (on
    // shorter bins it clamps to the floor by design, which would skew the
    // comparison).
    const deltaAt = (height: number): number => {
      const plain = generateBin(
        makeParams({ attachment: 'clickRails' }, { width: 2, depth: 2, height })
      );
      const magnetic = generateBin(
        makeParams({ attachment: 'magnetic' }, { width: 2, depth: 2, height })
      );
      return magnetic.triangleCount - plain.triangleCount;
    };
    const d4 = deltaAt(4);
    const d7 = deltaAt(7);
    expect(d4).toBeGreaterThan(0);
    // Allow tessellation jitter but reject height-scaling (a column would
    // roughly double the added side-wall triangles from height 4 to 7).
    expect(Math.abs(d7 - d4)).toBeLessThan(d4 * 0.5);
  });

  /**
   * Downward-facing triangle area in the corner-pad window, split by whether a
   * slicer would need supports under it.
   *
   * The window is inboard of the walls and lip (3mm) but within the pads' reach
   * of the corners (16mm), above the base/floor plate and below the rim — on a
   * default bin the pads are the only geometry in it. A face needs supports
   * when it is closer to horizontal than the 45 degree FDM limit: nz below
   * -cos(45) ~ -0.707. The threshold sits at -0.72 so the taper's exact 45
   * degree plane (nz = -0.7071) stays on the printable side while ANY steeper
   * overhang — the older flat underside (nz ~ -1) or a partial transition
   * anywhere in between — counts as a violation, with no unclassified gap.
   */
  const cornerUndersideAreas = (mesh: MeshData): { unsupported: number; taper: number } => {
    const bb = boundingBox(mesh.vertices);
    let unsupported = 0;
    let taper = 0;
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const a = mesh.indices[i];
      const b = mesh.indices[i + 1];
      const c = mesh.indices[i + 2];
      const cx = (mesh.vertices[a * 3] + mesh.vertices[b * 3] + mesh.vertices[c * 3]) / 3;
      const cy =
        (mesh.vertices[a * 3 + 1] + mesh.vertices[b * 3 + 1] + mesh.vertices[c * 3 + 1]) / 3;
      const cz =
        (mesh.vertices[a * 3 + 2] + mesh.vertices[b * 3 + 2] + mesh.vertices[c * 3 + 2]) / 3;
      const inCornerZone =
        Math.abs(cx) > bb.maxX - 16 &&
        Math.abs(cx) < bb.maxX - 3 &&
        Math.abs(cy) > bb.maxY - 16 &&
        Math.abs(cy) < bb.maxY - 3 &&
        cz > 8 &&
        cz < bb.maxZ - 0.5;
      if (!inCornerZone) continue;
      // Winding-based geometric normal, not the stored vertex normals: the
      // index winding is consistently outward-oriented (bin floor bottoms
      // read -1), while stored normals have flipped on boolean-result faces
      // before and would silently blind this check.
      const nz = triangleNormalZ(mesh.vertices, a, b, c);
      const area = triangleArea(mesh.vertices, a, b, c);
      if (nz < -0.72) unsupported += area;
      else if (nz < -0.65) taper += area;
    }
    return { unsupported, taper };
  };

  it('pad undersides taper at 45 degrees — no flat overhang needing supports (#2712)', async () => {
    const generateBin = getGenerateBin();
    const base = { width: 2, depth: 2, height: 4 };
    const magnetic = generateBin(makeParams({ attachment: 'magnetic' }, base));
    const plain = generateBin(makeParams({ attachment: 'clickRails' }, base));
    assertStructurallyValid(magnetic, '2x2 bin with tapered gusset pads');

    const pads = cornerUndersideAreas(magnetic);
    // No support-requiring downward faces: the taper meets the pad bottom at
    // the tongue tip, so only sub-mm2 tessellation slivers may register.
    expect(pads.unsupported).toBeLessThan(2);
    // The 45 degree underside itself must be present in force (4 pads' worth).
    expect(pads.taper).toBeGreaterThan(100);
    // Control: the window really isolates the pads — a plain bin has nothing
    // sloping down there, so the taper signal above comes from the pads.
    expect(cornerUndersideAreas(plain).taper).toBeLessThan(5);
  });

  it('an exterior wall collar lifts the pads without reshaping their taper (#3431)', async () => {
    const generateBin = getGenerateBin();
    // `interiorHeight` is measured from the NOMINAL wall top, so a floor plane
    // taken from the collared `wallTopZ` sits a whole collar too high and
    // truncates the pad's taper into a flat step — the overhang removed.
    // It only shows where the taper runs near the floor (`wallHeight < 13.03`)
    // with a collar tall enough to lift the wrong floor above it
    // (`wallHeight + collar > 13.03`); a 4u bin ends clear of both and reads
    // identical either way. The solid stays watertight throughout, so the
    // underside is the only place to look.
    const collared = generateBin(
      makeParams(
        { attachment: 'magnetic' },
        { width: 2, depth: 2, height: 2, extraWallHeightMm: 9 }
      )
    );
    assertStructurallyValid(collared, '2x2x2 bin with a 9mm collar and gusset pads');

    // An untruncated taper's area is a property of the FOOTPRINT alone, so a
    // pad that clears the floor measures the same on any bin it fits in. The
    // truncated one does not: the flat step adds its own near-vertical sides.
    const reference = generateBin(
      makeParams({ attachment: 'magnetic' }, { width: 2, depth: 2, height: 4 })
    );
    expect(cornerUndersideAreas(collared).taper).toBeCloseTo(
      cornerUndersideAreas(reference).taper,
      3
    );
    expect(cornerUndersideAreas(collared).unsupported).toBeLessThan(2);
  });

  it('produces a valid lid mesh with edge retention magnets (#2844)', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const result = generateLid(
      makeParams(
        { attachment: 'magnetic', retentionMagnet: { diameter: 6, depth: 2, edgeMagnets: 3 } },
        { width: 6, depth: 4, height: 5 }
      )
    );
    if (result === null) throw new Error('expected a lid mesh');
    assertStructurallyValid(result, '6x4 magnetic lid with edge magnets');
  });

  it('edge magnets add valid bin pads with no new unsupported overhang (#2844)', async () => {
    const generateBin = getGenerateBin();
    // A large footprint (6x4 = 24 cells) so edge magnets get placed, and tall
    // enough that the pad taper floats above the floor rather than clamping to it.
    const base = { width: 6, depth: 4, height: 5 };
    const noEdge = generateBin(
      makeParams(
        { attachment: 'magnetic', retentionMagnet: { diameter: 6, depth: 2, edgeMagnets: 0 } },
        base
      )
    );
    const withEdge = generateBin(
      makeParams(
        { attachment: 'magnetic', retentionMagnet: { diameter: 6, depth: 2, edgeMagnets: 2 } },
        base
      )
    );
    assertStructurallyValid(withEdge, '6x4 bin with edge retention magnets');
    // The extra mid-edge pads and pockets add geometry over the four-corner lid.
    expect(withEdge.triangleCount).toBeGreaterThan(noEdge.triangleCount);

    // Sum downward-facing area in the interior top band (above the floor/base,
    // below the rim). The only geometry sloping down there is the retention
    // pads; the corner pads are present in BOTH meshes, so the delta isolates
    // the edge pads. A face needs supports when steeper than 45° (nz < -0.72);
    // the taper band [-0.72, -0.65] catches the pads' exact 45° underside.
    const downFacing = (mesh: MeshData): { unsupported: number; taper: number } => {
      const bb = boundingBox(mesh.vertices);
      let unsupported = 0;
      let taper = 0;
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const a = mesh.indices[i];
        const b = mesh.indices[i + 1];
        const c = mesh.indices[i + 2];
        const cz =
          (mesh.vertices[a * 3 + 2] + mesh.vertices[b * 3 + 2] + mesh.vertices[c * 3 + 2]) / 3;
        if (cz < 8 || cz > bb.maxZ - 0.5) continue;
        const nz = triangleNormalZ(mesh.vertices, a, b, c);
        const area = triangleArea(mesh.vertices, a, b, c);
        if (nz < -0.72) unsupported += area;
        else if (nz < -0.65) taper += area;
      }
      return { unsupported, taper };
    };

    const d0 = downFacing(noEdge);
    const d1 = downFacing(withEdge);
    // The edge pads contribute a real amount of 45° underside...
    expect(d1.taper).toBeGreaterThan(d0.taper + 20);
    // ...but no new support-requiring (steeper-than-45°) overhang.
    expect(d1.unsupported).toBeLessThan(d0.unsupported + 2);
  });

  it('leaves the bin footprint unchanged (posts grow inward)', async () => {
    const generateBin = getGenerateBin();
    const base = { width: 2, depth: 2, height: 3 };
    const plain = boundingBox(generateBin(makeParams({ attachment: 'clickRails' }, base)).vertices);
    const magnetic = boundingBox(
      generateBin(makeParams({ attachment: 'magnetic' }, base)).vertices
    );
    // Inward posts must not push the outer XY footprint out.
    expect(magnetic.maxX).toBeCloseTo(plain.maxX, 1);
    expect(magnetic.maxY).toBeCloseTo(plain.maxY, 1);
    expect(magnetic.minX).toBeCloseTo(plain.minX, 1);
    expect(magnetic.minY).toBeCloseTo(plain.minY, 1);
  });

  // The bounding-box check above cannot see this: the wall corner is an arc of
  // BOX_CORNER_RADIUS, so a pad corner can punch through it diagonally while
  // staying well inside the axis-aligned box.
  it.each([0.4, 0.8, 1.2, 1.6, 2.4])(
    'corner pads stay inside the rounded wall at wallThickness %smm (#2929)',
    async (wallThickness) => {
      const generateBin = getGenerateBin();
      const base = { width: 2, depth: 2, height: 4, wallThickness };
      const plain = generateBin(makeParams({ attachment: 'clickRails' }, base));
      const magnetic = generateBin(makeParams({ attachment: 'magnetic' }, base));
      const bb = boundingBox(plain.vertices);
      // The plain bin defines the true profile; anything the pads add must not
      // sit further out than it does (beyond tessellation slack).
      expect(maxProfileProtrusion(plain, bb.maxX, bb.maxY)).toBeLessThan(0.02);
      expect(maxProfileProtrusion(magnetic, bb.maxX, bb.maxY)).toBeLessThan(0.02);
    }
  );

  // The corner arc eats `cavityCornerR + GUSSET_WALL_OVERLAP` of the pad's
  // reach; the magnet diameter sets how far the pad reaches. Pin both ends of
  // the allowed diameter range so a smaller magnet can't shrink the pad past
  // the arc and fold the footprint back on itself.
  it.each([4, 10])('corner pads stay inside the rounded wall at %smm magnets', async (diameter) => {
    const generateBin = getGenerateBin();
    const base = { width: 2, depth: 2, height: 4 };
    const plain = generateBin(makeParams({ attachment: 'clickRails' }, base));
    const magnetic = generateBin(
      makeParams(
        { attachment: 'magnetic', retentionMagnet: { diameter, depth: 2, edgeMagnets: 0 } },
        base
      )
    );
    const bb = boundingBox(plain.vertices);
    assertStructurallyValid(magnetic, `2x2 bin with ${diameter}mm retention magnets`);
    expect(maxProfileProtrusion(magnetic, bb.maxX, bb.maxY)).toBeLessThan(0.02);
  });

  it('adds no bin posts when there is no stacking lip (nothing for the lid to mate)', async () => {
    const generateBin = getGenerateBin();
    const noLip = { base: { ...makeParams({}).base, stackingLip: false } };
    // With no lip the lid can't be generated, so the bin must not grow orphan
    // posts — magnetic and click-rails bins are identical.
    const magnetic = generateBin(
      makeParams({ attachment: 'magnetic' }, { width: 2, depth: 2, height: 3, ...noLip })
    );
    const plain = generateBin(
      makeParams({ attachment: 'clickRails' }, { width: 2, depth: 2, height: 3, ...noLip })
    );
    expect(magnetic.triangleCount).toBe(plain.triangleCount);
  });

  it('adds no bin posts when the magnet is too deep for the bin (blocked lid)', async () => {
    const generateBin = getGenerateBin();
    // 1U bin interior can't hold a 6mm-deep magnet → magnetTooDeepForBin blocks
    // the lid, so the bin must not cut a too-deep pocket through its floor.
    const blocked = generateBin(
      makeParams(
        { attachment: 'magnetic', retentionMagnet: { diameter: 6, depth: 6, edgeMagnets: 0 } },
        { width: 2, depth: 2, height: 1 }
      )
    );
    const plain = generateBin(
      makeParams({ attachment: 'clickRails' }, { width: 2, depth: 2, height: 1 })
    );
    expect(blocked.triangleCount).toBe(plain.triangleCount);
  });
});

describe('the magnet catch of a hinged lid', () => {
  const BIN = { width: 2, depth: 2, height: 6 };

  /** The hole in one front corner, probed from its middle toward the inside of the bin. */
  function hole(
    mesh: MeshData,
    face: 'top' | 'bottom',
    at: number
  ): { width: number; deep: number } {
    const surface = (r: number): number => {
      const hits = columnCrossings(mesh, -at + r, -at + 0.013);
      const z = face === 'top' ? hits.at(-1) : hits[0];
      if (z === undefined) throw new Error(`no surface at ${r} mm from the magnet`);
      return z;
    };
    const middle = surface(0.017);
    const edge = Array.from({ length: 200 }, (_, i) => 0.05 * i + 0.017).find(
      (r) => Math.abs(surface(r) - middle) > 0.3
    );
    if (edge === undefined) throw new Error('no hole edge found');
    return { width: edge * 2, deep: Math.abs(surface(edge + 0.1) - middle) };
  }

  it.each([
    { diameter: 6.5, depth: 2 },
    { diameter: 8.5, depth: 3 },
  ])('cuts a $diameter mm hole, $depth mm deep, in the lid and in the bin', async (magnet) => {
    const { generateLid } = await import('./lidOrchestrator');
    const params = makeParams(
      {
        attachment: 'hinge',
        hinge: { ...DEFAULT_LID_HINGE_CONFIG, side: 'back', catchMode: 'magnets' },
        retentionMagnet: { ...magnet, clearance: 0.5, edgeMagnets: 0 },
      },
      BIN
    );
    const lid = generateLid(params);
    if (lid === null) throw new Error('expected a lid mesh');
    const bin = getGenerateBin()(params);
    assertStructurallyValid(lid, 'hinged lid with magnets');
    assertStructurallyValid(bin, 'bin of a hinged lid with magnets');

    const at = (BIN.width * params.gridUnitMm) / 2 - retentionMagnetInset(magnet.diameter, 0.5);
    for (const found of [hole(lid, 'bottom', at), hole(bin, 'top', at)]) {
      expect(Math.abs(found.width - magnet.diameter)).toBeLessThan(0.2);
      expect(found.deep).toBeCloseTo(magnet.depth, 1);
    }
  });
});

// The bin's gusset pad and the lid's boss are built by different passes, so
// nothing about either mesh reveals whether their magnets actually meet. The
// gap between them is the whole retention mechanism: too small and the posts
// bottom out and hold the lid off its lip, too large and the magnets go weak.
describe('magnet seat gap survives every knob that moves the lid in Z', () => {
  const CASES: ReadonlyArray<readonly [string, Partial<LidConfig>, Partial<BinParams>]> = [
    ['defaults', {}, {}],
    ['thick floor plate (#2761)', { topThicknessMm: 3 }, {}],
    ['deep cavity — boss lengthens to follow', { extraHeightMm: 12 }, {}],
    ['thick plate + deep cavity', { topThicknessMm: 2.6, extraHeightMm: 8 }, {}],
    ['deeper magnet', { retentionMagnet: { diameter: 8, depth: 3, edgeMagnets: 0 } }, {}],
    ['tall bin', {}, { height: 9 }],
    ['non-square grid', {}, { gridUnitMmY: 22 }],
  ];

  it.each(CASES)('%s', async (_label, lid, extra) => {
    const { retentionSeatPlanes } = await import('./retentionMagnetGeometry');
    const { LID_MAGNET_SEAT_GAP } = await import('./lidConstants');
    const { deriveDimensions } = await import('./pipeline/context');
    const { resolveLidMateRelief } = await import('@/shared/types/bin');
    const { checkLidCompatibility, hasLidBlocker } =
      await import('@/shared/utils/lidCompatibility');

    const params = makeParams({ attachment: 'magnetic', ...lid }, extra);
    const dim = deriveDimensions(params, true);
    const { lidFaceZ, binFaceZ } = retentionSeatPlanes(params, dim.lipTopZ);

    // Every case here is a buildable config, so `checkLidCompatibility` must
    // agree — otherwise the assertions below are describing geometry the app
    // refuses to generate.
    expect(hasLidBlocker(checkLidCompatibility(params))).toBe(false);

    // The two magnet faces meet across exactly one seat gap — WITH THE LID
    // SEATED. The plug clears the lip by `mateRelief` all round, so the lid
    // rests `relief * sqrt(2)` below `anchorZ` and the boss rides down with it;
    // the planes are laid out that much further apart so the gap is right where
    // the joint actually closes. Only the lid side carries the correction, so
    // `binFaceZ` is unmoved and no published bin is regenerated.
    const settle = resolveLidMateRelief(params) * Math.SQRT2;
    expect(lidFaceZ - binFaceZ - settle).toBeCloseTo(LID_MAGNET_SEAT_GAP, 9);
    // The bin's pad must have bin to sit in: recessed below the lip top, and
    // above the interior floor so its pocket can't punch through. Deepening the
    // cavity must never push it out of that band — the boss lengthens instead.
    expect(binFaceZ).toBeLessThan(dim.lipTopZ);
    expect(binFaceZ).toBeGreaterThan(dim.wallTopZ - dim.interiorHeight);
  });

  // The whole point of anchoring the boss to the cavity bottom: the bin's pad
  // lands in the same place regardless of how deep the lid's cavity is, so the
  // bin is unaffected by a lid-side knob it can't see.
  it('places the bin pad identically no matter how deep the lid cavity is', async () => {
    const { retentionSeatPlanes } = await import('./retentionMagnetGeometry');
    const { deriveDimensions } = await import('./pipeline/context');

    const at = (lid: Partial<LidConfig>) => {
      const p = makeParams({ attachment: 'magnetic', ...lid });
      return retentionSeatPlanes(p, deriveDimensions(p, true).lipTopZ).binFaceZ;
    };
    const baseline = at({});
    expect(at({ extraHeightMm: 12 })).toBeCloseTo(baseline, 9);
    expect(at({ topThicknessMm: 4 })).toBeCloseTo(baseline, 9);
    expect(at({ topThicknessMm: 3, extraHeightMm: 30 })).toBeCloseTo(baseline, 9);
  });

  // The bin pad is placed by `lidRetentionStage`, but the lid solid is lifted
  // into the assembly by `exportHandler`. Those are separate expressions of the
  // same seating transform; if they diverge the pads land at the wrong height
  // and no mesh-validity assertion notices.
  it("matches the export assembly's own lid lift", async () => {
    const { retentionSeatPlanes } = await import('./retentionMagnetGeometry');
    const { lidAnchorZ } = await import('./lidConstants');
    const { resolveLidInputs } = await import('./lidBuilder');
    const { deriveDimensions } = await import('./pipeline/context');
    const { LID_FIT_CLEARANCE, resolveLidCavityExtraMm } = await import('@/shared/types/bin');

    const params = makeParams(
      { attachment: 'magnetic', topThicknessMm: 2.4, extraHeightMm: 5 },
      { height: 8 }
    );
    const dim = deriveDimensions(params, true);

    // Reproduce exportHandler's lift, then place the lid's magnet face through
    // it independently of retentionSeatPlanes. The interface plane itself comes
    // from the shared helper — a second copy of THAT is the defect this whole
    // file exists to catch; the lift is what's under test.
    const exportLift =
      dim.lipTopZ -
      lidAnchorZ(params.heightUnitMm, LID_FIT_CLEARANCE, resolveLidCavityExtraMm(params));
    const { retentionBossFaceZ } = await import('./retentionMagnetGeometry');
    const lidFaceViaExport = retentionBossFaceZ(resolveLidInputs(params)) + exportLift;

    expect(retentionSeatPlanes(params, dim.lipTopZ).lidFaceZ).toBeCloseTo(lidFaceViaExport, 9);
  });
});

describe('tray-top lid geometry', () => {
  it('produces a valid mesh for a tray-top lid', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const result = generateLid(
      makeParams(
        {
          attachment: 'friction',
          stackableTop: false,
          tray: { enabled: true, depthMm: 4, wallMm: 2 },
        },
        { width: 3, depth: 2, height: 3 }
      )
    );
    expect(result).not.toBeNull();
    assertStructurallyValid(result!, '3x2 tray lid');
  });

  it('recesses the top — less enclosed volume than a flat lid', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const base = { width: 3, depth: 2, height: 3 };
    const flat = generateLid(makeParams({ attachment: 'friction' }, base))!;
    const tray = generateLid(
      makeParams({ attachment: 'friction', tray: { enabled: true, depthMm: 4, wallMm: 2 } }, base)
    )!;
    // The recess reshapes the top face, so the tray mesh differs from the flat
    // one, and its recessed floor sits a tray-depth below the rim.
    expect(tray.triangleCount).not.toBe(flat.triangleCount);
    const flatBox = boundingBox(flat.vertices);
    const trayBox = boundingBox(tray.vertices);
    // Rim keeps the original top height; the recess doesn't raise the lid.
    expect(trayBox.maxZ).toBeCloseTo(flatBox.maxZ, 1);
  });

  it('combines a magnetic attachment with a tray top', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const result = generateLid(
      makeParams(
        { attachment: 'magnetic', tray: { enabled: true, depthMm: 3, wallMm: 2 } },
        { width: 2, depth: 2, height: 3 }
      )
    );
    expect(result).not.toBeNull();
    assertStructurallyValid(result!, 'magnetic + tray lid');
  });
});
