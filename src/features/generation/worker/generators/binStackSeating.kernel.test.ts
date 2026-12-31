// @vitest-environment node
/**
 * What a stack of bins really measures (discussion #2374, fixed in #3525).
 *
 * A reporter's calculator put the bin-to-bin junction at 4.87-5.40mm and varied
 * it by configuration; the tool used to answer a flat 4.30mm at every height,
 * on the grounds that the socket bottoms out on the lip and cannot sink
 * further. Both were arguments rather than measurements, and every mesh check
 * passed either way.
 *
 * Mating the two solids says both were partly right. The junction IS one
 * constant, as the tool argued — it does not move with bin height, footprint or
 * height unit, so a per-configuration constant cannot be describing it. But the
 * constant is 4.75mm: the foot's flare and the lip's funnel are parallel 45
 * degree surfaces that mate face to face, so the bin above settles one whole
 * BASE profile below the lip top, not one lip.
 *
 * The value is stated below as a measurement and never derived. Recomputing it
 * from the socket and lip profiles would only prove the arithmetic
 * self-consistent — the trap that left the question open for two rounds — so the
 * point of these cases is that a number read off the assembled solids agrees with
 * `STACK_JUNCTION_MM`.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import type { BinParams, Cutout, LipTipStyle } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { STACK_JUNCTION_MM, stackPitchMm, stackedTotalMm } from '@/shared/utils/heightUnits';
import { initTestKernel } from '@/test/initTestKernel';
import { stackSeat } from './__kernel-tests__/binStacking';
import { boxPocket } from './__kernel-tests__/boxPocket';
import { initMeshEngine } from './__kernel-tests__/meshEngine';
import { prepareMeshImprints } from './meshImprint';
import {
  assertWatertight,
  columnCrossings,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { compartmentInterior, dividerConstruction } from '@/shared/utils/compartmentCavities';
import { drawerCeilingFit } from '@/shared/utils/drawerCeiling';
import { binId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin, Layer } from '@/core/types';
import { createTestBin } from '@/test/createTestBin';

let generateBin: (params: BinParams, onProgress: undefined, forExport: boolean) => MeshData;

beforeAll(async () => {
  await initTestKernel();
  await initMeshEngine();
  generateBin = (await import('./binOrchestrator')).generateBin;
}, 60000);

/**
 * The junction the assembled pair actually comes to rest at, in mm. Measured
 * across every case below and unchanging; update it only from a fresh sweep,
 * never from `STACK_JUNCTION_MM` — the two agreeing is the assertion.
 */
const JUNCTION_MM = 4.75;

/**
 * Tessellation slack, in mm. The contact is taper-on-taper, so both faces are
 * planar and the read is near-exact; this leaves room for corner faceting
 * without admitting the 0.45mm the old readout was out by.
 */
const TOLERANCE_MM = 0.05;

interface Spec {
  width?: number;
  depth?: number;
  height?: number;
  heightUnitMm?: number;
  stackingLip?: boolean;
  lipTip?: LipTipStyle;
  compartments?: Partial<BinParams['compartments']>;
  wallThickness?: number;
  extraWallHeightMm?: number;
  /** The recess that a solid bin asks for; a bin without this is hollow. */
  solidTopOffset?: number;
  flat?: boolean;
  pockets?: Pick<BinParams, 'cutouts' | 'meshAssets'>;
}

const cache = new Map<string, MeshData>();

function bin(spec: Spec = {}): MeshData {
  const {
    width = 2,
    depth = 2,
    height = 3,
    heightUnitMm = 7,
    stackingLip = true,
    lipTip = 'sharp',
    compartments = {},
    wallThickness = DEFAULT_BIN_PARAMS.wallThickness,
    extraWallHeightMm = 0,
    solidTopOffset,
    flat = false,
    pockets,
  } = spec;
  const solid = solidTopOffset !== undefined;
  const variant = JSON.stringify([
    compartments,
    wallThickness,
    extraWallHeightMm,
    solidTopOffset,
    flat,
    pockets?.cutouts,
  ]);
  const key = `${width}x${depth}x${height}/${heightUnitMm}/${stackingLip}/${lipTip}/${variant}`;
  let mesh = cache.get(key);
  if (!mesh) {
    // Export fidelity, not preview: the preview path meshes the base socket
    // separately and concatenates it, and the surviving coincident
    // socket-top/floor-bottom faces flip `verticalSolidSpans`' enter/exit
    // parity. The probe then reads the cavity as solid and the joint as 5.00.
    mesh = generateBin(
      {
        ...DEFAULT_BIN_PARAMS,
        width,
        depth,
        height,
        heightUnitMm,
        style: solid ? 'solid' : DEFAULT_BIN_PARAMS.style,
        base: {
          ...DEFAULT_BIN_PARAMS.base,
          stackingLip,
          lipTip,
          solid,
          style: flat ? 'flat' : 'standard',
        },
        cutoutConfig: { ...DEFAULT_BIN_PARAMS.cutoutConfig, topOffset: solidTopOffset ?? 0 },
        extraWallHeightMm,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, ...compartments },
        wallThickness,
        ...pockets,
      },
      undefined,
      true
    );
    cache.set(key, mesh);
  }
  return mesh;
}

/**
 * Sweep step for the invariance cases, in mm. The joint is a full-face mate
 * around the whole perimeter, so hundreds of columns read the same depth and a
 * coarse grid still lands on it — worth 4x the sweep cost on a shard whose
 * neighbours run near their timeouts. The primary measurement below keeps the
 * default fine step, where the exact number is what is being claimed.
 */
const COARSE_STEP_MM = 4;

const junctionOf = (spec: Spec = {}, step?: number): number => {
  const mesh = bin(spec);
  return stackSeat(mesh, mesh, undefined, step).junctionMm;
};

describe('bin-on-bin stacking (#2374)', () => {
  it('sees one bin sink into the next', () => {
    // Baseline: if this fails the probe is wrong, not the geometry. A bin that
    // perched on the rim instead of nesting would add its whole printed height.
    const mesh = bin();
    const seat = stackSeat(mesh, mesh);
    expect(Number.isFinite(seat.junctionMm)).toBe(true);
    expect(seat.junctionMm).toBeGreaterThan(0);
    expect(seat.pitchMm).toBeLessThan(seat.totalMm / 2);
  }, 180000);

  it('makes the same joint at every height, footprint and height unit', () => {
    // The discriminating case, and the reporter's calculator fails it: one
    // physical joint reads one number, so a constant per configuration — 5.40
    // for halves, 4.87 for quarters, 5.00 for thirds — cannot be describing it.
    // One case per axis the junction could plausibly depend on: body height,
    // footprint, and a non-standard unit. Intermediate sizes are the same
    // geometry extruded further and were measured at 4.5 too.
    const cases: Spec[] = [
      { height: 12 },
      { width: 1, depth: 1 },
      { width: 3, depth: 2, height: 4 },
      { heightUnitMm: 4.37 },
    ];
    for (const spec of cases) {
      expect(junctionOf(spec, COARSE_STEP_MM), JSON.stringify(spec)).toBeCloseTo(JUNCTION_MM, 1);
    }
  }, 600000);

  // The tip treatment takes LIP_TIP_MM (or, for `flat`, LIP_TIP_FLAT_MM) off the
  // peak so the top layer has a real perimeter to print instead of a knife edge.
  // The mating faces are parallel 45 degree chamfers, so shortening the lip
  // cannot let the bin above settle lower — it only shortens the contact band.
  //
  // PITCH is the claim, not junction: the foot's flare mates the funnel below
  // the treated zone, so the bin above comes to rest at the same absolute height
  // and adds the same millimetres to a stack — which is what the readouts quote
  // and what lets a finished bin stack with anyone else's. `junctionMm`
  // necessarily moves, because it is measured from a peak the treatment
  // deliberately lowers; asserting it here would be asserting the treatment did
  // not happen.
  //
  // Fine step on purpose. The coarse grid lands columns on the rounded corner
  // and reads a junction a millimetre off, which is harmless for a full-face
  // mate and not for this.
  it('stacks at the same pitch whatever finish the lip peak carries', () => {
    const sharpPitch = stackSeat(bin(), bin()).pitchMm;
    for (const lipTip of ['round', 'chamfer', 'flat'] as const) {
      const mesh = bin({ lipTip });
      expect(stackSeat(mesh, mesh).pitchMm, lipTip).toBeCloseTo(sharpPitch, 1);
    }
  }, 600000);

  it('rests where STACK_JUNCTION_MM says it does', () => {
    // Measurement against the constant the app derives from the profiles. These
    // are computed two different ways on purpose: if the profiles move and the
    // derivation does not follow, this is what notices.
    expect(STACK_JUNCTION_MM).toBeCloseTo(JUNCTION_MM, 2);
    expect(junctionOf()).toBeCloseTo(STACK_JUNCTION_MM, 1);
  }, 180000);

  it('reaches the total the inspector prints', () => {
    // What a caliper reads against what the panel says, for one junction.
    const seat = stackSeat(bin(), bin());
    expect(seat.pitchMm).toBeCloseTo(stackPitchMm(3, 7), 1);
    expect(seat.totalMm).toBeCloseTo(stackedTotalMm(3, 7, 2), 1);
    expect(Math.abs(stackedTotalMm(3, 7, 2) - seat.totalMm)).toBeLessThan(TOLERANCE_MM);
  }, 180000);

  it('does not make that joint without a lip to nest into', () => {
    // Control: the probe reads the joint rather than returning a constant.
    expect(junctionOf({ stackingLip: false })).toBeLessThan(JUNCTION_MM - 0.5);
  }, 180000);
});

describe('a bin on a bin with dividers', () => {
  const HEIGHT = 4;
  const WALL_TOP = HEIGHT * 7;
  const TYPED_FULL = WALL_TOP - GRIDFINITY_SPEC.SOCKET_HEIGHT;
  const cut = { cols: 2, rows: 1, cells: [0, 1] };
  const walls = { cols: 2, rows: 2, cells: [0, 0, 0, 1] };

  const dividerTop = (mesh: MeshData): number =>
    columnCrossings(mesh, 0.3, 15.3).at(-1) ?? Number.NaN;

  it.each([
    ['3x1', { cols: 3, rows: 1, cells: [0, 1, 2] }],
    ['3x3', { cols: 3, rows: 3, cells: [0, 1, 2, 3, 4, 5, 6, 7, 8] }],
  ])(
    'rests on the lip over %s compartments',
    (_name, compartments) => {
      const lower = bin({ height: HEIGHT, compartments });
      assertWatertight(lower);
      const plain = bin({ height: HEIGHT });
      expect(stackSeat(plain, lower).junctionMm).toBeCloseTo(JUNCTION_MM, 1);
    },
    180000
  );

  it.each([
    ['cut', cut],
    ['walls', walls],
  ] as const)(
    'ends Auto dividers under the feet and typed ones at the wall top, made as %s',
    (construction, grid) => {
      const compartments = { ...grid, cells: [...grid.cells] };
      const params = {
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        depth: 2,
        height: HEIGHT,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, ...compartments },
      };
      expect(dividerConstruction(params, compartmentInterior(params))).toBe(construction);

      const auto = bin({ height: HEIGHT, compartments });
      const typed = bin({
        height: HEIGHT,
        compartments: { ...compartments, dividerHeight: TYPED_FULL },
      });
      expect(dividerTop(auto)).toBeCloseTo(WALL_TOP - GRIDFINITY_SPEC.LIP_SMALL_TAPER, 3);
      expect(dividerTop(typed)).toBeCloseTo(WALL_TOP, 3);
      assertWatertight(auto);
      assertWatertight(typed);
    },
    180000
  );

  it('ends dividers at the rim without a lip', () => {
    const lipless = bin({ height: HEIGHT, stackingLip: false, compartments: cut });
    expect(dividerTop(lipless)).toBeCloseTo(WALL_TOP, 3);
    assertWatertight(lipless);
  }, 180000);

  it('lowers the dividers of a thick-walled bin', () => {
    const thick = bin({ height: HEIGHT, compartments: cut, wallThickness: 4 });
    expect(dividerTop(thick)).toBeCloseTo(WALL_TOP - GRIDFINITY_SPEC.LIP_SMALL_TAPER, 3);
    assertWatertight(thick);
  }, 180000);
});

/**
 * The layout's drawer-ceiling check answers the same question one level up:
 * how tall does a COLUMN of these stand in the drawer. Its arithmetic is the
 * same family as the readouts above, so asserting it against `stackedTotalMm`
 * would only prove two copies agree. These cases measure the assembled solids
 * and compare the ceiling model to that.
 */
describe('drawer ceiling against mated solids', () => {
  const LAYERS: Layer[] = [
    { id: layerId('l1'), name: 'l1', height: heightUnits(3) },
    { id: layerId('l2'), name: 'l2', height: heightUnits(3) },
    { id: layerId('l3'), name: 'l3', height: heightUnits(3) },
  ];
  const PLAIN_PLATE = { magnetHoles: false, magnetDepth: 2.4 };

  /** A column of `count` identical 2x2x3u bins, bottom layer first. */
  function column(count: number): Bin[] {
    return LAYERS.slice(0, count).map((layer, i) =>
      createTestBin({
        id: binId(`stack-${String(i)}`),
        layerId: layer.id,
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
      })
    );
  }

  function modelTallestMm(count: number): number {
    const fit = drawerCeilingFit({
      bins: column(count),
      layers: LAYERS,
      heightUnitMm: 7,
      plate: PLAIN_PLATE,
      // Well clear of the stack: the ceiling only has to admit a measurement,
      // and `tallestMm` is what is under test, not the verdict.
      ceilingMm: 1000,
    });
    if (fit === null) throw new Error('ceiling model returned null for a measured drawer');
    return fit.tallestMm;
  }

  it('measures a two-bin column at the height the solids come to rest at', () => {
    const seat = stackSeat(bin(), bin());
    expect(modelTallestMm(2)).toBeCloseTo(seat.totalMm, 1);
    expect(Math.abs(modelTallestMm(2) - seat.totalMm)).toBeLessThan(TOLERANCE_MM);
  }, 180000);

  it('keeps agreeing as the column grows', () => {
    // Each further bin adds exactly the measured pitch, so a model that summed
    // printed heights would drift by one junction per bin and this is where it
    // shows. Chaining the measured pitch rather than re-mating three solids
    // keeps the case inside the shard's budget.
    const seat = stackSeat(bin(), bin());
    const measuredThree = seat.totalMm + seat.pitchMm;
    expect(modelTallestMm(3)).toBeCloseTo(measuredThree, 1);
    // The naive sum is wrong by two junction shortfalls — comfortably outside
    // the tolerance above, which is what makes the agreement meaningful.
    const naive = 3 * (3 * 7 + 4.3);
    expect(Math.abs(naive - measuredThree)).toBeGreaterThan(TOLERANCE_MM * 10);
  }, 180000);

  it('reports a single bin at its printed height', () => {
    const seat = stackSeat(bin(), bin());
    // One bin adds a whole printed height; the pair adds one pitch on top.
    expect(modelTallestMm(1)).toBeCloseTo(seat.totalMm - seat.pitchMm, 1);
  }, 180000);
});

describe('a bin on a solid bin', () => {
  const HEIGHT = 3;
  const WALL_TOP = HEIGHT * 7;
  const SEAT_MM = GRIDFINITY_SPEC.LIP_SMALL_TAPER;
  const fillTop = (mesh: MeshData): number => columnCrossings(mesh, 0.3, 15.3).at(-1) ?? Number.NaN;

  it.each([
    ['1.2 mm walls', {}],
    ['4 mm walls', { wallThickness: 4 }],
  ])(
    'rests on the lip and not on the fill, with %s',
    (_name, spec) => {
      const lower = bin({ height: HEIGHT, solidTopOffset: 0, ...spec });
      assertWatertight(lower);
      expect(stackSeat(bin({ height: HEIGHT }), lower).junctionMm).toBeCloseTo(JUNCTION_MM, 1);
    },
    180000
  );

  it.each([
    ['no recess', { solidTopOffset: 0 }, WALL_TOP - SEAT_MM],
    ['a recess under the seat', { solidTopOffset: 0.5 }, WALL_TOP - SEAT_MM],
    ['a deeper recess', { solidTopOffset: 3 }, WALL_TOP - 3],
    ['no lip', { solidTopOffset: 0, stackingLip: false }, WALL_TOP],
    [
      'part of the seat in extra wall',
      { solidTopOffset: 0, extraWallHeightMm: 0.5 },
      WALL_TOP - 0.2,
    ],
    ['walls that rise past the seat', { solidTopOffset: 0, extraWallHeightMm: 5 }, WALL_TOP],
  ] as const)(
    'ends the fill where the foot above has room, with %s',
    (_name, spec, top) => {
      const mesh = bin({ height: HEIGHT, ...spec });
      assertWatertight(mesh);
      expect(fillTop(mesh)).toBeCloseTo(top, 3);
    },
    180000
  );

  // Every pocket goes down with the fill, so the floors that a set depth leaves
  // are the ones to watch.
  describe('keeps the floor of a pocket', () => {
    const FEET = GRIDFINITY_SPEC.SOCKET_HEIGHT;
    const at = (cutDepth: number, shape: Cutout['shape'] = 'rectangle'): Cutout => ({
      id: 'pocket',
      shape,
      x: 30.75,
      y: 35.75,
      width: 20,
      depth: 10,
      cutDepth,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
      ...(shape === 'mesh' ? { meshId: 'tool' } : {}),
    });
    /** Every surface over the seam between two feet, under the pocket's middle. */
    const surfaces = (spec: Spec): number[] => columnCrossings(bin(spec), 0.07, 0.11);

    it.each([
      ['takes its set depth where the floor stays thick', 15, WALL_TOP - SEAT_MM - 15],
      ['keeps the thinnest floor in place of a thinner one', 20, 0.6],
      ['keeps a floor where the fill alone would leave none', 20.5, 0.6],
    ])('on a flat base: %s', (_name, cutDepth, floor) => {
      const spec = { solidTopOffset: 0, flat: true, pockets: { cutouts: [at(cutDepth)] } };
      expect(surfaces(spec)).toEqual([expect.closeTo(0, 3), expect.closeTo(floor, 3)]);
      assertWatertight(bin(spec));
    });

    it('opens the underside of a flat base for a pocket as deep as the walls', () => {
      const spec = { solidTopOffset: 0, flat: true, pockets: { cutouts: [at(WALL_TOP)] } };
      expect(surfaces(spec)).toEqual([]);
      assertWatertight(bin(spec));
    });

    it.each([
      ['a drawn pocket', 'rectangle'],
      ['an imported shape', 'mesh'],
    ] as const)('over the gap between two feet, for %s', async (_name, shape) => {
      const { meshAssets } = await boxPocket();
      const cutouts = [at(WALL_TOP - FEET - 0.3, shape)];
      await prepareMeshImprints({ ...DEFAULT_BIN_PARAMS, cutouts, meshAssets });
      const spec = { solidTopOffset: 0, pockets: { cutouts, meshAssets } };
      expect(surfaces(spec).at(-1)).toBeCloseTo(FEET + 0.6, 2);
      expect(surfaces(spec)).toHaveLength(2);
      assertWatertight(bin(spec));
    });
  });
});
