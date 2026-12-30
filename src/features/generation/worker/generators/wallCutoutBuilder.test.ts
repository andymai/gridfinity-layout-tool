import { describe, it, expect, beforeAll } from 'vitest';
import { draw, getBounds, intersect, withScope } from 'brepjs';
import type { Bounds3D, DisposalScope, Shape3D } from 'brepjs';
import { isOk } from '@/core/result';
import {
  autoCornerRadius,
  buildSingleCutout,
  buildWallCutoutCuts,
  wallCutoutReaches,
  computeInteriorDividerCutouts,
  cornerSlackFor,
} from './wallCutoutBuilder';
import type { CornerSlack } from './wallCutoutBuilder';
import {
  cutoutFloorRise,
  safeCutoutCornerRadii,
  shoulderBlend,
  type CutoutCornerRadii,
} from '@/shared/utils/wallCutoutPosition';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { CUT_RIM_CLEARANCE, LIP_HEIGHT } from './generatorConstants';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, DividerOverride, WallCutoutShape } from '@/features/bin-designer/types';

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Shape3D =>
  draw([x0, y0])
    .lineTo([x1, y0])
    .lineTo([x1, y1])
    .lineTo([x0, y1])
    .close()
    .sketchOnPlane('XY', z0)
    .extrude(z1 - z0);

const INNER_W = 80;
const INNER_D = 40;
/** Divider top, in the body frame: what an interior window is measured from. */
const DIVIDER_TOP_Z = 21;
/** The outer walls' height, which an outer cutout's drop is measured against. */
const WALL_HEIGHT = 21;

/**
 * Bin with only the interior-divider cutout enabled and a given compartment
 * grid. Every outer wall is left uncut: an outer opening replaces these
 * windows with its own path through the dividers.
 */
function makeParams(
  compartments: Partial<BinParams['compartments']>,
  overrides?: DividerOverride[]
): BinParams {
  const off = { ...DEFAULT_BIN_PARAMS.walls.left, enabled: false };
  return {
    ...DEFAULT_BIN_PARAMS,
    walls: {
      ...DEFAULT_BIN_PARAMS.walls,
      enabled: true,
      left: off,
      right: off,
      // Reuse the left-wall cutout shape (width/depth + position) for interior.
      interior: { ...DEFAULT_BIN_PARAMS.walls.left, enabled: true },
    },
    compartments: {
      ...DEFAULT_BIN_PARAMS.compartments,
      ...compartments,
      ...(overrides ? { dividerOverrides: overrides } : {}),
    },
  };
}

describe('computeInteriorDividerCutouts', () => {
  it('returns nothing when there is only one compartment', () => {
    const params = makeParams({ cols: 1, rows: 1, cells: [0] });
    expect(
      computeInteriorDividerCutouts(params, INNER_W, INNER_D, DIVIDER_TOP_Z, WALL_HEIGHT)
    ).toEqual([]);
  });

  it('gives way to the outer opening carried through the dividers', () => {
    const params = makeParams({ cols: 2, rows: 1, cells: [0, 1] });
    const withFront: BinParams = {
      ...params,
      walls: { ...params.walls, front: { ...params.walls.interior, enabled: true } },
    };
    expect(
      computeInteriorDividerCutouts(params, INNER_W, INNER_D, DIVIDER_TOP_Z, WALL_HEIGHT)
    ).toHaveLength(1);
    expect(
      computeInteriorDividerCutouts(withFront, INNER_W, INNER_D, DIVIDER_TOP_Z, WALL_HEIGHT)
    ).toEqual([]);
  });

  it('keeps the windows while the only outer side cut opens nothing', () => {
    const params = makeParams({ cols: 2, rows: 1, cells: [0, 1] });
    const front = { ...params.walls.interior, enabled: true };
    for (const zero of [{ width: 0 }, { depth: 0 }]) {
      const withZero: BinParams = {
        ...params,
        walls: { ...params.walls, front: { ...front, ...zero } },
      };
      expect(
        computeInteriorDividerCutouts(withZero, INNER_W, INNER_D, DIVIDER_TOP_Z, WALL_HEIGHT)
      ).toHaveLength(1);
    }
  });

  it('returns nothing when the interior cutout is disabled', () => {
    const params = makeParams({ cols: 2, rows: 1, cells: [0, 1] });
    const disabled: BinParams = {
      ...params,
      walls: { ...params.walls, interior: { ...params.walls.interior, enabled: false } },
    };
    expect(
      computeInteriorDividerCutouts(disabled, INNER_W, INNER_D, DIVIDER_TOP_Z, WALL_HEIGHT)
    ).toEqual([]);
  });

  it('places a straight vertical divider cutout on the grid line (rotateZ 90)', () => {
    const params = makeParams({ cols: 2, rows: 1, cells: [0, 1] });
    const cuts = computeInteriorDividerCutouts(
      params,
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    expect(cuts).toHaveLength(1);
    expect(cuts[0].x).toBeCloseTo(0, 6); // boundary 1 of 2 → centre
    expect(cuts[0].rotateZ).toBe(90);
  });

  it('translates the cutout when the divider is shifted (equal offsets)', () => {
    const override: DividerOverride = {
      compartmentA: 0,
      compartmentB: 1,
      offsetStart: 5,
      offsetEnd: 5,
    };
    const params = makeParams({ cols: 2, rows: 1, cells: [0, 1] }, [override]);
    const [cut] = computeInteriorDividerCutouts(
      params,
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    // Pure translation: midpoint shifts by the offset, no rotation.
    expect(cut.x).toBeCloseTo(5, 6);
    expect(cut.rotateZ).toBeCloseTo(90, 6);
  });

  it.each([-4, 4])('centres the window on a divider that ends at one moved by %d mm', (mm) => {
    const shift = (compartmentA: number, compartmentB: number, by: number): DividerOverride => ({
      ...{ compartmentA, compartmentB, offsetStart: by, offsetEnd: by },
    });
    const cuts = computeInteriorDividerCutouts(
      makeParams({ cols: 2, rows: 2, cells: [0, 1, 0, 2] }, [shift(0, 1, mm), shift(0, 2, mm)]),
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    const [cut] = cuts.filter(({ rotateZ }) => rotateZ === 0);
    expect(cut.x).toBeCloseTo((mm + INNER_W / 2) / 2, 6);
    expect(cut.cutW).toBeCloseTo((INNER_W / 2 - mm) * 0.7, 6);
  });

  it('rotates the cutout to follow a tilted vertical divider', () => {
    const override: DividerOverride = {
      compartmentA: 0,
      compartmentB: 1,
      offsetStart: 5,
      offsetEnd: -5,
    };
    const params = makeParams({ cols: 2, rows: 1, cells: [0, 1] }, [override]);
    const [cut] = computeInteriorDividerCutouts(
      params,
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    // segLen = 1 cell = INNER_D/1 = 40; dx = offsetEnd - offsetStart = -10.
    const expected = (Math.atan2(40, -10) * 180) / Math.PI;
    expect(cut.x).toBeCloseTo(0, 6); // symmetric tilt → midpoint unchanged
    expect(cut.rotateZ).toBeCloseTo(expected, 4);
    expect(cut.rotateZ).not.toBe(90); // the regression: it used to stay axis-aligned
  });

  it('keeps a multi-pair boundary merged into one window when untilted (no regression)', () => {
    // 2×2 grid: the vertical boundary spans pairs 0|1 and 2|3. With no overrides
    // these stay merged into a single centered window per boundary (historical
    // behavior), not one per pair.
    const params = makeParams({ cols: 2, rows: 2, cells: [0, 1, 2, 3] });
    const cuts = computeInteriorDividerCutouts(
      params,
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    expect(cuts).toHaveLength(2); // one vertical + one horizontal
    const vertical = cuts.filter((c) => c.rotateZ === 90);
    const horizontal = cuts.filter((c) => c.rotateZ === 0);
    expect(vertical).toHaveLength(1);
    expect(horizontal).toHaveLength(1);
    expect(vertical[0].x).toBeCloseTo(0, 6);
    expect(vertical[0].y).toBeCloseTo(0, 6); // centered across both rows
  });

  it('splits a multi-pair boundary per pair once a tilt is present', () => {
    // Tilting only pair 0|1 forces the pair-aware path: the vertical boundary
    // now yields a tilted window for 0|1 and a straight one for 2|3.
    const override: DividerOverride = {
      compartmentA: 0,
      compartmentB: 1,
      offsetStart: 5,
      offsetEnd: -5,
    };
    const params = makeParams({ cols: 2, rows: 2, cells: [0, 1, 2, 3] }, [override]);
    const cuts = computeInteriorDividerCutouts(
      params,
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    expect(cuts).toHaveLength(4); // 2 vertical (per pair) + 2 horizontal (per pair)
    const tilted = cuts.filter((c) => c.rotateZ !== 90 && c.rotateZ !== 0);
    expect(tilted).toHaveLength(1); // only the 0|1 segment is angled
  });

  it('rotates the cutout to follow a tilted horizontal divider', () => {
    const override: DividerOverride = {
      compartmentA: 0,
      compartmentB: 1,
      offsetStart: 4,
      offsetEnd: -4,
    };
    const params = makeParams({ cols: 1, rows: 2, cells: [0, 1] }, [override]);
    const [cut] = computeInteriorDividerCutouts(
      params,
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    // Horizontal segLen = 1 cell = INNER_W/1 = 80; dy = -8.
    const expected = (Math.atan2(-8, 80) * 180) / Math.PI;
    expect(cut.y).toBeCloseTo(0, 6);
    expect(cut.rotateZ).toBeCloseTo(expected, 4);
    expect(cut.rotateZ).not.toBe(0); // the regression: it used to stay axis-aligned
  });

  // ─── Alignment / offset / mm parity with outer walls (discussion) ──
  // A linked outer config (e.g. left-aligned + offset) is copied onto the
  // interior cutout, so the divider window must track it instead of staying
  // centred on the divider midpoint.
  const withInterior = (
    params: BinParams,
    patch: Partial<BinParams['walls']['left']>
  ): BinParams => ({
    ...params,
    walls: { ...params.walls, interior: { ...params.walls.interior, ...patch } },
  });

  it('shifts a vertical divider cutout along Y for left vs right alignment', () => {
    const base = makeParams({ cols: 2, rows: 1, cells: [0, 1] });
    const [left] = computeInteriorDividerCutouts(
      withInterior(base, { alignment: 'left', offset: 0 }),
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    const [center] = computeInteriorDividerCutouts(
      withInterior(base, { alignment: 'center', offset: 0 }),
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    const [right] = computeInteriorDividerCutouts(
      withInterior(base, { alignment: 'right', offset: 0 }),
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    // Vertical divider runs along Y (rotateZ 90): alignment moves the window
    // along Y, never off the grid line in X.
    expect(center.y).toBeCloseTo(0, 6);
    expect(left.y).toBeLessThan(center.y);
    expect(right.y).toBeGreaterThan(center.y);
    expect(left.y).toBeCloseTo(-right.y, 6);
    expect(left.x).toBeCloseTo(0, 6);
    expect(right.x).toBeCloseTo(0, 6);
  });

  it('shifts a horizontal divider cutout along X for the offset', () => {
    const base = makeParams({ cols: 1, rows: 2, cells: [0, 1] });
    const [centered] = computeInteriorDividerCutouts(
      withInterior(base, { alignment: 'center', offset: 0 }),
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    const [offset] = computeInteriorDividerCutouts(
      withInterior(base, { alignment: 'center', offset: 3 }),
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    // Horizontal divider runs along X (rotateZ 0): a +offset slides it +X.
    expect(centered.x).toBeCloseTo(0, 6);
    expect(offset.x).toBeCloseTo(3, 6);
    expect(offset.y).toBeCloseTo(centered.y, 6);
  });

  it('sizes a tilted divider cutout by its true diagonal length, not the projected span', () => {
    // Symmetric ±20mm tilt on a segLen=40 vertical divider → 45° wall whose
    // true length is hypot(40, 40). A 70% window must scale to that length.
    const override: DividerOverride = {
      compartmentA: 0,
      compartmentB: 1,
      offsetStart: -20,
      offsetEnd: 20,
    };
    const base = makeParams({ cols: 2, rows: 1, cells: [0, 1] }, [override]);
    const [cut] = computeInteriorDividerCutouts(
      withInterior(base, { width: 70, alignment: 'center', offset: 0 }),
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    expect(cut.rotateZ).toBeCloseTo(45, 4);
    expect(cut.cutW).toBeCloseTo(Math.hypot(40, 40) * 0.7, 4);
  });

  it('honours an absolute mm width override instead of the percentage', () => {
    const base = makeParams({ cols: 2, rows: 1, cells: [0, 1] });
    // Percentage default (70%) would give 0.7 * segLen; the mm override wins.
    const [cut] = computeInteriorDividerCutouts(
      withInterior(base, { widthMm: 10 }),
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    expect(cut.cutW).toBeCloseTo(10, 6);
  });

  it('honours an absolute mm depth override instead of the percentage', () => {
    const base = makeParams({ cols: 2, rows: 1, cells: [0, 1] });
    const [cut] = computeInteriorDividerCutouts(
      withInterior(base, { depthMm: 8 }),
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    expect(cut.cutH).toBeCloseTo(8, 6);
  });

  it('holds an absolute depth across divider heights where the percentage cannot', () => {
    const base = withInterior(makeParams({ cols: 2, rows: 1, cells: [0, 1] }), { depthMm: 8 });
    const [shallow] = computeInteriorDividerCutouts(
      base,
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z,
      WALL_HEIGHT
    );
    const [tall] = computeInteriorDividerCutouts(
      base,
      INNER_W,
      INNER_D,
      DIVIDER_TOP_Z * 2,
      WALL_HEIGHT
    );
    expect(tall.cutH).toBeCloseTo(shallow.cutH, 6);
  });
});

describe('autoCornerRadius', () => {
  it('derives from the cutout width alone — bin height must not move it (#3162)', () => {
    // The regression: a height term (min(width, height) * 0.15) made raising
    // the bin height balloon the corner radius of an untouched cutout
    // (~2.8mm at 3u → the 5mm clamp at 6u). Width-only keeps it stable.
    expect(autoCornerRadius(98)).toBe(5); // wide slot hits the 5mm cap
    expect(autoCornerRadius(20)).toBeCloseTo(3, 9); // 15% slope in range
    expect(autoCornerRadius(1)).toBe(0.5); // floor for tiny slots
  });
});

describe('cornerSlackFor', () => {
  it('splits the leftover wall evenly for a centred cut', () => {
    expect(cornerSlackFor(80, 60, 0)).toEqual({ left: 10, right: 10 });
  });

  it('reports zero on both sides for a full-width cut', () => {
    expect(cornerSlackFor(80, 80, 0)).toEqual({ left: 0, right: 0 });
  });

  it('tracks an off-centre cut asymmetrically', () => {
    // Shifted 5mm toward +X: 15mm of wall left behind it, 5mm ahead.
    expect(cornerSlackFor(80, 60, 5)).toEqual({ left: 15, right: 5 });
  });

  it('never reports negative slack when a cut overruns its span', () => {
    // Callers clamp cut width to the span, so this is a guard rather than a
    // reachable state: a negative radius cap would throw inside the pen.
    expect(cornerSlackFor(80, 100, 0)).toEqual({ left: 0, right: 0 });
  });
});

describe('buildWallCutoutCuts outer-wall depth', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  const OUTER_W = 84;
  const OUTER_D = 42;

  /** One front-wall cut, described by how far it reaches below the wall top. */
  const dropBelowRim = (cfg: Partial<BinParams['walls']['front']>, wallHeight: number): number =>
    withScope((scope: DisposalScope) => {
      const params: BinParams = {
        ...DEFAULT_BIN_PARAMS,
        walls: {
          ...DEFAULT_BIN_PARAMS.walls,
          enabled: true,
          left: { ...DEFAULT_BIN_PARAMS.walls.left, enabled: false },
          right: { ...DEFAULT_BIN_PARAMS.walls.right, enabled: false },
          front: { ...DEFAULT_BIN_PARAMS.walls.left, enabled: true, ...cfg },
        },
      };
      const cut = buildWallCutoutCuts(params, OUTER_W, OUTER_D, wallHeight, 0, false, wallHeight);
      expect(cut).not.toBeNull();
      if (!cut) return NaN;
      return wallHeight - getBounds(scope.register(cut)).zMin;
    });

  // The reported case: a 6U and a 12U bin standing side by side on a shelf,
  // whose cutouts should read as one line across both.
  const SIX_U = 6 * 7;
  const TWELVE_U = 12 * 7;

  it('holds one absolute drop across two bin heights', () => {
    expect(dropBelowRim({ depthMm: 20 }, SIX_U)).toBeCloseTo(20, 3);
    expect(dropBelowRim({ depthMm: 20 }, TWELVE_U)).toBeCloseTo(20, 3);
  });

  it('scales with the wall on the percentage it replaces', () => {
    const short = dropBelowRim({ depth: 50, depthMm: null }, SIX_U);
    const tall = dropBelowRim({ depth: 50, depthMm: null }, TWELVE_U);
    expect(tall).toBeGreaterThan(short * 1.5);
  });

  it('clamps an overlong drop to the wall it is cutting', () => {
    const interiorHeight = SIX_U - DEFAULT_BIN_PARAMS.wallThickness;
    expect(dropBelowRim({ depthMm: 500 }, SIX_U)).toBeCloseTo(interiorHeight, 3);
  });
});

describe('buildWallCutoutCuts under a collar', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  const SPAN = 84;
  const WALL = 23.25;
  const COLLAR = 6;
  const CUT_WIDTH = 0.7 * SPAN;
  const FLOOR_Z = WALL - 0.5 * (WALL - DEFAULT_BIN_PARAMS.wallThickness);

  const withFrontCut = (
    scope: DisposalScope,
    collar: number,
    hasLip: boolean,
    top: number
  ): Shape3D => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      walls: {
        ...DEFAULT_BIN_PARAMS.walls,
        enabled: true,
        left: { ...DEFAULT_BIN_PARAMS.walls.left, enabled: false },
        right: { ...DEFAULT_BIN_PARAMS.walls.right, enabled: false },
        front: { ...DEFAULT_BIN_PARAMS.walls.left, enabled: true, cornerRadiusTop: top },
      },
    };
    const cut = buildWallCutoutCuts(params, SPAN, 42, WALL, collar, hasLip, WALL);
    expect(cut).not.toBeNull();
    if (!cut) throw new Error('no cut');
    return scope.register(cut);
  };

  const boundsOf = (collar: number, hasLip: boolean): Bounds3D =>
    withScope((scope: DisposalScope) => getBounds(withFrontCut(scope, collar, hasLip, 0)));

  const spanAt = (z: number, top: number): number =>
    withScope((scope: DisposalScope) => {
      const cut = withFrontCut(scope, COLLAR, true, top);
      const slab = scope.register(box(-SPAN, SPAN, -SPAN, SPAN, z, z + 0.001));
      const clipped = intersect(cut, slab);
      expect(isOk(clipped), `slab intersection at z=${z}`).toBe(true);
      if (!isOk(clipped)) return NaN;
      const b = getBounds(scope.register(clipped.value));
      return b.xMax - b.xMin;
    });

  it('runs up through the collar and the lip, past the raised rim', () => {
    expect(boundsOf(COLLAR, true).zMax).toBeCloseTo(
      WALL + COLLAR + LIP_HEIGHT + CUT_RIM_CLEARANCE,
      3
    );
    expect(boundsOf(COLLAR, false).zMax).toBeCloseTo(WALL + COLLAR + CUT_RIM_CLEARANCE, 3);
  });

  it('keeps its floor on the nominal wall, where a collarless cut has it', () => {
    expect(boundsOf(0, true).zMin).toBeCloseTo(FLOOR_Z, 3);
    expect(boundsOf(COLLAR, true).zMin).toBeCloseTo(FLOOR_Z, 3);
    expect(boundsOf(COLLAR, false).zMin).toBeCloseTo(FLOOR_Z, 3);
  });

  it('rounds the shoulder over at the raised rim, not in the collar', () => {
    const r = 4;
    const rim = WALL + COLLAR + LIP_HEIGHT;
    expect(spanAt(rim, r)).toBeCloseTo(CUT_WIDTH + 2 * r, 1);
    // The bare lip's top, which the collar has lifted 6mm into the wall.
    expect(spanAt(WALL + LIP_HEIGHT, r)).toBeCloseTo(CUT_WIDTH, 2);
  });

  // A scoop's chord drops below the rim by its round-over, so a raised rim
  // must not lift the chord, and the floor under it, with it.
  it('keeps a narrow rounded scoop on its collarless floor', () => {
    const scoopFloor = (collar: number): number =>
      withScope((scope: DisposalScope) => {
        const params: BinParams = {
          ...DEFAULT_BIN_PARAMS,
          walls: {
            ...DEFAULT_BIN_PARAMS.walls,
            enabled: true,
            shape: 'scoop',
            left: { ...DEFAULT_BIN_PARAMS.walls.left, enabled: false },
            right: { ...DEFAULT_BIN_PARAMS.walls.right, enabled: false },
            front: {
              ...DEFAULT_BIN_PARAMS.walls.left,
              enabled: true,
              widthMm: 12,
              depth: 100,
              cornerRadiusTop: 8,
            },
          },
        };
        const cut = buildWallCutoutCuts(params, SPAN, 42, WALL, collar, true, WALL);
        expect(cut).not.toBeNull();
        if (!cut) throw new Error('no cut');
        return getBounds(scope.register(cut)).zMin;
      });
    expect(scoopFloor(COLLAR)).toBeCloseTo(scoopFloor(0), 3);
  });
});

describe('wallCutoutReaches', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  const WALL_HEIGHT = 21;
  const OFF = { ...DEFAULT_BIN_PARAMS.walls.left, enabled: false };
  type Side = 'front' | 'back' | 'left' | 'right' | 'interior';

  function oneCutout(
    side: Side,
    cut: Partial<BinParams['walls']['left']>,
    wall: Partial<BinParams['walls']> = {},
    compartments: Partial<BinParams['compartments']> = {}
  ): BinParams {
    return {
      ...DEFAULT_BIN_PARAMS,
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, ...compartments },
      walls: {
        ...DEFAULT_BIN_PARAMS.walls,
        enabled: true,
        ...wall,
        front: OFF,
        back: OFF,
        left: OFF,
        right: OFF,
        interior: OFF,
        [side]: { ...DEFAULT_BIN_PARAMS.walls.left, enabled: true, ...cut },
      },
    };
  }

  /**
   * The reach against the cutter actually built from the same inputs: it must
   * hold the cutter, and match it on the axes the plan states exactly.
   */
  function expectReachHoldsCutter(
    params: BinParams,
    hasLip: boolean,
    padding: number,
    exact: ReadonlyArray<'x' | 'y' | 'zMin'>,
    collar = 0
  ): void {
    const tol = 0.02;
    const reaches = wallCutoutReaches(
      params,
      INNER_W,
      INNER_D,
      WALL_HEIGHT,
      collar,
      hasLip,
      DIVIDER_TOP_Z,
      padding
    );
    expect(reaches).toHaveLength(1);
    const [reach] = reaches;
    withScope((scope: DisposalScope) => {
      const built = buildWallCutoutCuts(
        params,
        INNER_W,
        INNER_D,
        WALL_HEIGHT,
        collar,
        hasLip,
        DIVIDER_TOP_Z,
        padding
      );
      expect(built).not.toBeNull();
      if (!built) return;
      const b = getBounds(scope.register(built));
      expect(reach.xMin).toBeLessThanOrEqual(b.xMin + tol);
      expect(reach.xMax).toBeGreaterThanOrEqual(b.xMax - tol);
      expect(reach.yMin).toBeLessThanOrEqual(b.yMin + tol);
      expect(reach.yMax).toBeGreaterThanOrEqual(b.yMax - tol);
      expect(reach.zMin).toBeLessThanOrEqual(b.zMin + tol);
      if (exact.includes('x')) {
        expect(Math.abs(reach.xMin - b.xMin)).toBeLessThan(tol);
        expect(Math.abs(reach.xMax - b.xMax)).toBeLessThan(tol);
      }
      if (exact.includes('y')) {
        expect(Math.abs(reach.yMin - b.yMin)).toBeLessThan(tol);
        expect(Math.abs(reach.yMax - b.yMax)).toBeLessThan(tol);
      }
      if (exact.includes('zMin')) expect(Math.abs(reach.zMin - b.zMin)).toBeLessThan(tol);
    });
  }

  it('is empty when wall cutouts are off', () => {
    const params = {
      ...DEFAULT_BIN_PARAMS,
      walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: false },
    };
    expect(
      wallCutoutReaches(params, INNER_W, INNER_D, WALL_HEIGHT, 0, true, DIVIDER_TOP_Z)
    ).toEqual([]);
  });

  it('matches a front u-shape cutter', () => {
    expectReachHoldsCutter(oneCutout('front', { width: 50, depth: 40 }), false, 0, [
      'x',
      'y',
      'zMin',
    ]);
  });

  it('matches a side cutter turned along Y, through a lip and padded past the wall', () => {
    expectReachHoldsCutter(
      oneCutout('left', { width: 60, depth: 50, alignment: 'left', offset: 4 }),
      true,
      3.5,
      ['x', 'y', 'zMin']
    );
  });

  it('holds a rounded shoulder at its full flare', () => {
    expectReachHoldsCutter(
      oneCutout('back', { width: 40, depth: 50, cornerRadiusTop: 4 }),
      true,
      0,
      ['x', 'y', 'zMin']
    );
  });

  it('holds a rounded shoulder cut up through a collar', () => {
    expectReachHoldsCutter(
      oneCutout('back', { width: 40, depth: 50, cornerRadiusTop: 4 }),
      true,
      0,
      ['x', 'y', 'zMin'],
      6
    );
  });

  it('holds a funnel and a scoop, which flare or dip less than their box', () => {
    expectReachHoldsCutter(
      oneCutout('right', { width: 50, depth: 60, cornerRadiusTop: 3 }, { shape: 'funnel' }),
      true,
      0,
      ['x', 'zMin']
    );
    expectReachHoldsCutter(
      oneCutout('front', { width: 30, depth: 80, cornerRadiusTop: 2 }, { shape: 'scoop' }),
      true,
      0,
      ['x', 'y']
    );
  });

  it('places a divider window from the divider top', () => {
    expectReachHoldsCutter(
      oneCutout('interior', { width: 70, depth: 50 }, {}, { cols: 2, rows: 1, cells: [0, 1] }),
      true,
      2,
      ['x', 'y', 'zMin']
    );
  });
});

describe('buildSingleCutout corner placement', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  // 40mm span → autoCornerRadius saturates at its 5mm cap, the worst case for
  //. OVERSHOOT is the production no-lip value, so the cut runs from
  // z = WALL_HEIGHT - CUT_HEIGHT up to z = WALL_HEIGHT + CUT_RIM_CLEARANCE and
  // the wall's visible rim sits at z = WALL_HEIGHT.
  const CUT_WIDTH = 40;
  const CUT_HEIGHT = 30;
  const OVERSHOOT = CUT_RIM_CLEARANCE;
  const EXTRUDE_DEPTH = 8;
  const WALL_HEIGHT = 40;
  const CENTERED = { x: 0, y: 0, rotateZ: 0 };
  const FLOOR_Z = WALL_HEIGHT - CUT_HEIGHT;

  /**
   * Horizontal span of the cut across the thin Z slab starting at `z`.
   *
   * Measured on the positioned solid rather than the 2D profile on purpose:
   * `isInside2D` is winding-sensitive (`drawRoundedRectangle` emits a
   * counterClockwise blueprint and calls its own centre outside), and 2D
   * drawing booleans throw on these profiles. A 3D bounding box is immune to
   * both, and this exercises the real overshoot/`cutZ` placement — the half of
   * That decides whether an arc reaches the rim at all.
   */
  const spanAtZ = (
    shape: WallCutoutShape,
    z: number,
    cutHeight: number = CUT_HEIGHT,
    cornerSlack?: CornerSlack,
    radii?: CutoutCornerRadii
  ): number =>
    withScope((scope: DisposalScope) => {
      const cut = scope.register(
        buildSingleCutout(
          shape,
          CUT_WIDTH,
          cutHeight,
          OVERSHOOT,
          EXTRUDE_DEPTH,
          WALL_HEIGHT,
          CENTERED,
          cornerSlack,
          radii
        )
      );
      const slab = scope.register(
        box(-2 * CUT_WIDTH, 2 * CUT_WIDTH, -EXTRUDE_DEPTH, EXTRUDE_DEPTH, z, z + 0.001)
      );
      const clipped = intersect(cut, slab);
      expect(isOk(clipped), `slab intersection at z=${z}`).toBe(true);
      if (!isOk(clipped)) return NaN;
      const b = getBounds(scope.register(clipped.value));
      return b.xMax - b.xMin;
    });

  it('straddles the wall and overshoots the rim', () => {
    // The u-shape profile switched from drawRoundedRectangle to a pen for
    //, which flips the blueprint winding (counterClockwise → clockwise).
    // Winding can flip an extrusion's direction, so pin the placement: the cut
    // must stay centred on the wall face in Y and still clear the rim in Z.
    const b = withScope((scope: DisposalScope) =>
      getBounds(
        scope.register(
          buildSingleCutout(
            'u-shape',
            CUT_WIDTH,
            CUT_HEIGHT,
            OVERSHOOT,
            EXTRUDE_DEPTH,
            WALL_HEIGHT,
            CENTERED
          )
        )
      )
    );
    expect(b.yMin).toBeCloseTo(-EXTRUDE_DEPTH / 2, 3);
    expect(b.yMax).toBeCloseTo(EXTRUDE_DEPTH / 2, 3);
    expect(b.zMin).toBeCloseTo(FLOOR_Z, 3);
    expect(b.zMax).toBeCloseTo(WALL_HEIGHT + OVERSHOOT, 3);
  });

  it('opens the u-shape to full width at the rim (#3173)', () => {
    // The regression: a 5mm radius only clears a 2mm overshoot over the top 2mm
    // of its arc, so at rim level the arc had already pulled the opening in by
    // 5 - sqrt(5² - 2²) = 1mm per side — 2mm of visible flare on the wall's rim.
    expect(spanAtZ('u-shape', WALL_HEIGHT)).toBeCloseTo(CUT_WIDTH, 2);
  });

  it('keeps the u-shape full width through the trimmed overshoot', () => {
    // Nothing narrows anywhere in the strip the boolean consumes, so no arc can
    // survive down to the rim no matter how the overshoot is retuned.
    expect(spanAtZ('u-shape', WALL_HEIGHT + OVERSHOOT - 0.001)).toBeCloseTo(CUT_WIDTH, 2);
  });

  it('still rounds the u-shape bottom corners', () => {
    const r = autoCornerRadius(CUT_WIDTH);
    // At the floor the arcs have run their full radius in from each side. The
    // probe slab has thickness, over which the arc widens back out ~0.2mm, so
    // the tolerance is loose rather than an exact CUT_WIDTH - 2r.
    expect(spanAtZ('u-shape', FLOOR_Z)).toBeCloseTo(CUT_WIDTH - 2 * r, 0);
  });

  it('falls back to a plain rectangle when the radius degenerates', () => {
    // userCutHeight/2 - 0.01 drives safeR below the 0.1 threshold, so all four
    // corners stay square and the floor spans the full width.
    const tinyHeight = 0.2;
    expect(spanAtZ('u-shape', WALL_HEIGHT - tinyHeight, tinyHeight)).toBeCloseTo(CUT_WIDTH, 2);
  });

  it('squares the bottom corners when the cut spans the whole wall', () => {
    // The reported artifact: with no wall left beyond the cut edge, a 5mm bottom
    // fillet has nothing to blend into and stands up as a tapering fin welded to
    // the side wall. Zero slack must reach the floor at full width instead.
    expect(spanAtZ('u-shape', FLOOR_Z, CUT_HEIGHT, { left: 0, right: 0 })).toBeCloseTo(
      CUT_WIDTH,
      2
    );
  });

  it('caps each bottom corner by the wall left on its own side', () => {
    // Alignment can leave one end flush and the other deep in material, so the
    // radii are resolved per corner rather than from a single worst case.
    const r = autoCornerRadius(CUT_WIDTH);
    const flushLeft = spanAtZ('u-shape', FLOOR_Z, CUT_HEIGHT, { left: 0, right: Infinity });
    expect(flushLeft).toBeCloseTo(CUT_WIDTH - r, 0);
  });

  it('shrinks the fillet to the available slack rather than dropping it', () => {
    // Slack below the auto radius keeps a proportional fillet: the blend stays,
    // scaled to the column it runs into, so there is no cliff at exactly 100%.
    const slack = 2;
    expect(spanAtZ('u-shape', FLOOR_Z, CUT_HEIGHT, { left: slack, right: slack })).toBeCloseTo(
      CUT_WIDTH - 2 * slack,
      0
    );
  });

  it('leaves the funnel and scoop top corners square', () => {
    // Both are already square at the top; these guard against the u-shape fix
    // being generalised into the branches that never had the defect.
    expect(spanAtZ('funnel', WALL_HEIGHT + OVERSHOOT - 0.001)).toBeCloseTo(CUT_WIDTH, 2);
    expect(spanAtZ('scoop', WALL_HEIGHT + OVERSHOOT - 0.001)).toBeCloseTo(CUT_WIDTH, 2);
  });

  it('still rounds the funnel bottom corners', () => {
    // The funnel's sides are slanted, so its floor arcs do not inset by a flat
    // `r` per side — assert only that the floor is clearly pulled in from the
    // nominal 60% bottom width.
    expect(spanAtZ('funnel', FLOOR_Z)).toBeLessThan(CUT_WIDTH * 0.6 - 1);
  });

  // ─── Top round-over ────────────────────────────────────────────────────
  // The shoulder where the cut meets the rim. The cut FLARES outward as it
  // rises, so the material corner beside it comes out rounded — assert the
  // opening's width at three heights, since a square shoulder and a rounded
  // one have identical bounding boxes, triangle counts and watertightness.
  describe('top round-over', () => {
    const TOP_R = 5;
    const withTop = (top: number, bottom = 0): CutoutCornerRadii => ({ top, bottom });

    it('opens the cut by the radius on each side at the rim', () => {
      expect(spanAtZ('u-shape', WALL_HEIGHT, CUT_HEIGHT, undefined, withTop(TOP_R))).toBeCloseTo(
        CUT_WIDTH + 2 * TOP_R,
        1
      );
    });

    it('is back to the nominal span a radius below the rim', () => {
      // The arc is tangent to the cut's own side at exactly this depth, so
      // everything below it is the plain opening the user asked for.
      const z = WALL_HEIGHT - TOP_R - 0.5;
      expect(spanAtZ('u-shape', z, CUT_HEIGHT, undefined, withTop(TOP_R))).toBeCloseTo(
        CUT_WIDTH,
        2
      );
    });

    it('is a true arc between the two, not a chamfer', () => {
      // The blend's circle is centred at (span/2 + r, rim - r), so at depth d
      // below the rim the opening is still r - sqrt(r² - (r - d)²) wider per
      // side. A chamfer would close linearly instead, which is the only other
      // way to soften this corner.
      const openingAt = (depth: number): number =>
        CUT_WIDTH + 2 * (TOP_R - Math.sqrt(TOP_R * TOP_R - (TOP_R - depth) ** 2));
      for (const depth of [0.5, TOP_R / 2, TOP_R - 0.5]) {
        expect(
          spanAtZ('u-shape', WALL_HEIGHT - depth, CUT_HEIGHT, undefined, withTop(TOP_R)),
          `${depth}mm below the rim`
        ).toBeCloseTo(openingAt(depth), 1);
      }
      // The arc is tangent to the cut's own side where it lands, so it runs
      // out to nothing rather than meeting the wall at an angle: half a
      // millimetre above the landing it is 0.05mm wide, where a chamfer of the
      // same radius would still be a full 0.5mm per side.
      expect(openingAt(TOP_R - 0.5)).toBeLessThan(CUT_WIDTH + 0.2);
    });

    it('flares the scoop the same way', () => {
      expect(spanAtZ('scoop', WALL_HEIGHT, CUT_HEIGHT, undefined, withTop(TOP_R))).toBeCloseTo(
        CUT_WIDTH + 2 * TOP_R,
        1
      );
    });

    it("lands the funnel's round-over on its slope", () => {
      // The funnel's side runs from the profile's top corner down to 60% of
      // the span at the floor. A blend that drops vertically onto it leaves a
      // crease where the two meet; a tangent one hands over to the slope with
      // no change of direction, and the slope below keeps its taper.
      const bottomHW = (CUT_WIDTH * 0.6) / 2;
      const lean = (CUT_WIDTH / 2 - bottomHW) / (CUT_HEIGHT + OVERSHOOT);
      const sideAtRim = CUT_WIDTH / 2 - lean * OVERSHOOT;
      const blend = shoulderBlend(sideAtRim, 0, lean, TOP_R);
      const [cx, cy] = blend.centre;
      const landing = -blend.side[1];
      const openingAt = (depth: number): number =>
        2 *
        (depth <= landing
          ? cx - Math.sqrt(TOP_R * TOP_R - (cy + depth) ** 2)
          : sideAtRim - lean * depth);
      for (const depth of [0, 1, landing / 2, landing - 0.5, landing + 0.5, landing + 5]) {
        expect(
          spanAtZ('funnel', WALL_HEIGHT - depth, CUT_HEIGHT, undefined, withTop(TOP_R)),
          `${depth.toFixed(2)}mm below the rim`
        ).toBeCloseTo(openingAt(depth), 1);
      }
    });

    it('squares the shoulder where no wall is left beside the cut', () => {
      // Same rule the bottom fillet follows: with zero slack the round-over
      // would carve the neighbouring wall rather than its own shoulder.
      expect(
        spanAtZ('u-shape', WALL_HEIGHT, CUT_HEIGHT, { left: 0, right: 0 }, withTop(TOP_R))
      ).toBeCloseTo(CUT_WIDTH, 2);
    });

    it('caps each shoulder by the wall left on its own side', () => {
      const slack = 2;
      expect(
        spanAtZ('u-shape', WALL_HEIGHT, CUT_HEIGHT, { left: 0, right: Infinity }, withTop(TOP_R))
      ).toBeCloseTo(CUT_WIDTH + TOP_R, 1);
      expect(
        spanAtZ('u-shape', WALL_HEIGHT, CUT_HEIGHT, { left: slack, right: slack }, withTop(TOP_R))
      ).toBeCloseTo(CUT_WIDTH + 2 * slack, 1);
    });

    it('never rounds deeper than the cut itself', () => {
      // A 5mm round on a 3mm-deep cut would reach past the floor and eat the
      // wall under the opening. The clamp keeps the blend inside the cut.
      const shallow = 3;
      const atRim = spanAtZ('u-shape', WALL_HEIGHT, shallow, undefined, withTop(TOP_R));
      expect(atRim).toBeLessThanOrEqual(CUT_WIDTH + 2 * shallow + 0.01);
    });

    it('lands the blend on the LIP top, not the wall top, when the bin has one', () => {
      // A lipped bin overshoots by LIP_HEIGHT + CUT_RIM_CLEARANCE, so the
      // highest material is 4.4mm above `wallHeight`. Round to the wall top
      // instead and the lip is left perched square on a rounded wall — and the
      // blend is 4.4mm lower than anything a screenshot would show.
      const lipped = LIP_HEIGHT + CUT_RIM_CLEARANCE;
      const lipTop = WALL_HEIGHT + LIP_HEIGHT;
      const spanAtLipped = (z: number): number =>
        withScope((scope: DisposalScope) => {
          const cut = scope.register(
            buildSingleCutout(
              'u-shape',
              CUT_WIDTH,
              CUT_HEIGHT,
              lipped,
              EXTRUDE_DEPTH,
              WALL_HEIGHT,
              CENTERED,
              undefined,
              { top: TOP_R, bottom: 0 }
            )
          );
          const slab = scope.register(
            box(-2 * CUT_WIDTH, 2 * CUT_WIDTH, -EXTRUDE_DEPTH, EXTRUDE_DEPTH, z, z + 0.001)
          );
          const clipped = intersect(cut, slab);
          expect(isOk(clipped), `slab intersection at z=${z}`).toBe(true);
          if (!isOk(clipped)) return NaN;
          const b = getBounds(scope.register(clipped.value));
          return b.xMax - b.xMin;
        });
      expect(spanAtLipped(lipTop)).toBeCloseTo(CUT_WIDTH + 2 * TOP_R, 1);
      expect(spanAtLipped(lipTop - TOP_R - 0.5)).toBeCloseTo(CUT_WIDTH, 2);
    });

    it('leaves the shoulder square by default', () => {
      // The resolved default is 0, which is what keeps every design saved
      // before this control generating the geometry it always did.
      expect(spanAtZ('u-shape', WALL_HEIGHT)).toBeCloseTo(CUT_WIDTH, 2);
      expect(spanAtZ('scoop', WALL_HEIGHT)).toBeCloseTo(CUT_WIDTH, 2);
    });

    it('rounds both ends independently of the bottom fillet', () => {
      const both: CutoutCornerRadii = { top: TOP_R, bottom: 4 };
      expect(spanAtZ('u-shape', WALL_HEIGHT, CUT_HEIGHT, undefined, both)).toBeCloseTo(
        CUT_WIDTH + 2 * TOP_R,
        1
      );
      expect(spanAtZ('u-shape', FLOOR_Z, CUT_HEIGHT, undefined, both)).toBeCloseTo(
        CUT_WIDTH - 2 * 4,
        0
      );
    });
  });
});

describe('cutoutFloorRise against the built profile', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  const CUT_WIDTH = 40;
  const DROP = 18;
  const WALL_HEIGHT = 40;
  const COLLAR = 0;
  // A lipped bin's overshoot, so a scoop's chord takes the lip into account.
  const OVERSHOOT = COLLAR + LIP_HEIGHT + CUT_RIM_CLEARANCE;
  const LIP_ROOM = OVERSHOOT - CUT_RIM_CLEARANCE;

  /** Lowest Z the cutter reaches in a hair-thin slab at `x`. */
  const floorAt = (
    shape: WallCutoutShape,
    x: number,
    radii: CutoutCornerRadii,
    slack: CornerSlack
  ): number =>
    withScope((scope: DisposalScope) => {
      const cut = scope.register(
        buildSingleCutout(
          shape,
          CUT_WIDTH,
          DROP,
          OVERSHOOT,
          4,
          WALL_HEIGHT,
          { x: 0, y: 0, rotateZ: 0 },
          slack,
          radii,
          COLLAR
        )
      );
      const slab = scope.register(box(x - 0.005, x + 0.005, -5, 5, 0, 60));
      const clipped = intersect(cut, slab);
      if (!isOk(clipped)) return NaN;
      return getBounds(scope.register(clipped.value)).zMin;
    });

  const cases: ReadonlyArray<{
    shape: WallCutoutShape;
    radii: CutoutCornerRadii;
    slack: CornerSlack;
  }> = [
    { shape: 'u-shape', radii: { top: 0, bottom: 5 }, slack: { left: Infinity, right: Infinity } },
    // A flush end keeps no fillet on its own side only.
    { shape: 'u-shape', radii: { top: 2, bottom: 4 }, slack: { left: 0, right: Infinity } },
    { shape: 'funnel', radii: { top: 0, bottom: 3 }, slack: { left: Infinity, right: Infinity } },
    { shape: 'scoop', radii: { top: 0, bottom: 0 }, slack: { left: Infinity, right: Infinity } },
    { shape: 'scoop', radii: { top: 6, bottom: 0 }, slack: { left: Infinity, right: Infinity } },
  ];

  it.each(cases)('traces the $shape floor the kernel cuts', ({ shape, radii, slack }) => {
    const safe = safeCutoutCornerRadii(radii, CUT_WIDTH, DROP, LIP_ROOM, slack);
    const profile = {
      shape,
      cutWidth: CUT_WIDTH,
      drop: DROP,
      lipRoom: LIP_ROOM,
      collarHeight: COLLAR,
      rimClearance: CUT_RIM_CLEARANCE,
      safe,
    };
    for (const x of [-19.7, -17.3, -12, -3.1, 0.4, 8, 15.6, 18.2, 19.6]) {
      // The slab's lowest point is on its edge nearer the centre.
      const rise = cutoutFloorRise(profile, x - Math.sign(x) * 0.005);
      const want = WALL_HEIGHT - DROP + rise;
      // Past the floor a u-shape stands straight up to the rim.
      if (!Number.isFinite(rise) || want > WALL_HEIGHT) continue;
      expect(floorAt(shape, x, radii, slack), `${shape} at x=${x}`).toBeCloseTo(want, 2);
    }
  });
});
