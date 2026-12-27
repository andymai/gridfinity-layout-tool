/**
 * Does the hinged lid swing, take a pin, and stay a Gridfinity bin?
 *
 * The tests beside `hingeLidPlan.ts` assert the arithmetic. This asserts that
 * the two SOLIDS the arithmetic produced can be assembled and moved — the only
 * check that would have caught any of the lid defects this repo has already
 * shipped, every one of which left both meshes watertight, plausibly
 * triangulated and passing every bounding-box assertion.
 *
 * It has already earned its keep three times over. Written before the geometry,
 * it found: a tangent barrel that broke the column probes' parity; a trim plane
 * tilted the wrong way, leaving 3mm of lid outboard of the axis; and a bore cut
 * before its knuckles were fused, which drilled through air and shipped a hinge
 * no pin would enter. None of the three was visible to a mesh statistic.
 *
 * Results are stated as DELTAS against a named control, never as bare
 * thresholds — the lesson `lipSupportSeating` learned by shipping a probe that
 * passed against the bug it was written for.
 *
 *   pnpm run test:run src/features/generation/worker/generators/hingeSwing.scenario
 */
// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import {
  firstContactAngle,
  knuckleRootMm3,
  pinObstructionMm3,
  seatedOverlapMm3,
  solidVolumeMm3,
  sweepSwing,
  swingAxis,
} from './__kernel-tests__/hingeSwing';
import { binLipTopZ, lidZOffset } from './__kernel-tests__/lidSeating';
import { boundingBox, meshVolume } from './__kernel-tests__/meshAssertions';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import {
  DEFAULT_LID_HINGE_CONFIG,
  hingeOppositeSide,
  LID_CORNER_RADIUS,
  LID_FIT_CLEARANCE,
  LID_HINGE_DETENT_COVERAGE,
  LID_HINGE_FACE_RELIEF_MM,
  LID_HINGE_PIN_MM,
} from '@/features/bin-designer/types/lid';
import { planHingeLid } from '@/shared/utils/hingeLidPlan';
import { overhangExpansion, resolveOverhang } from '@/shared/utils/overhang';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { BinParams, LidHingeConfig, LidRailSide } from '@/features/bin-designer/types';
import type { MeshData } from '@/features/generation/bridge/types';
import type { Shape3D, ValidSolid } from 'brepjs';

/**
 * Shared-volume floor (mm³).
 *
 * A boolean over near-coincident faces returns either nothing or a sliver, and
 * this absorbs the sliver. For scale, one millimetre of real overlap along a
 * 117mm barrel is ~117mm³ — three orders of magnitude above it — and every
 * seating defect in this repo's history has been whole millimetres.
 */
const CONTACT_FLOOR_MM3 = 5;

/**
 * Shared-volume floor (mm³) for deciding the lid has met its stop.
 *
 * Much smaller than {@link CONTACT_FLOOR_MM3}, because the stop is a face
 * meeting a corner edge-on: the volume grows from nothing rather than jumping,
 * and a floor sized for the seat fit would place "first contact" 12° late.
 * Measured 0.0mm³ through 104° and 0.1 at 106, so this sits in the gap.
 */
const STOP_CONTACT_FLOOR_MM3 = 0.3;

/**
 * Shared-volume floor (mm³) for corner clearance once the lid has actually
 * lifted off its closed pose.
 *
 * Tighter than {@link CONTACT_FLOOR_MM3}, on purpose: that floor has to
 * tolerate the coincident-face noise a boolean leaves AT 0°, which is a
 * closed-pose artifact, not a mid-swing one. Sampling only once the
 * closed-pose noise has cleared catches a genuine corner collision without
 * retuning the floor every other angle in the suite depends on.
 */
const CORNER_CONTACT_FLOOR_MM3 = 0.05;

function hingeParams(
  over: Partial<BinParams> = {},
  hinge: Partial<LidHingeConfig> = {}
): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 3,
    depth: 2,
    height: 6,
    ...over,
    lid: {
      ...DEFAULT_BIN_PARAMS.lid,
      ...over.lid,
      enabled: true,
      attachment: 'hinge',
      relieveInterior: true,
      hinge: { ...DEFAULT_LID_HINGE_CONFIG, ...hinge },
    },
  };
}

/** A lid whose skirt reaches well below the axis, where the trim plane runs shallow. */
function tallHingeParams(): BinParams {
  return hingeParams(
    { height: 8, lid: { ...DEFAULT_BIN_PARAMS.lid, extraHeightMm: 20 } },
    { side: 'back', catchMode: 'none' }
  );
}

/** The same design with the hinge swapped for a plain friction lid. */
function control(params: BinParams): BinParams {
  return { ...params, lid: { ...params.lid, attachment: 'friction', hinge: undefined } };
}

/**
 * The same design with the hinge swapped for click rails matching whatever
 * catch a `catchMode: 'detent'` hinge lid would have built: one rail, on the
 * wall opposite the hinge, at `LID_HINGE_DETENT_COVERAGE`. A `'none'` or
 * `'magnets'` hinge has no rail at all, so the control gets none either.
 *
 * The apples-to-apples control for a VOLUME comparison, where {@link control}
 * is not: a friction control drops the catch-side rail a detent hinge relies
 * on, rather than isolating the hinge mechanism's own contribution. Since
 * #4207 gave that rail a real catch, the friction control's difference is no
 * longer ~0mm³.
 */
function clickRailControl(params: BinParams): BinParams {
  const hinge = params.lid.hinge ?? DEFAULT_LID_HINGE_CONFIG;
  const catchSide = hingeOppositeSide(hinge.side);
  const detentOnly = hinge.catchMode === 'detent';
  return {
    ...params,
    lid: {
      ...params.lid,
      attachment: 'clickRails',
      hinge: undefined,
      clickRails: detentOnly
        ? { front: false, back: false, left: false, right: false, [catchSide]: true }
        : { front: false, back: false, left: false, right: false },
      clickRailCoverage: LID_HINGE_DETENT_COVERAGE * 100,
    },
  };
}

interface Solids {
  readonly bin: Shape3D;
  readonly lid: Shape3D;
  readonly dz: number;
}

async function buildSolids(params: BinParams): Promise<Solids> {
  const { getLastSolid } = await import('./shapeCache');
  const { buildLid } = await import('./lidBuilder');
  // `generateBin` leaves its solid in the shape cache, which is how the export
  // path reaches the same geometry the preview showed.
  getGenerateBin()(params, undefined, false);
  const bin = getLastSolid();
  if (!bin) throw new Error('expected a cached bin solid');
  return { bin, lid: buildLid(params), dz: lidZOffset(params) };
}

async function meshes(params: BinParams): Promise<{ bin: MeshData; lid: MeshData }> {
  const { generateLid } = await import('./lidOrchestrator');
  const bin = getGenerateBin()(params, undefined, false);
  const lid = generateLid(params);
  if (!bin || !lid) throw new Error('expected a bin and lid to build');
  return { bin, lid };
}

describe('hinged lid', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  it.each<LidRailSide>(['back', 'front', 'left', 'right'])(
    'swings clear of the bin on the %s wall',
    async (side) => {
      const params = hingeParams({}, { side, catchMode: 'none' });
      const { bin, lid, dz } = await buildSolids(params);
      const axis = swingAxis(params, 0, 0);
      if (!axis) throw new Error('expected an axis');
      try {
        // All four walls, because the canonical-frame rotation is exactly the
        // kind of mapping that is right in one quadrant and backwards in
        // another.
        const samples = await sweepSwing(bin, lid, axis, dz, [0, 5, 10, 20, 40, 60, 80, 95, 100]);
        const worst = samples.reduce((a, b) => (b.mm3 > a.mm3 ? b : a));
        expect(worst.mm3).toBeLessThan(CONTACT_FLOOR_MM3);
      } finally {
        lid.delete();
      }
    },
    600_000
  );

  it.each<LidRailSide>(['back', 'front', 'left', 'right'])(
    'clears the bin corner where no obstruction narrows the hinge run, on the %s wall',
    async (side) => {
      // A plain box: no cutout or handle to create a genuine obstruction gap,
      // so the run's ends sit at the corner-inset margin on both sides.
      // `CONTACT_FLOOR_MM3` alone would not catch a collision here: it peaks
      // two orders of magnitude below that floor.
      const params = hingeParams({}, { side, catchMode: 'none' });
      const { bin, lid, dz } = await buildSolids(params);
      const axis = swingAxis(params, 0, 0);
      if (!axis) throw new Error('expected an axis');
      try {
        const samples = await sweepSwing(bin, lid, axis, dz, [2, 5, 8, 10, 12, 15, 18, 20, 25, 30]);
        const worst = samples.reduce((a, b) => (b.mm3 > a.mm3 ? b : a));
        expect(worst.mm3).toBeLessThan(CORNER_CONTACT_FLOOR_MM3);
      } finally {
        lid.delete();
      }
    },
    600_000
  );

  it.each<LidRailSide>(['back', 'front', 'left', 'right'])(
    'takes the pin on the %s wall',
    async (side) => {
      const params = hingeParams({}, { side, catchMode: 'none' });
      const { geometry } = planHingeLid(params);
      if (!geometry) throw new Error('expected hinge geometry');
      const { bin, lid, dz } = await buildSolids(params);
      const axis = swingAxis(params, 0, 0);
      if (!axis) throw new Error('expected an axis');
      try {
        // A modelled pin through the finished assembly, not a probe down the
        // bores. This is what caught the bore being cut before its knuckles
        // were fused: the hole was plainly visible from the end of the barrel,
        // and the lid's floor plate lay straight across it.
        const run = geometry.runs[0];
        const blocked = await pinObstructionMm3(
          bin,
          lid,
          axis,
          dz,
          LID_HINGE_PIN_MM / 2,
          run.lo,
          run.hi
        );
        expect(blocked).toBeLessThan(CONTACT_FLOOR_MM3);
      } finally {
        lid.delete();
      }
    },
    600_000
  );

  it.each<LidRailSide>(['back', 'front', 'left', 'right'])(
    'stays coaxial under asymmetric overhang, hinged on the %s wall',
    async (side) => {
      // Overhang moves the OUTER FACE, and the axis is defined as an inset from
      // it — so the bin's barrel and the lid's are each placed from their own
      // frame's face. If those two frames disagreed in sign or magnitude the
      // barrels would sit apart and the pin would not pass, while both parts
      // stayed watertight and the swing stayed clear. Nothing else in the suite
      // asks the question, and the canonical-frame rotation makes it a
      // four-quadrant one.
      //
      // Deliberately asymmetric on BOTH axes: a symmetric overhang leaves the
      // offsets at zero and would pass whatever the sign convention was.
      const params = hingeParams(
        { overhang: { enabled: true, left: 0, right: 2, front: 0, back: 3 } },
        { side, catchMode: 'none' }
      );
      const { geometry } = planHingeLid(params);
      if (!geometry) throw new Error('expected hinge geometry');
      const { bin, lid, dz } = await buildSolids(params);
      // Resolved straight from the overhang rather than read off the
      // pipeline's dimensions, so the probe keeps an opinion of its own about
      // where the faces moved to.
      const shift = overhangExpansion(resolveOverhang(params.overhang));
      const axis = swingAxis(params, shift.offsetX, shift.offsetY);
      if (!axis) throw new Error('expected an axis');
      try {
        const run = geometry.runs[0];
        const blocked = await pinObstructionMm3(
          bin,
          lid,
          axis,
          dz,
          LID_HINGE_PIN_MM / 2,
          run.lo,
          run.hi
        );
        expect(blocked).toBeLessThan(CONTACT_FLOOR_MM3);

        const worst = (await sweepSwing(bin, lid, axis, dz, [0, 20, 60, 95])).reduce((a, b) =>
          b.mm3 > a.mm3 ? b : a
        );
        expect(worst.mm3).toBeLessThan(CONTACT_FLOOR_MM3);
      } finally {
        lid.delete();
      }
    },
    600_000
  );

  it('grows the footprint by the overhang and not by the hinge', async () => {
    // The hinge must add nothing to a footprint the overhang has already
    // widened — the barrel is inset from wherever the face ended up, not hung
    // off the nominal one. The lid's own cross-axis span (Y, for a back-wall
    // hinge) is a deliberate exception: the trim reaches the wall's corners,
    // so the nose there — like everywhere else along the wall — sits
    // `LID_HINGE_FACE_RELIEF_MM` inboard of the friction control, the same
    // relief that keeps the barrel off a boolean-hostile tangent line. A
    // shrink, never a growth, which is what this test guards against.
    const over = { enabled: true, left: 0, right: 2, front: 0, back: 3 };
    const params = hingeParams({ overhang: over }, { side: 'back', catchMode: 'none' });
    const hinged = await meshes(params);
    const plain = await meshes(control(params));
    for (const what of ['bin', 'lid'] as const) {
      const a = boundingBox(hinged[what].vertices);
      const b = boundingBox(plain[what].vertices);
      expect({ what, x: +(a.maxX - a.minX).toFixed(3) }).toEqual({
        what,
        x: +(b.maxX - b.minX).toFixed(3),
      });
      const yShrink = +(b.maxY - b.minY - (a.maxY - a.minY)).toFixed(3);
      expect({ what, yShrink }).toEqual({
        what,
        yShrink: what === 'lid' ? LID_HINGE_FACE_RELIEF_MM : 0,
      });
    }
  }, 600_000);

  it('keeps every hinge part under the top face, so the flipped export lies flat', async () => {
    // The export lays the lid on its top face. Anything above that face in
    // lid-local Z becomes a foot the plate balances on, and the whole plate
    // then prints on supports — which the knuckles (1.4mm) and the stop lobe
    // (2.1mm) did on a base-thickness plate. Stated against the friction
    // control, whose top face IS the plate top by construction.
    const params = hingeParams({}, { side: 'back', catchMode: 'none' });
    const hinged = await meshes(params);
    const plain = await meshes(control(params));
    const top = +boundingBox(plain.lid.vertices).maxZ.toFixed(3);
    expect(+boundingBox(hinged.lid.vertices).maxZ.toFixed(3)).toBe(top);
  }, 600_000);

  it('stays inside the Gridfinity footprint on every wall', async () => {
    // The reason the axis is inset rather than hung off the outside, and the
    // check that keeps it honest. A hinge that grew the footprint would still
    // print, still swing, and still take its pin — and would foul the bin
    // behind it and refuse to seat in its own baseplate cell. Nothing else in
    // the suite would notice.
    //
    // The lid's own footprint on its CROSS axis (perpendicular to the hinge
    // wall — Y for back/front, X for left/right) is the one deliberate
    // exception: the trim reaches the wall's corners too, so the nose sits
    // `LID_HINGE_FACE_RELIEF_MM` inboard of spec there, same as along the
    // rest of the wall. Every other axis, and the bin on every axis, still
    // hits spec exactly.
    for (const side of ['back', 'front', 'left', 'right'] as const) {
      const params = hingeParams({}, { side, catchMode: 'none' });
      const hinged = await meshes(params);
      const plain = await meshes(control(params));

      const spec = {
        x: params.width * params.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE,
        y: params.depth * params.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE,
      };
      const alongX = side === 'back' || side === 'front';
      for (const [what, mesh] of [
        ['bin', hinged.bin],
        ['lid', hinged.lid],
      ] as const) {
        const bb = boundingBox(mesh.vertices);
        const reliefX = what === 'lid' && !alongX ? LID_HINGE_FACE_RELIEF_MM : 0;
        const reliefY = what === 'lid' && alongX ? LID_HINGE_FACE_RELIEF_MM : 0;
        // Against the SPEC, not against the control: the control proves the
        // hinge changed nothing, the spec proves what it did not change was
        // already right. Either alone would pass a pair that agreed and were
        // both oversize.
        expect({ side, what, x: +(bb.maxX - bb.minX).toFixed(3) }).toEqual({
          side,
          what,
          x: +(spec.x - reliefX).toFixed(3),
        });
        expect({ side, what, y: +(bb.maxY - bb.minY).toFixed(3) }).toEqual({
          side,
          what,
          y: +(spec.y - reliefY).toFixed(3),
        });
      }

      // And no taller than the knuckles need. The barrel does rise above the
      // rim — that is the trade the axis placement makes — so this pins HOW
      // MUCH rather than asserting it does not.
      const grew = boundingBox(hinged.bin.vertices).maxZ - boundingBox(plain.bin.vertices).maxZ;
      expect(grew).toBeGreaterThan(0);
      expect(grew).toBeLessThan(4);
    }
  }, 600_000);

  it('welds the knuckles onto the bin, and exports what it previewed', async () => {
    // Two claims, because either alone passes the other's bug.
    //
    // The root volume asks whether the joint is ATTACHED, which nothing else
    // here can see: a knuckle welded to the lip and one hanging clear of it
    // bound the same box, carry the same triangles and displace the same
    // volume. The barrel reaches no bin material on its own — the plan's
    // `rootDepthBelowStopMm` has the arithmetic — so this is not a margin
    // being checked, it is the whole joint.
    //
    // The export height asks whether it SURVIVES. The pass that makes a bin
    // watertight discards stray shells, so a hinge that fails to weld is
    // deleted from the STL while the preview keeps showing it.
    for (const side of ['back', 'front', 'left', 'right'] as const) {
      const params = hingeParams({}, { side, catchMode: 'none' });
      const plain = control(params);

      // Same zone against both solids — the hinge plan defines it, and the
      // control has no plan of its own to ask.
      const rootMm3 = async (p: BinParams): Promise<number> => {
        const { bin, lid } = await buildSolids(p);
        try {
          return await knuckleRootMm3(bin, params);
        } finally {
          lid.delete();
        }
      };
      const bridge = (await rootMm3(params)) - (await rootMm3(plain));
      expect({ side, welded: bridge > 10 }).toEqual({ side, welded: true });

      // Measured on the EXPORT mesh against the export of the same control. The
      // sibling footprint test pins this rise in the preview, and the preview is
      // exactly where a missing hinge still looked right. Not the two meshes
      // against each other: they tessellate at different tolerances, so a
      // barrel's apex lands microns apart between them.
      const top = (p: BinParams): number =>
        boundingBox(getGenerateBin()(p, undefined, true).vertices).maxZ;
      const grew = top(params) - top(plain);
      expect({ side, grew: grew > 3 && grew < 4 }).toEqual({ side, grew: true });
    }
  }, 600_000);

  it('seats shut no worse than the same bin with a friction lid', async () => {
    // Each pair is measured BEFORE the next is built. `getLastSolid` hands back
    // the shape cache's single entry, so generating a second bin disposes the
    // first — holding both and comparing at the end reads a freed handle.
    const measure = async (p: BinParams): Promise<number> => {
      const { bin, lid, dz } = await buildSolids(p);
      try {
        return await seatedOverlapMm3(bin, lid, dz);
      } finally {
        lid.delete();
      }
    };

    const params = hingeParams();
    // Measured on the SOLIDS. `worstSeatInterference` reports ~2.5mm here and
    // is wrong: it pairs column crossings by parity, its own docblock warns
    // that a coincident or tangent face breaks that pairing, and a hinge is
    // cylinders fused into a flat wall. The boolean says the shared volume is
    // zero, and a boolean has no parity to get wrong.
    //
    // Still a DELTA against a control, because a capping lid's lip-in-cavity
    // fit is legitimately not zero on every footprint.
    // The control carries the SAME click rails this design does — see
    // `clickRailControl` — so the question stays only whether the hinge made
    // it worse, not whether working rails engage the lip at all.
    const hinged = await measure(params);
    const plain = await measure(clickRailControl(params));
    expect(hinged).toBeLessThan(plain + CONTACT_FLOOR_MM3);
  }, 600_000);

  it('builds the detent into the lid as real material', async () => {
    // Volume, NOT interference, and the reason is worth recording so nobody
    // spends another afternoon on it: a click rail — which is what a hinged
    // lid's detent is — has clearance from the lip at every height in the
    // MODEL. Measured across all four attachments, a stock `clickRails` lid
    // shares exactly 0mm³ with its bin at every lift from 0 to 2mm, the same
    // as a friction one. The snap is print tolerance and material flex, not
    // modelled overlap, so no boolean probe can tell a lid with a catch from a
    // lid without one.
    //
    // What a boolean CAN see is whether the rail exists. Paired with the
    // placement test below, that is the whole claim this feature makes: the
    // detent is the click-rail geometry the repo already verifies, routed to
    // one wall.
    const volume = async (catchMode: 'none' | 'detent'): Promise<number> => {
      const { buildLid } = await import('./lidBuilder');
      const lid = buildLid(hingeParams({}, { catchMode }));
      try {
        return await solidVolumeMm3(lid);
      } finally {
        lid.delete();
      }
    };
    const bare = await volume('none');
    const caught = await volume('detent');
    expect(caught).toBeGreaterThan(bare);
  }, 600_000);

  it('keeps the detent when a dipped grip sits over it', async () => {
    // The grip goes on the free edge, centred, which is exactly where the
    // detent is.
    const volume = async (catchMode: 'none' | 'detent'): Promise<number> => {
      const { buildLid } = await import('./lidBuilder');
      const lid = buildLid(
        hingeParams(
          {
            lid: {
              ...DEFAULT_BIN_PARAMS.lid,
              grip: {
                ...DEFAULT_BIN_PARAMS.lid.grip,
                mode: 'scallop',
                binDip: true,
                sides: { front: true, back: false, left: false, right: false },
              },
            },
          },
          { side: 'back', catchMode }
        )
      );
      try {
        return await solidVolumeMm3(lid);
      } finally {
        lid.delete();
      }
    };
    expect(await volume('detent')).toBeGreaterThan((await volume('none')) + CONTACT_FLOOR_MM3);
  }, 600_000);

  it.each<[number, number]>([
    [1, 1],
    [2, 2],
  ])(
    'snaps as hard on a %ix%i bin when the lip above the catch is dipped',
    async (width, depth) => {
      // On both walls the dip is wider than the whole catch.
      const catchMm3 = async (binDip: boolean): Promise<number> => {
        const overlap = async (catchMode: 'none' | 'detent'): Promise<number> => {
          const sides = { front: true, back: false, left: false, right: false };
          const grip = { ...DEFAULT_BIN_PARAMS.lid.grip, mode: 'scallop' as const, binDip, sides };
          const params = hingeParams(
            { width, depth, lid: { ...DEFAULT_BIN_PARAMS.lid, grip } },
            { side: 'back', catchMode }
          );
          const { bin, lid, dz } = await buildSolids(params);
          const axis = swingAxis(params, 0, 0);
          if (!axis) throw new Error('expected an axis');
          try {
            return (await sweepSwing(bin, lid, axis, dz, [1]))[0].mm3;
          } finally {
            lid.delete();
          }
        };
        return (await overlap('detent')) - (await overlap('none'));
      };
      const whole = await catchMm3(false);
      expect(whole).toBeGreaterThan(1);
      expect(await catchMm3(true)).toBeGreaterThan(whole * 0.9);
    },
    600_000
  );

  it('is captive — the lid cannot be lifted off', async () => {
    // The property that makes a hinge a hinge, and the one thing here that no
    // other lid in the app does. A friction or click lid comes straight off:
    // its shared volume with the bin is 0mm³ at every lift. A hinged one binds
    // on its own knuckles, and the deeper the lift the worse it binds.
    //
    // Stated as a delta against the same bin with a friction lid, so the figure
    // is the hinge and not the fit around it.
    const atLift = async (params: BinParams, lift: number): Promise<number> => {
      const { bin, lid, dz } = await buildSolids(params);
      try {
        return await seatedOverlapMm3(bin, lid, dz + lift);
      } finally {
        lid.delete();
      }
    };
    const hinged = hingeParams({}, { catchMode: 'none' });
    expect(await atLift(control(hinged), 1)).toBeLessThan(CONTACT_FLOOR_MM3);
    expect(await atLift(hinged, 1)).toBeGreaterThan(20);
  }, 600_000);

  it('puts the detent opposite the hinge, on every wall', async () => {
    // Opposite the AXIS, not on a fixed wall. Hardcoding `front` would put
    // the catch on the hinge itself for a front-hinged lid, where it fights the
    // knuckles instead of holding the free edge.
    const { resolveLidInputs } = await import('@/shared/utils/lidInputs');
    for (const [side, opposite] of [
      ['back', 'front'],
      ['front', 'back'],
      ['left', 'right'],
      ['right', 'left'],
    ] as const) {
      const inputs = resolveLidInputs(hingeParams({}, { side, catchMode: 'detent' }));
      expect({ side, rails: inputs.clickRails }).toEqual({
        side,
        rails: { front: false, back: false, left: false, right: false, [opposite]: true },
      });
    }
  }, 300_000);

  it('builds the magnets catch, on the free edge only', async () => {
    // The catch is the four-corner boss geometry filtered to ONE wall, so the
    // claim has two halves and both need checking: that bosses exist at all,
    // and that they are only where the lid can actually lift. Magnets on the
    // hinge wall would fight the knuckles for the same millimetres and hold
    // nothing the hinge does not already hold absolutely.
    const { retentionMagnetPositions } = await import('@/shared/utils/retentionMagnetPlacement');
    const { retentionMagnetPlacementsFor, retentionMagnetSide } =
      await import('./retentionMagnetGeometry');
    const params = hingeParams({}, { side: 'back', catchMode: 'magnets' });
    const all = retentionMagnetPositions(params.width, params.depth, 42, 42, 8);
    const kept = retentionMagnetPlacementsFor(retentionMagnetSide(params), all, 0, 0);
    expect(all).toHaveLength(4);
    expect(kept).toHaveLength(2);
    // Hinge on the back, so the catch pins the FRONT pair — negative Y.
    for (const p of kept) expect(p.y).toBeLessThan(0);

    // And it reaches the solids: a magnet catch is real material on both parts.
    const { buildLid } = await import('./lidBuilder');
    const withMagnets = buildLid(params);
    const withNone = buildLid(hingeParams({}, { side: 'back', catchMode: 'none' }));
    try {
      expect(await solidVolumeMm3(withMagnets)).toBeGreaterThan(await solidVolumeMm3(withNone));
    } finally {
      withMagnets.delete();
      withNone.delete();
    }
  }, 600_000);

  it('comes to rest at the designed stop, and is clear below it', async () => {
    // A DELTA, which is the only honest way to state a stop. Asserting an
    // absolute interference AT the stop would be meaningless — two faces
    // butting IS the feature — and any constant chosen for it would be
    // reverse-engineered from this run.
    //
    // The lobe's face meets the bin's corner edge-on, so the shared volume
    // grows from nothing rather than jumping: measured 0.0mm³ through 104°,
    // 0.1 at 106, 1.3 at 110, 7.5 at 120. `STOP_CONTACT_FLOOR_MM3` sits in the
    // gap between the sliver below and the real contact above.
    const params = hingeParams({}, { catchMode: 'none' });
    const { bin, lid, dz } = await buildSolids(params);
    const axis = swingAxis(params, 0, 0);
    if (!axis) throw new Error('expected an axis');
    const { geometry } = planHingeLid(params);
    if (!geometry) throw new Error('expected hinge geometry');
    try {
      const clear = await sweepSwing(bin, lid, axis, dz, [geometry.stopAngleDeg - 5]);
      expect(clear[0].mm3).toBeLessThan(STOP_CONTACT_FLOOR_MM3);

      const contact = await firstContactAngle(
        bin,
        lid,
        axis,
        dz,
        [100, 102, 104, 106, 108, 110, 112, 115, 120, 130],
        STOP_CONTACT_FLOOR_MM3
      );
      expect(contact).not.toBeNull();
      if (contact === null) return;
      expect(contact).toBeGreaterThanOrEqual(geometry.stopAngleDeg);
      expect(contact).toBeLessThan(geometry.stopAngleDeg + 10);
    } finally {
      lid.delete();
    }
  }, 600_000);

  it("keeps a tall lid's side walls whole inboard of the hinge wall", async () => {
    // Extra height drops the stop corner far below the axis, which tilts the
    // trim plane toward flat, so unbounded it carves a wedge out of both side
    // walls. The probe is everything inboard of the lid's cavity face, above the
    // rim and below the barrels, against the same lid with no hinge.
    const { box } = await import('brepjs');
    const { buildLid } = await import('./lidBuilder');
    const params = tallHingeParams();
    const axis = swingAxis(params, 0, 0);
    if (!axis) throw new Error('expected an axis');
    const outer = (params.depth * params.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE) / 2;
    const yHi = outer - (LID_CORNER_RADIUS - LID_FIT_CLEARANCE) - 0.05;
    const yLo = yHi - 30;
    const zLo = binLipTopZ(params) + 1;
    const zHi = axis.z - 3.5;
    const xSpan = params.width * params.gridUnitMm + 2;
    const probe = box(xSpan, yHi - yLo, zHi - zLo, {
      at: [0, (yLo + yHi) / 2, (zLo + zHi) / 2],
    });
    const inProbe = async (p: BinParams): Promise<number> => {
      const lid = buildLid(p);
      try {
        return await seatedOverlapMm3(probe, lid, lidZOffset(p));
      } finally {
        lid.delete();
      }
    };
    try {
      const plain = await inProbe(control(params));
      expect(plain).toBeGreaterThan(1000);
      expect(Math.abs((await inProbe(params)) - plain)).toBeLessThan(CONTACT_FLOOR_MM3);
    } finally {
      probe.delete();
    }
  }, 600_000);

  it.each<[string, BinParams]>([
    ['with extra lid height', tallHingeParams()],
    ['under a 3 mm unit', hingeParams({ heightUnitMm: 3, height: 14 }, { catchMode: 'none' })],
    ['under a 5 mm unit', hingeParams({ heightUnitMm: 5, height: 8 }, { catchMode: 'none' })],
  ])(
    'swings clear and stops at the designed stop %s',
    async (_title, params) => {
      const { geometry } = planHingeLid(params);
      if (!geometry) throw new Error('expected hinge geometry');
      const { bin, lid, dz } = await buildSolids(params);
      const axis = swingAxis(params, 0, 0);
      if (!axis) throw new Error('expected an axis');
      try {
        const worst = (
          await sweepSwing(bin, lid, axis, dz, [0, 5, 10, 20, 40, 60, 80, 95, 100])
        ).reduce((a, b) => (b.mm3 > a.mm3 ? b : a));
        expect(worst.mm3).toBeLessThan(CONTACT_FLOOR_MM3);

        const corner = (
          await sweepSwing(bin, lid, axis, dz, [2, 5, 8, 10, 12, 15, 18, 20, 25, 30])
        ).reduce((a, b) => (b.mm3 > a.mm3 ? b : a));
        expect(corner.mm3).toBeLessThan(CORNER_CONTACT_FLOOR_MM3);

        const contact = await firstContactAngle(
          bin,
          lid,
          axis,
          dz,
          [100, 102, 104, 106, 108, 110, 112, 115, 120, 130],
          STOP_CONTACT_FLOOR_MM3
        );
        expect(contact).not.toBeNull();
        if (contact === null) return;
        expect(contact).toBeGreaterThanOrEqual(geometry.stopAngleDeg);
        expect(contact).toBeLessThan(geometry.stopAngleDeg + 10);
      } finally {
        lid.delete();
      }
    },
    600_000
  );

  it('lifts a tall lid out of the latch-side lip instead of dragging across it', async () => {
    // With the axis well above the rim, the plug on the latch wall moves out
    // nearly as fast as it rises and crosses the lip's vertical face within
    // the first two degrees. Sampled finely here because the sweeps above
    // start at 2°, past the whole event. A one-unit-deep bin is the worst
    // case: its latch wall is closest to the axis, and with 50mm of extra
    // height the axis sits higher above the rim than that, so the cut starts
    // at the rim. A taller height unit raises the axis the same way extra
    // height does. A ten-unit-deep lid puts the latch wall further from the
    // axis than the hinge's trim cutters reach.
    const over = { enabled: true, left: 0, right: 2, front: 0, back: 3 };
    const cases: ReadonlyArray<readonly [string, BinParams]> = [
      ['2 deep', { ...tallHingeParams(), depth: 2 }],
      ['1 deep', { ...tallHingeParams(), depth: 1 }],
      [
        '1 deep, 50mm',
        hingeParams(
          { height: 8, depth: 1, lid: { ...DEFAULT_BIN_PARAMS.lid, extraHeightMm: 50 } },
          { catchMode: 'none' }
        ),
      ],
      ['10mm unit', hingeParams({ heightUnitMm: 10, height: 6 }, { catchMode: 'none' })],
      [
        '10 deep',
        hingeParams(
          { height: 8, width: 2, depth: 10, lid: { ...DEFAULT_BIN_PARAMS.lid, extraHeightMm: 20 } },
          { catchMode: 'none' }
        ),
      ],
      ...(['front', 'left', 'right'] as const).map(
        (side) =>
          [
            `${side}, overhung`,
            hingeParams(
              { height: 8, overhang: over, lid: { ...DEFAULT_BIN_PARAMS.lid, extraHeightMm: 20 } },
              { side, catchMode: 'none' }
            ),
          ] as const
      ),
    ];
    for (const [name, params] of cases) {
      const { bin, lid, dz } = await buildSolids(params);
      const shift = overhangExpansion(resolveOverhang(params.overhang));
      const axis = swingAxis(params, shift.offsetX, shift.offsetY);
      if (!axis) throw new Error('expected an axis');
      try {
        const worst = (
          await sweepSwing(bin, lid, axis, dz, [0.25, 0.5, 0.75, 1, 1.5, 2, 3])
        ).reduce((a, b) => (b.mm3 > a.mm3 ? b : a));
        expect(worst.mm3, name).toBeLessThan(CORNER_CONTACT_FLOOR_MM3);
      } finally {
        lid.delete();
      }
    }
  }, 900_000);

  it('builds a snap catch only where the relief leaves its rail a plug to hang from', async () => {
    // The rail hangs from the latch-side plug. Where the axis sits far enough
    // above the rim, the relief takes the plug from under it, and the plan
    // drops the rail rather than leave a loose piece for the export to discard.
    const { getSolids } = await import('brepjs');
    const { buildLid } = await import('./lidBuilder');
    const withCatch = (p: BinParams, catchMode: 'none' | 'detent'): BinParams => ({
      ...p,
      lid: { ...p.lid, hinge: { ...DEFAULT_LID_HINGE_CONFIG, catchMode } },
    });
    const volumes = async (p: BinParams): Promise<{ snap: number; bare: number }> => {
      const snap = buildLid(withCatch(p, 'detent'));
      const bare = buildLid(withCatch(p, 'none'));
      try {
        expect(getSolids(snap)).toHaveLength(1);
        return { snap: await solidVolumeMm3(snap), bare: await solidVolumeMm3(bare) };
      } finally {
        snap.delete();
        bare.delete();
      }
    };
    const fits = await volumes(tallHingeParams());
    expect(fits.snap).toBeGreaterThan(fits.bare + CONTACT_FLOOR_MM3);
    const tooTall = await volumes(
      hingeParams({ height: 8, depth: 1, lid: { ...DEFAULT_BIN_PARAMS.lid, extraHeightMm: 100 } })
    );
    expect(Math.abs(tooTall.snap - tooTall.bare)).toBeLessThan(CONTACT_FLOOR_MM3);
  }, 600_000);

  it('keeps the latch plug seated on the taper unless the cut has to start at the rim', async () => {
    // The relief starts below the taper's foot while the taper face lifts off
    // the lip faster than it moves out, so the lid still seats on it. Measured
    // as the lid inside the lip's taper band on the latch wall, against the
    // same lid with no hinge.
    const { box } = await import('brepjs');
    const { buildLid } = await import('./lidBuilder');
    const taperBand = async (p: BinParams): Promise<number> => {
      const outer = (p.depth * p.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE) / 2;
      const half = (p.width * p.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE) / 2 - 2 * LID_CORNER_RADIUS;
      const top = binLipTopZ(p);
      const band = GRIDFINITY_SPEC.LIP_BIG_TAPER;
      const probe = box(2 * half, band, band - 0.1, {
        at: [0, -outer + band / 2, top - band / 2],
      });
      const lid = buildLid(p);
      try {
        return await seatedOverlapMm3(probe, lid, lidZOffset(p));
      } finally {
        lid.delete();
        probe.delete();
      }
    };
    const footStart = tallHingeParams();
    const kept = await taperBand(footStart);
    expect(kept).toBeGreaterThan(50);
    expect(Math.abs(kept - (await taperBand(control(footStart))))).toBeLessThan(CONTACT_FLOOR_MM3);

    const rimStart = hingeParams(
      { height: 8, depth: 1, lid: { ...DEFAULT_BIN_PARAMS.lid, extraHeightMm: 50 } },
      { catchMode: 'none' }
    );
    expect(await taperBand(rimStart)).toBeLessThan((await taperBand(control(rimStart))) / 2);
  }, 600_000);

  it('closes a tall lid on a raised hinge wall, inside the footprint and lying flat', async () => {
    // The bin's hinge wall rises with the lid so the stop corner, the lobe
    // and the plate keep their stock size. Without it the wall stands open up
    // to the knuckles and the lobes, sized to reach the rim far below, jut out
    // past the back of the bin.
    const { box, intersect } = await import('brepjs');
    const params = tallHingeParams();
    const { geometry } = planHingeLid(params);
    if (!geometry) throw new Error('expected hinge geometry');
    const axis = swingAxis(params, 0, 0);
    if (!axis) throw new Error('expected an axis');
    const { bin, lid, dz } = await buildSolids(params);
    try {
      const outer = (params.depth * params.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE) / 2;
      const run = geometry.runs[0];
      const zLo = binLipTopZ(params) + 0.5;
      const zHi = axis.z - geometry.barrelRadiusMm - geometry.fitMm - 0.2;
      const probe = box(run.hi - run.lo, 2.5, zHi - zLo, {
        at: [(run.lo + run.hi) / 2, outer - 1.25, (zLo + zHi) / 2],
      });
      try {
        const filled = intersect(bin as ValidSolid, probe);
        if (!filled.ok) throw new Error('expected the wall to fill the probe');
        try {
          const share = (await solidVolumeMm3(filled.value)) / (await solidVolumeMm3(probe));
          expect(share).toBeGreaterThan(0.99);
        } finally {
          filled.value.delete();
        }
      } finally {
        probe.delete();
      }

      expect(await seatedOverlapMm3(bin, lid, dz)).toBeLessThan(CONTACT_FLOOR_MM3);
      const blocked = await pinObstructionMm3(
        bin,
        lid,
        axis,
        dz,
        LID_HINGE_PIN_MM / 2,
        run.lo,
        run.hi
      );
      expect(blocked).toBeLessThan(CONTACT_FLOOR_MM3);
    } finally {
      lid.delete();
    }

    const hinged = await meshes(params);
    const plain = await meshes(control(params));
    const spec = {
      x: params.width * params.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE,
      y: params.depth * params.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE,
    };
    for (const [what, mesh, relief] of [
      ['bin', hinged.bin, 0],
      ['lid', hinged.lid, LID_HINGE_FACE_RELIEF_MM],
    ] as const) {
      const bb = boundingBox(mesh.vertices);
      expect({ what, x: +(bb.maxX - bb.minX).toFixed(3) }).toEqual({ what, x: spec.x });
      expect({ what, y: +(bb.maxY - bb.minY).toFixed(3) }).toEqual({
        what,
        y: +(spec.y - relief).toFixed(3),
      });
    }
    expect(+boundingBox(hinged.lid.vertices).maxZ.toFixed(3)).toBe(
      +boundingBox(plain.lid.vertices).maxZ.toFixed(3)
    );
  }, 600_000);

  it('raises the hinge wall only where the rim is, beside a cutout the overhang moved', async () => {
    // An overhang on one end of the hinge wall moves the cavity, and the
    // cutout with it, along the axis. The raised wall has to stop at the
    // cutout's real edges, not where they would be without the overhang. The
    // right wall runs its axis the other way along Y, so it checks the sign.
    const { box, intersect } = await import('brepjs');
    const cutout = {
      enabled: true,
      width: 30,
      depth: 50,
      alignment: 'center' as const,
      offset: 0,
      widthMm: null,
    };
    const cases = [
      {
        side: 'back' as const,
        overhang: { enabled: true, left: 0, right: 4, front: 0, back: 0 },
        // Where a position along the plan's run lands in world coordinates.
        toWorld: (e: number, shift: { offsetX: number }): number => e + shift.offsetX,
      },
      {
        side: 'right' as const,
        overhang: { enabled: true, left: 0, right: 0, front: 0, back: 4 },
        toWorld: (e: number, shift: { offsetY: number }): number => -e + shift.offsetY,
      },
    ];
    for (const c of cases) {
      const params = hingeParams(
        {
          height: 8,
          overhang: c.overhang,
          walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: true, [c.side]: cutout },
          lid: { ...DEFAULT_BIN_PARAMS.lid, extraHeightMm: 20 },
        },
        { side: c.side, catchMode: 'none' }
      );
      const { geometry } = planHingeLid(params);
      if (!geometry) throw new Error('expected hinge geometry');
      expect(geometry.runs).toHaveLength(2);
      // The cutout's real edges, moved by the overhang itself rather than by
      // the plan's own reading of it.
      const shift = overhangExpansion(resolveOverhang(params.overhang));
      const ends = [geometry.runs[0].trimHi, geometry.runs[1].trimLo].map((e) =>
        c.toWorld(e, shift)
      );
      const [edgeLo, edgeHi] = [Math.min(...ends), Math.max(...ends)];
      const axis = swingAxis(params, shift.offsetX, shift.offsetY);
      if (!axis) throw new Error('expected an axis');
      const { bin, lid, dz } = await buildSolids(params);
      const outer = geometry.alongX
        ? (params.depth * params.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE) / 2 + shift.offsetY
        : (params.width * params.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE) / 2 + shift.offsetX;
      const zLo = binLipTopZ(params) + 0.5;
      const zHi = binLipTopZ(params) + geometry.wallRiseMm - 0.5;
      const filled = async (lo: number, hi: number): Promise<number> => {
        const along = (lo + hi) / 2;
        const across = outer - 1.6;
        const probe = geometry.alongX
          ? box(hi - lo, 3, zHi - zLo, { at: [along, across, (zLo + zHi) / 2] })
          : box(3, hi - lo, zHi - zLo, { at: [across, along, (zLo + zHi) / 2] });
        try {
          const shared = intersect(bin as ValidSolid, probe);
          if (!shared.ok) throw new Error('intersect failed');
          try {
            return (await solidVolumeMm3(shared.value)) / (await solidVolumeMm3(probe));
          } finally {
            shared.value.delete();
          }
        } finally {
          probe.delete();
        }
      };
      try {
        expect(await filled(edgeLo + 0.3, edgeHi - 0.3), c.side).toBeLessThan(0.001);
        expect(await filled(edgeLo - 2.3, edgeLo - 0.3), c.side).toBeGreaterThan(0.99);
        expect(await filled(edgeHi + 0.3, edgeHi + 2.3), c.side).toBeGreaterThan(0.99);
        const worst = (await sweepSwing(bin, lid, axis, dz, [0.5, 2, 10, 40, 80, 100])).reduce(
          (a, b) => (b.mm3 > a.mm3 ? b : a)
        );
        expect(worst.mm3, c.side).toBeLessThan(CONTACT_FLOOR_MM3);
        for (const run of geometry.runs) {
          const span = [run.lo, run.hi].map((e) => c.toWorld(e, shift));
          const blocked = await pinObstructionMm3(
            bin,
            lid,
            axis,
            dz,
            LID_HINGE_PIN_MM / 2,
            Math.min(...span),
            Math.max(...span)
          );
          expect(blocked, c.side).toBeLessThan(CONTACT_FLOOR_MM3);
        }
      } finally {
        lid.delete();
      }
    }
  }, 900_000);

  it('steps the raised wall back to the bin wall at 45 degrees under the lip', async () => {
    // The wall reaches further into the cavity than the lip's base, so below
    // the lip it has to slope back at 45° or print over air.
    const { box, intersect } = await import('brepjs');
    const params = tallHingeParams();
    const { geometry } = planHingeLid(params);
    if (!geometry) throw new Error('expected hinge geometry');
    const { bin, lid } = await buildSolids(params);
    lid.delete();
    const outer = (params.depth * params.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE) / 2;
    const lipBase = binLipTopZ(params) - GRIDFINITY_SPEC.LIP_HEIGHT;
    const run = geometry.runs[0];
    const share = async (insetLo: number, insetHi: number, z: number): Promise<number> => {
      const probe = box(10, insetHi - insetLo, 0.2, {
        at: [(run.lo + run.hi) / 2, outer - (insetLo + insetHi) / 2, z],
      });
      try {
        const shared = intersect(bin as ValidSolid, probe);
        if (!shared.ok) throw new Error('intersect failed');
        try {
          return (await solidVolumeMm3(shared.value)) / (await solidVolumeMm3(probe));
        } finally {
          shared.value.delete();
        }
      } finally {
        probe.delete();
      }
    };
    // Half a millimetre under the lip's base the wall's inner face has come
    // back half a millimetre: solid just outboard of that line, open inboard.
    const face = geometry.raisedWallMm - 0.5;
    expect(await share(face - 0.3, face - 0.1, lipBase - 0.5)).toBeGreaterThan(0.99);
    expect(await share(face + 0.1, face + 0.3, lipBase - 0.5)).toBeLessThan(0.001);
  }, 600_000);

  it('keeps the raised wall inside a taper that leans in under the lip', async () => {
    // A wall too short to carry the lip's support skirt leans in from right
    // under the lip, where the raised wall's 45° foot hangs: on the hinge wall,
    // and on the side wall its ends run into. Every slice of the bin down there
    // has to stay inside the same bin without the hinge, or the foot prints
    // over air.
    const { box, getBounds, intersect } = await import('brepjs');
    const taper = {
      enabled: true,
      profile: 'chamfer' as const,
      bandHeight: 9,
      left: 8,
      right: 0,
      front: 0,
      back: 8,
    };
    const params = hingeParams(
      {
        height: 1,
        overhang: { enabled: true, left: 8, right: 0, front: 0, back: 8, taper },
        lid: { ...DEFAULT_BIN_PARAMS.lid, extraHeightMm: 20 },
      },
      { side: 'back', catchMode: 'none' }
    );
    const { geometry } = planHingeLid(params);
    if (!geometry) throw new Error('expected hinge geometry');
    expect(geometry.wallRiseMm).toBeGreaterThan(0);
    const lipBase = binLipTopZ(params) - GRIDFINITY_SPEC.LIP_HEIGHT;
    const depths = [0.3, 0.7, 1.1, 1.5, 1.9];
    const slices = async (p: BinParams): Promise<{ minX: number; maxY: number }[]> => {
      const { bin, lid } = await buildSolids(p);
      lid.delete();
      const out: { minX: number; maxY: number }[] = [];
      for (const d of depths) {
        const slab = box(400, 400, 0.1, { at: [0, 0, lipBase - d] });
        try {
          const shared = intersect(bin as ValidSolid, slab);
          if (!shared.ok) throw new Error(`no bin at ${d}mm under the lip`);
          try {
            const b = getBounds(shared.value);
            out.push({ minX: b.xMin, maxY: b.yMax });
          } finally {
            shared.value.delete();
          }
        } finally {
          slab.delete();
        }
      }
      return out;
    };
    const hinged = await slices(params);
    const plain = await slices(control(params));
    hinged.forEach((s, i) => {
      expect(s.maxY, `back wall, ${depths[i]}mm under the lip`).toBeLessThan(plain[i].maxY + 0.01);
      expect(s.minX, `left wall, ${depths[i]}mm under the lip`).toBeGreaterThan(
        plain[i].minX - 0.01
      );
    });
  }, 600_000);

  it('exports the raised wall and its knuckles with a tall lid', async () => {
    // The export keeps only the outer shell, so anything the wall or a root
    // failed to weld to would drop out of the file while the preview showed it.
    const params = tallHingeParams();
    const { geometry } = planHingeLid(params);
    if (!geometry) throw new Error('expected hinge geometry');
    const exported = (p: BinParams): MeshData => getGenerateBin()(p, undefined, true);
    const tall = exported(params);
    const plain = exported(control(params));
    const along =
      params.width * params.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE - 2 * LID_CORNER_RADIUS;
    const wall = geometry.raisedWallMm * geometry.wallRiseMm * along;
    expect(Math.abs(meshVolume(tall)) - Math.abs(meshVolume(plain))).toBeGreaterThan(wall / 2);
    expect(boundingBox(tall.vertices).maxZ - boundingBox(plain.vertices).maxZ).toBeGreaterThan(
      geometry.wallRiseMm
    );
  }, 600_000);

  it('stops on every wall, not just the one the frame was written for', async () => {
    // The stop is built from two planes through the axis, and both are rotated
    // onto the chosen wall by the same canonical mapping the barrel uses. A
    // sign error there would leave three walls stopping and one swinging free.
    for (const side of ['back', 'front', 'left', 'right'] as const) {
      const params = hingeParams({}, { side, catchMode: 'none' });
      const { bin, lid, dz } = await buildSolids(params);
      const axis = swingAxis(params, 0, 0);
      if (!axis) throw new Error('expected an axis');
      try {
        const contact = await firstContactAngle(
          bin,
          lid,
          axis,
          dz,
          [100, 105, 110, 115, 120, 130],
          STOP_CONTACT_FLOOR_MM3
        );
        expect({ side, stopped: contact !== null }).toEqual({ side, stopped: true });
      } finally {
        lid.delete();
      }
    }
  }, 900_000);
});
