// @vitest-environment node
/**
 * Geometry validation for mount-down screw holes.
 *
 * Locks the two things a bounding box alone would not catch: that the plate
 * actually grows by the resolved pad when a screw falls back to the pocket
 * floor, and that a floor-sited screw does NOT floor every cell: only the ones
 * carrying a screw keep material, so the plate costs a few pads rather than a
 * full floor.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBaseplate } from './__kernel-tests__/wasmInit';
import {
  assertStructurallyValid,
  boundingBox,
  isSolidThrough,
  verticalSolidSpans,
} from './__kernel-tests__/meshAssertions';
import type { MeshData } from '@/features/generation/bridge/types';
import { HOLE_OFFSET } from './generatorTypes';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { ScrewHoleParams } from '@/core/types/baseplate';
import { mm } from '@/core/types';
import {
  resolveScrewHeadDiameter,
  SCREW_MARGIN_MIN_WALL_MM,
  screwPadThicknessMm,
} from '@/shared/generation/screwHolePlan';
import { planBaseplateScrewHoles, screwPlacementFor } from '@/shared/generation/screwHolePlacement';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { buildFullParams } from '@/features/baseplate/utils/buildFullParams';
import {
  computeBaseplateTiling,
  pieceToBaseplateParams,
} from '@/features/baseplate/utils/splitPlanner';
import { cornerCutVertices } from '@/shared/utils/cornerCutOutline';
import { PLATE_PROFILE_HEIGHT } from './generatorTypes';
import { CANCEL_EPSILON } from './directMeshBuilder';
import type { generateBaseplateDirect as GenerateBaseplateDirect } from './baseplateDirectMesh';

let generateBaseplateDirect: typeof GenerateBaseplateDirect;

beforeAll(async () => {
  await initBrepjs();
  generateBaseplateDirect = (await import('./baseplateDirectMesh')).generateBaseplateDirect;
}, 30_000);

const NO_OP = (): void => {};

const SCREWS: ScrewHoleParams = {
  enabled: true,
  diameter: mm(3.4),
  headStyle: 'countersink',
};

const SCREW_HEAD_RADIUS = resolveScrewHeadDiameter('countersink') / 2;

const defaults = (overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams => ({
  width: 3,
  depth: 3,
  gridUnitMm: 42,
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'end',
  fractionalEdgeY: 'end',
  lightweight: false,
  ...overrides,
});

describe('baseplate mount-down screw holes (#3425)', () => {
  it('generates a valid plate with floor-sited screws', () => {
    const pad = screwPadThicknessMm(SCREWS, 0);
    const result = getGenerateBaseplate()(
      defaults({ screwHoles: SCREWS, screwPadThicknessMm: pad }),
      NO_OP,
      true
    );
    assertStructurallyValid(result);
    expect(result.triangleCount).toBeGreaterThan(0);
  });

  it('grows the plate by exactly the resolved pad', () => {
    // A 2.3mm countersink cannot recess into a through-cut plate, so the slab
    // has to gain recess + retain before a floor screw is even possible.
    const pad = screwPadThicknessMm(SCREWS, 0);
    expect(pad).toBeCloseTo(3.1, 6);

    const plain = getGenerateBaseplate()(defaults(), NO_OP, true);
    const screwed = getGenerateBaseplate()(
      defaults({ screwHoles: SCREWS, screwPadThicknessMm: pad }),
      NO_OP,
      true
    );

    const plainZ = boundingBox(plain.vertices);
    const screwedZ = boundingBox(screwed.vertices);
    expect(plainZ.maxZ - plainZ.minZ).toBeCloseTo(PLATE_PROFILE_HEIGHT, 1);
    expect(screwedZ.maxZ - screwedZ.minZ).toBeCloseTo(PLATE_PROFILE_HEIGHT + pad, 1);
  });

  it('adds geometry rather than silently doing nothing', () => {
    const pad = screwPadThicknessMm(SCREWS, 0);
    const plain = getGenerateBaseplate()(defaults(), NO_OP, true);
    const screwed = getGenerateBaseplate()(
      defaults({ screwHoles: SCREWS, screwPadThicknessMm: pad }),
      NO_OP,
      true
    );
    expect(screwed.triangleCount).toBeGreaterThan(plain.triangleCount);
  });

  it('floors only the screw-bearing cells, not the whole plate', () => {
    // The distinguishing signal: a plate floored everywhere has far more
    // underside geometry than one where four pads sit in an otherwise
    // through-cut lattice. Compare against an explicit solid floor of the same
    // depth, which is the "floor every cell" shape.
    const pad = screwPadThicknessMm(SCREWS, 0);
    const screwed = getGenerateBaseplate()(
      defaults({ screwHoles: SCREWS, screwPadThicknessMm: pad }),
      NO_OP,
      true
    );
    const fullyFloored = getGenerateBaseplate()(
      defaults({ solidFloor: true, solidFloorThickness: pad }),
      NO_OP,
      true
    );
    expect(screwed.triangleCount).toBeGreaterThan(fullyFloored.triangleCount);
  });

  it('keeps screws in the margin when the padding is wide enough', () => {
    // A wide solid band hosts the head at full plate height, so the pad is zero
    // and the plate is exactly as tall as an unscrewed one.
    const padded = defaults({
      paddingLeft: 14,
      paddingRight: 14,
      paddingFront: 14,
      paddingBack: 14,
    });
    const result = getGenerateBaseplate()(
      { ...padded, screwHoles: SCREWS, screwPadThicknessMm: 0 },
      NO_OP,
      true
    );
    assertStructurallyValid(result);
    const bb = boundingBox(result.vertices);
    expect(bb.maxZ - bb.minZ).toBeCloseTo(PLATE_PROFILE_HEIGHT, 1);
  });

  it('cross-cuts a screw cell into corner boss pads instead of a full floor', () => {
    // With magnets off and lightweight on (the stored default), a screw cell's
    // floor is hollowed like a magnet plate's: corner pads survive, the cross
    // is void. Probed, not counted — a triangle count cannot tell a pad from a
    // membrane.
    // The export mesh sits bottom-at-Z=0 growing up and XY-centred, so every
    // band below derives from the bounding box rather than the BREP build's
    // top-at-0 convention.
    const pad = screwPadThicknessMm(SCREWS, 0);
    const result = getGenerateBaseplate()(
      defaults({ lightweight: true, screwHoles: SCREWS, screwPadThicknessMm: pad }),
      NO_OP,
      true
    );
    assertStructurallyValid(result);
    const bb = boundingBox(result.vertices);

    // Bottom-left screw cell: the screw snaps to the magnet position nearest
    // the plate corner, cell-local (-13, -13). The pad band around it spans
    // |8..18.05| on both axes (offset 13 − head r 4 − margin 1, relief
    // 21 − POCKET_INSET_BOT). Probe just inside the pad, clear of the ø8 recess: the
    // pad slab spans the bottom `pad` mm of the plate.
    const cellCx = bb.minX + 21;
    const cellCy = bb.minY + 21;
    expect(
      isSolidThrough(result, cellCx - 9.75, cellCy - 9.75, bb.minZ + 0.02, bb.minZ + pad - 0.02)
    ).toBe(true);

    // The cross centre of the same cell is void top to bottom: the pocket sits
    // above the (removed) floor, so the ray misses the mesh entirely.
    expect(verticalSolidSpans(result, cellCx + 0.37, cellCy + 0.61)).toEqual([]);

    // A screwless cell has no floor at all — its would-be pad point is void.
    const midCx = bb.minX + 63;
    expect(verticalSolidSpans(result, midCx - 9.75, cellCy - 9.75)).toEqual([]);
  });

  it('keeps the full floor when lightweight is explicitly off', () => {
    const pad = screwPadThicknessMm(SCREWS, 0);
    const result = getGenerateBaseplate()(
      defaults({ lightweight: false, screwHoles: SCREWS, screwPadThicknessMm: pad }),
      NO_OP,
      true
    );
    const bb = boundingBox(result.vertices);
    expect(
      isSolidThrough(result, bb.minX + 21.37, bb.minY + 21.61, bb.minZ + 0.02, bb.minZ + pad - 0.02)
    ).toBe(true);
  });

  it('keeps the full floor in the draft fast path', () => {
    const pad = screwPadThicknessMm(SCREWS, 0);
    const result = getGenerateBaseplate()(
      defaults({ lightweight: true, screwHoles: SCREWS, screwPadThicknessMm: pad }),
      NO_OP,
      true,
      undefined,
      true
    );
    const bb = boundingBox(result.vertices);
    expect(
      isSolidThrough(result, bb.minX + 21.37, bb.minY + 21.61, bb.minZ + 0.02, bb.minZ + pad - 0.02)
    ).toBe(true);
  });

  it('never intrudes into the bin-seating volume (whole-footprint sweep)', () => {
    // The top PLATE_PROFILE_HEIGHT of the plate is where a bin's foot sits. Sweep the
    // whole footprint and require the screwed plate to carry no more solid in
    // that band than an unscrewed one anywhere — an aimed probe at a suspected
    // spot is exactly the check taught us not to trust. Each mesh's band
    // is measured from its own top: the screwed plate is `pad` taller, but the
    // socket is always its top PLATE_PROFILE_HEIGHT.
    const pad = screwPadThicknessMm(SCREWS, 0);
    const plain = getGenerateBaseplate()(defaults({ lightweight: true }), NO_OP, true);
    const screwed = getGenerateBaseplate()(
      defaults({ lightweight: true, screwHoles: SCREWS, screwPadThicknessMm: pad }),
      NO_OP,
      true
    );
    const solidInSeatBand = (mesh: typeof plain, topZ: number, x: number, y: number): number => {
      const bandLo = topZ - PLATE_PROFILE_HEIGHT + 0.05;
      const bandHi = topZ - 0.05;
      return verticalSolidSpans(mesh, x, y).reduce(
        (sum, [lo, hi]) => sum + Math.max(0, Math.min(hi, bandHi) - Math.max(lo, bandLo)),
        0
      );
    };
    const plainTop = boundingBox(plain.vertices).maxZ;
    const screwedTop = boundingBox(screwed.vertices).maxZ;

    const bb = boundingBox(plain.vertices);
    let worst = 0;
    let deepestSolid = 0;
    // 0.37/0.61 offsets keep sample columns off grid lines and face planes,
    // where the ray helper warns parity breaks.
    for (let x = bb.minX + 0.37; x < bb.maxX; x += 4.3) {
      for (let y = bb.minY + 0.61; y < bb.maxY; y += 4.3) {
        const inBand = solidInSeatBand(screwed, screwedTop, x, y);
        deepestSolid = Math.max(deepestSolid, inBand);
        worst = Math.max(worst, inBand - solidInSeatBand(plain, plainTop, x, y));
      }
    }
    expect(worst).toBeLessThanOrEqual(0.06);
    // Anti-vacuity: socket walls must register in the band, or the sweep is
    // silently probing air (which is how its first version passed).
    expect(deepestSolid).toBeGreaterThan(4);
  });

  it('opens magnet-plate cross voids through the deeper screw-pad floor (no sealed membrane)', () => {
    // A magnet+screw plate's floor is the magnet floor plus the pad shortfall.
    // The cross cut used to stop at the magnet floor, leaving a 0.6mm membrane
    // sealing every void from below; the ray at a cross centre must now miss
    // the mesh entirely.
    const magnetFloor = 0.5 + 2;
    const pad = screwPadThicknessMm(SCREWS, magnetFloor, { diameterMm: 6.5, depthMm: 2 });
    const result = getGenerateBaseplate()(
      defaults({
        magnetHoles: true,
        lightweight: true,
        screwHoles: SCREWS,
        screwPadThicknessMm: pad,
      }),
      NO_OP,
      true
    );
    const bb = boundingBox(result.vertices);
    expect(verticalSolidSpans(result, bb.minX + 63.37, bb.minY + 63.61)).toEqual([]);
  });

  it('costs a magnet plate only the shortfall over its existing floor', () => {
    // The magnet floor already covers most of the recess, so the plate grows by
    // 0.6mm rather than 3.1mm.
    const magnetFloor = 0.5 + 2;
    const pad = screwPadThicknessMm(SCREWS, magnetFloor, { diameterMm: 6.5, depthMm: 2 });
    expect(pad).toBeCloseTo(0.6, 6);

    const result = getGenerateBaseplate()(
      defaults({
        magnetHoles: true,
        lightweight: true,
        screwHoles: SCREWS,
        screwPadThicknessMm: pad,
      }),
      NO_OP,
      true
    );
    assertStructurallyValid(result);
    const bb = boundingBox(result.vertices);
    expect(bb.maxZ - bb.minZ).toBeCloseTo(PLATE_PROFILE_HEIGHT + magnetFloor + pad, 1);
  });
});

describe('a margin screw recessed deeper than the stock plate', () => {
  it('keeps a retaining shoulder under every counterbore', () => {
    // A 6mm counterbore rides 14mm margins by width alone; the plate has to
    // stay tall enough that the pocket stops short of the underside.
    const deep: ScrewHoleParams = {
      enabled: true,
      diameter: mm(3.4),
      headStyle: 'counterbore',
      counterboreDepth: mm(6),
    };
    const params = buildFullParams(
      {
        ...DEFAULT_BASEPLATE_PARAMS,
        paddingLeft: mm(14),
        paddingRight: mm(14),
        paddingFront: mm(14),
        paddingBack: mm(14),
        lightweight: false,
        screwHoles: deep,
      },
      4,
      4,
      42,
      'end',
      'end',
      0.4,
      undefined,
      undefined,
      42,
      0,
      0,
      false,
      { widthMm: 256, depthMm: 256 }
    );
    const holes = planBaseplateScrewHoles(deep, params, screwPlacementFor(deep, params));
    expect(holes).toHaveLength(4);
    expect(holes.every((h) => h.site === 'margin')).toBe(true);

    const mesh = getGenerateBaseplate()(params, NO_OP, true);
    assertStructurallyValid(mesh);
    const top = boundingBox(mesh.vertices).maxZ;
    for (const h of holes) {
      // Between the ø3.4 shaft and the ø5.5 pocket: the shoulder the head sits on.
      const spans = verticalSolidSpans(mesh, h.x + 2.2, h.y + 0.13);
      expect(spans.length).toBeGreaterThan(0);
      const [bottom, shoulder] = spans[spans.length - 1];
      expect(bottom).toBeCloseTo(0, 2);
      expect(shoulder).toBeCloseTo(top - 6, 1);
      expect(shoulder - bottom).toBeGreaterThanOrEqual(0.8 - 0.01);
    }
  });
});

describe('screw hole placement symmetry (#3698)', () => {
  const EIGHT: ScrewHoleParams = { ...SCREWS, screwsPerPiece: 8 };
  const PAD = screwPadThicknessMm(EIGHT, 0);
  /** The reported case: one 6x6 piece of a split 12x12 plate, eight screws. */
  const SIX_BY_SIX = defaults({
    width: 6,
    depth: 6,
    screwHoles: EIGHT,
    screwPadThicknessMm: PAD,
  });

  function plate(draft: boolean): MeshData {
    return getGenerateBaseplate()(SIX_BY_SIX, NO_OP, !draft, undefined, draft);
  }

  /**
   * Whether the cell containing (x, y) kept a floor.
   *
   * Read at a magnet position OTHER than the screw's own, because the screw
   * hole is void whether or not the cell has a pad, and so is a cell with no
   * screw at all. Only a sibling position separates the two: a screw-bearing
   * cell is floored across its pad, an empty one is open to the underside.
   * This is what makes the probe answer "which cell took the screw" rather
   * than "is there a hole here", which is the whole question in #3698.
   */
  function cellIsFloored(mesh: MeshData, x: number, y: number): boolean {
    return verticalSolidSpans(mesh, x, y).length > 0;
  }

  /** Every magnet position on the plate, which is every place a screw can land. */
  function magnetLattice(): Array<readonly [number, number]> {
    const axis: number[] = [];
    for (let i = 0; i < 6; i++) {
      const centre = -126 + 21 + i * 42;
      axis.push(centre - HOLE_OFFSET, centre + HOLE_OFFSET);
    }
    return axis.flatMap((x) => axis.map((y) => [x, y] as const));
  }

  /**
   * Quantized before formatting, and `+ 0` to collapse a negative zero.
   * The plate's underside lands on -2e-16 rather than exactly 0, and both
   * `toFixed` and `Object.is` preserve that sign, so a raw comparison reports
   * every floored column as asymmetric while the solid is perfectly symmetric.
   */
  function columnSignature(mesh: MeshData, x: number, y: number): string {
    const q = (v: number): string => (Math.round(v * 1000) / 1000 + 0).toFixed(3);
    return verticalSolidSpans(mesh, x, y)
      .map(([a, b]) => `${q(a)}..${q(b)}`)
      .join('|');
  }

  it('staggers the front and back edge screws across the centreline', () => {
    // Both used to take the cell left of centre. The pad under the sibling
    // magnet is what says which cell actually got the screw.
    const mesh = plate(false);
    expect(cellIsFloored(mesh, -34, -118)).toBe(true);
    expect(cellIsFloored(mesh, 34, -118)).toBe(false);
    expect(cellIsFloored(mesh, 34, 118)).toBe(true);
    expect(cellIsFloored(mesh, -34, 118)).toBe(false);
  });

  it('staggers the left and right edge screws across the centreline', () => {
    const mesh = plate(false);
    expect(cellIsFloored(mesh, -118, 34)).toBe(true);
    expect(cellIsFloored(mesh, -118, -34)).toBe(false);
    expect(cellIsFloored(mesh, 118, -34)).toBe(true);
    expect(cellIsFloored(mesh, 118, 34)).toBe(false);
  });

  it('presents the same material after a half-turn, at every magnet position', () => {
    // States the property the issue asks for directly against the solid, rather
    // than against a second copy of the planner's arithmetic. Occupancy is read
    // per column, so it survives whatever order the mesher triangulated in.
    const mesh = plate(false);
    const mismatched = magnetLattice().filter(
      ([x, y]) => columnSignature(mesh, x, y) !== columnSignature(mesh, -x, -y)
    );
    expect(mismatched).toEqual([]);
  });

  it('puts every screw where the exported plate does, in the draft fast path', () => {
    // The draft mesh and the BREP build each call the planner with their own
    // input; a divergence there is invisible in the preview and only shows up
    // once the plate is printed.
    const exported = plate(false);
    const draft = plate(true);
    const diverged = magnetLattice().filter(
      ([x, y]) => cellIsFloored(exported, x, y) !== cellIsFloored(draft, x, y)
    );
    expect(diverged).toEqual([]);
  });
});

describe('screw edge inset and inner cell corner (#4764)', () => {
  const INSET: ScrewHoleParams = { ...SCREWS, edgeInsetCells: 1, cellCorner: 'inner' };
  const FOUR_BY_FOUR = defaults({
    width: 4,
    depth: 4,
    screwHoles: INSET,
    screwPadThicknessMm: screwPadThicknessMm(INSET, 0),
  });

  function plate(draft: boolean): MeshData {
    return getGenerateBaseplate()(FOUR_BY_FOUR, NO_OP, !draft, undefined, draft);
  }

  it('drills the inner corners of the cells inside the inset', () => {
    const holes = planBaseplateScrewHoles(
      INSET,
      FOUR_BY_FOUR,
      screwPlacementFor(INSET, FOUR_BY_FOUR)
    );
    const inner = 21 - HOLE_OFFSET;
    expect(holes.map((h) => `${h.site}:${h.x},${h.y}`)).toEqual([
      `floor:${-inner},${-inner}`,
      `floor:${inner},${inner}`,
      `floor:${inner},${-inner}`,
      `floor:${-inner},${inner}`,
    ]);

    const mesh = plate(false);
    assertStructurallyValid(mesh);
    for (const h of holes) expect(verticalSolidSpans(mesh, h.x, h.y)).toEqual([]);
  });

  it('leaves the outer ring open and floors the screw cells, in export and draft alike', () => {
    for (const mesh of [plate(false), plate(true)]) {
      // A sibling magnet position of each cell says whether it kept a floor.
      expect(verticalSolidSpans(mesh, -63 - HOLE_OFFSET, -63 - HOLE_OFFSET)).toEqual([]);
      expect(verticalSolidSpans(mesh, 63 + HOLE_OFFSET, -21 - HOLE_OFFSET)).toEqual([]);
      expect(verticalSolidSpans(mesh, -21 - HOLE_OFFSET, -21 - HOLE_OFFSET).length).toBeGreaterThan(
        0
      );
      expect(verticalSolidSpans(mesh, 21 + HOLE_OFFSET, 21 + HOLE_OFFSET).length).toBeGreaterThan(
        0
      );
    }
  });
});

describe('screw positions on a split plate padded on its outer sides', () => {
  /** The panel's new-plate screw: an M3 flat head, which the stock post holds. */
  const M3_FLAT: ScrewHoleParams = {
    enabled: true,
    diameter: mm(3.4),
    headStyle: 'countersink',
    headDiameter: mm(6),
  };
  const PITCH = 42;
  const W = 5;
  const D = 8;
  const HEAD_RADIUS = 3;
  /** A margin hole sits this far in from the end of its band: head radius plus wall. */
  const END = HEAD_RADIUS + SCREW_MARGIN_MIN_WALL_MM;
  const BED = { widthMm: 350, depthMm: 350 };

  /**
   * The two 5x8 halves of a 10x8 plate on a 350mm bed, resolved as the app
   * resolves them: 15mm of padding on the left and right, 9mm at the back, and
   * a seam down the middle with no padding on either side of it.
   */
  function halves(edgeInsetCells: number): ResolvedBaseplateParams[] {
    const full = buildFullParams(
      {
        ...DEFAULT_BASEPLATE_PARAMS,
        paddingLeft: mm(15),
        paddingRight: mm(15),
        paddingBack: mm(9),
        screwHoles: { ...M3_FLAT, edgeInsetCells },
      },
      10,
      8,
      PITCH,
      'end',
      'end',
      0.4,
      undefined,
      undefined,
      PITCH,
      0,
      0,
      false,
      BED
    );
    const tiling = computeBaseplateTiling(full, BED.widthMm, BED.depthMm);
    return tiling.pieces.map((piece) => pieceToBaseplateParams(piece, full));
  }

  interface Spot {
    readonly site: 'margin' | 'junction';
    /** mm from the piece's grid left and front edges. */
    readonly x: number;
    readonly y: number;
  }
  const margin = (x: number, y: number): Spot => ({ site: 'margin', x, y });
  const junction = (ux: number, uy: number): Spot => ({
    site: 'junction',
    x: ux * PITCH,
    y: uy * PITCH,
  });
  const top = D * PITCH;
  const right = W * PITCH;

  /** Per inset, the left half then the right half. */
  const EXPECTED: Record<number, readonly [readonly Spot[], readonly Spot[]]> = {
    0: [
      [
        margin(-7.5, END),
        margin(right - END, top + 4.5),
        junction(4, 1),
        margin(-7.5, top + 9 - END),
      ],
      [
        junction(1, 1),
        margin(right + 7.5, top + 9 - END),
        margin(right + 7.5, END),
        margin(END, top + 4.5),
      ],
    ],
    1: [
      [junction(1, 1), junction(4, 7), junction(4, 1), junction(1, 7)],
      [junction(1, 1), junction(4, 7), junction(4, 1), junction(1, 7)],
    ],
    2: [
      [junction(2, 2), junction(3, 6), junction(3, 2), junction(2, 6)],
      [junction(2, 2), junction(3, 6), junction(3, 2), junction(2, 6)],
    ],
  };

  /** Grid units from the grid edge, to 0.001 units, so a failure reads in cells. */
  const inUnits = (spots: readonly Spot[]): string[] =>
    spots.map((s) => `${s.site}:${(s.x / PITCH).toFixed(3)},${(s.y / PITCH).toFixed(3)}`);

  /** The plan and every mesh share the grid-centred frame. */
  const toFrame = (s: Spot): readonly [number, number] => [
    s.x - (W * PITCH) / 2,
    s.y - (D * PITCH) / 2,
  ];

  /** 0.71mm off centre, inside the ø3.4 shaft, so the ray misses the hole's own seams. */
  const drilledThrough = (mesh: MeshData, s: Spot): boolean => {
    const [x, y] = toFrame(s);
    return verticalSolidSpans(mesh, x + 0.37, y + 0.61).length === 0;
  };

  /** Plastic on every side of a margin head: the hole is inside its band, not on an edge. */
  const ringedBySolid = (mesh: MeshData, s: Spot): boolean => {
    const [x, y] = toFrame(s);
    const r = HEAD_RADIUS + 0.6;
    return Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4 + 0.1).every(
      (a) => verticalSolidSpans(mesh, x + r * Math.cos(a), y + r * Math.sin(a)).length > 0
    );
  };

  /**
   * Where the draft's holes leave the underside. The procedural mesh draws a
   * hole as walls plus an upward cancel disc just above the bottom face, not as
   * a cut, so a ray through it reads two thin slivers; the discs are what say
   * where the holes are. A disc's rim points cancel around its axis, so the
   * mean of a cluster is its centre.
   */
  const draftHoleExits = (mesh: MeshData): string[] => {
    const groups: Array<Array<readonly [number, number]>> = [];
    for (let i = 0; i < mesh.vertices.length; i += 3) {
      if (Math.abs(mesh.vertices[i + 2] - CANCEL_EPSILON) > 1e-3) continue;
      if (mesh.normals[i + 2] < 0.9) continue;
      const pt = [mesh.vertices[i], mesh.vertices[i + 1]] as const;
      const group = groups.find((g) => Math.hypot(g[0][0] - pt[0], g[0][1] - pt[1]) < 10);
      if (group) group.push(pt);
      else groups.push([pt]);
    }
    return groups
      .map((g) => {
        const x = g.reduce((sum, p) => sum + p[0], 0) / g.length + (W * PITCH) / 2;
        const y = g.reduce((sum, p) => sum + p[1], 0) / g.length + (D * PITCH) / 2;
        return `${(x / PITCH).toFixed(3)},${(y / PITCH).toFixed(3)}`;
      })
      .sort();
  };

  it.each([0, 1, 2])('plans each half at distance %i from its own grid edge', (inset) => {
    const pieces = halves(inset);
    expect(pieces.map((p) => [p.width, p.depth, p.paddingLeft, p.paddingRight])).toEqual([
      [W, D, 15, 0],
      [W, D, 0, 15],
    ]);
    pieces.forEach((params, i) => {
      const screws = params.screwHoles ?? M3_FLAT;
      const holes = planBaseplateScrewHoles(screws, params, screwPlacementFor(screws, params));
      const placed = holes.map((h): Spot => ({
        site: h.site === 'margin' ? 'margin' : 'junction',
        x: h.x + (W * PITCH) / 2,
        y: h.y + (D * PITCH) / 2,
      }));
      expect(holes.every((h) => h.site !== 'floor')).toBe(true);
      expect(inUnits(placed)).toEqual(inUnits(EXPECTED[inset][i]));
      // No screw falls back to the pocket floor, so no inset costs the plate a pad.
      expect(params.screwPadThicknessMm ?? 0).toBe(0);
    });
  });

  /** The padded outer side pins the frame: the grid centred on the origin. */
  const expectGridCentred = (mesh: MeshData, piece: number, label: string): void => {
    const bb = boundingBox(mesh.vertices);
    if (piece === 0) expect(bb.minX, label).toBeCloseTo(-(W * PITCH) / 2 - 15, 1);
    else expect(bb.maxX, label).toBeCloseTo((W * PITCH) / 2 + 15, 1);
    expect(bb.maxZ - bb.minZ, label).toBeCloseTo(PLATE_PROFILE_HEIGHT, 1);
  };

  it.each([0, 1, 2])('drills those holes in the draft mesh at distance %i', (inset) => {
    halves(inset).forEach((params, i) => {
      const mesh = generateBaseplateDirect(params, NO_OP);
      expectGridCentred(mesh, i, 'draft');
      expect(draftHoleExits(mesh), `draft piece ${i}`).toEqual(
        EXPECTED[inset][i]
          .map((s) => `${(s.x / PITCH).toFixed(3)},${(s.y / PITCH).toFixed(3)}`)
          .sort()
      );
    });
  });

  it.each([0, 1, 2])(
    'drills those holes in the preview and export meshes at distance %i',
    (inset) => {
      halves(inset).forEach((params, i) => {
        const meshes: Array<[string, MeshData]> = [
          ['preview', getGenerateBaseplate()(params, NO_OP, false)],
          ['export', getGenerateBaseplate()(params, NO_OP, true)],
        ];
        for (const [label, mesh] of meshes) {
          expectGridCentred(mesh, i, label);
          for (const spot of EXPECTED[inset][i]) {
            const where = `${label} piece ${i} ${inUnits([spot]).join('')}`;
            expect(drilledThrough(mesh, spot), where).toBe(true);
            if (spot.site === 'margin') expect(ringedBySolid(mesh, spot), where).toBe(true);
          }
        }
      });
    }
  );
});

describe('screws on a shaped plate', () => {
  const SIDE = 4 * 42;
  const pad = screwPadThicknessMm(SCREWS, 0);

  /** Every planned hole goes through the plate, with a floor all round its head. */
  function expectScrewsHeld(params: ResolvedBaseplateParams): void {
    const plate = getGenerateBaseplate()(params, NO_OP, true);
    assertStructurallyValid(plate);
    const holes = planBaseplateScrewHoles(SCREWS, params, screwPlacementFor(SCREWS, params));
    expect(holes).toHaveLength(4);
    const ring = SCREW_HEAD_RADIUS + 0.5;
    for (const { x, y } of holes) {
      expect(verticalSolidSpans(plate, x + 0.07, y + 0.11)).toEqual([]);
      for (const angle of [0.3, 1.9, 3.5, 5.1]) {
        const around = verticalSolidSpans(
          plate,
          x + ring * Math.cos(angle),
          y + ring * Math.sin(angle)
        );
        expect(around.length, `beside the hole at ${x}, ${y}`).toBeGreaterThan(0);
      }
    }
  }

  it('keeps the screws of a padded plate inside its large round corners', () => {
    const wide = mm(14);
    const params = buildFullParams(
      {
        ...DEFAULT_BASEPLATE_PARAMS,
        paddingLeft: wide,
        paddingRight: wide,
        paddingFront: wide,
        paddingBack: wide,
        cornerRadius: mm(45),
        lightweight: false,
        screwHoles: SCREWS,
      },
      4,
      4,
      42,
      'end',
      'end'
    );
    expect(params.outline).toBeDefined();
    expectScrewsHeld(params);
  });

  it('does not reuse the floors of a shape that put its screws in other cells', () => {
    const cut = { kind: 'chamfer', size: 6 } as const;
    const none = { kind: 'none' } as const;
    const shaped = (corner: 'bl' | 'tr'): ResolvedBaseplateParams =>
      defaults({
        width: 4,
        depth: 4,
        screwHoles: SCREWS,
        screwPadThicknessMm: pad,
        outline: {
          vertices: cornerCutVertices(SIDE, SIDE, {
            tl: none,
            tr: corner === 'tr' ? cut : none,
            bl: corner === 'bl' ? cut : none,
            br: none,
          }),
        },
      });
    expectScrewsHeld(shaped('bl'));
    expectScrewsHeld(shaped('tr'));
  });
});
