import { describe, it, expect } from 'vitest';
import {
  resolveOuterCutouts,
  collectDividers,
  buildDividerBlends,
  computeRampZones,
  computeDividerJunctionZones,
  computeWallPatternInputs,
} from './dividerBlendBuilder';
import type { BinParams, DividerOverride } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS, DISABLED_WALL_CUTOUT } from '@/shared/constants/bin';
import { LIP_SMALL_TAPER } from './generatorConstants';
import type { CutoutFrame } from './wallCutoutPaths';

const BASE_PARAMS: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 2,
  height: 3,
  gridUnitMm: 42,
  heightUnitMm: 7,
  wallThickness: 1.2,
  style: 'standard',
  compartments: {
    rows: 1,
    cols: 2,
    thickness: 1.2,
    cells: [0, 1],
  },
  walls: {
    enabled: true,
    shape: 'u-shape' as const,
    width: 0,
    depth: 0,
    front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
    back: DISABLED_WALL_CUTOUT,
    left: DISABLED_WALL_CUTOUT,
    right: DISABLED_WALL_CUTOUT,
    interior: DISABLED_WALL_CUTOUT,
  },
};

function makeParams(overrides: Partial<BinParams> = {}): BinParams {
  return { ...BASE_PARAMS, ...overrides };
}

// 2×2 bin inner dimensions: (2*42 - 2*1.2) = 81.6mm per axis
const INNER_W = 2 * 42 - 2 * 1.2;
const INNER_D = 2 * 42 - 2 * 1.2;
const WALL_HEIGHT = 3 * 7; // 21mm
const FRAME: CutoutFrame = {
  innerW: INNER_W,
  innerD: INNER_D,
  wallHeight: WALL_HEIGHT,
  collarHeight: 0,
  hasLip: true,
  dividerTopZ: WALL_HEIGHT - LIP_SMALL_TAPER,
  dividersBaked: false,
  depthPadding: 0,
};

describe('resolveOuterCutouts', () => {
  it('returns empty when walls disabled', () => {
    const params = makeParams({ walls: { ...BASE_PARAMS.walls, enabled: false } });
    expect(resolveOuterCutouts(params, INNER_W, INNER_D, WALL_HEIGHT)).toEqual([]);
  });

  it('returns cutout info for enabled sides', () => {
    const cutouts = resolveOuterCutouts(BASE_PARAMS, INNER_W, INNER_D, WALL_HEIGHT);
    expect(cutouts).toHaveLength(1);
    expect(cutouts[0].side).toBe('front');
    expect(cutouts[0].cutWidth).toBeGreaterThan(0);
    expect(cutouts[0].userCutHeight).toBeGreaterThan(0);
    expect(cutouts[0].cutBottom).toBeLessThan(WALL_HEIGHT);
  });

  it('computes correct cut dimensions for percentage-based width', () => {
    const cutouts = resolveOuterCutouts(BASE_PARAMS, INNER_W, INNER_D, WALL_HEIGHT);
    const interiorH = WALL_HEIGHT - BASE_PARAMS.wallThickness;
    expect(cutouts[0].cutWidth).toBeCloseTo(INNER_W * 0.7, 1);
    expect(cutouts[0].userCutHeight).toBeCloseTo(interiorH * 0.5, 1);
  });

  it('returns cutouts for multiple sides', () => {
    const params = makeParams({
      walls: {
        ...BASE_PARAMS.walls,
        front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
        back: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 50, depth: 30 },
      },
    });
    const cutouts = resolveOuterCutouts(params, INNER_W, INNER_D, WALL_HEIGHT);
    expect(cutouts).toHaveLength(2);
    expect(cutouts.map((c) => c.side)).toEqual(['front', 'back']);
  });

  it('skips sides with zero width or depth', () => {
    const params = makeParams({
      walls: {
        ...BASE_PARAMS.walls,
        front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 0, depth: 50 },
      },
    });
    const cutouts = resolveOuterCutouts(params, INNER_W, INNER_D, WALL_HEIGHT);
    expect(cutouts).toHaveLength(0);
  });
});

describe('collectDividers', () => {
  it('returns empty for single-compartment bins', () => {
    const params = makeParams({
      compartments: { rows: 1, cols: 1, thickness: 1.2, cells: [0] },
    });
    expect(collectDividers(params, INNER_W, INNER_D)).toEqual([]);
  });

  it('returns empty when all cells share one ID', () => {
    const params = makeParams({
      compartments: { rows: 1, cols: 2, thickness: 1.2, cells: [0, 0] },
    });
    expect(collectDividers(params, INNER_W, INNER_D)).toEqual([]);
  });

  it('returns one vertical divider for 2×1 grid with different IDs', () => {
    const dividers = collectDividers(BASE_PARAMS, INNER_W, INNER_D);
    expect(dividers).toHaveLength(1);
    expect(dividers[0].axis).toBe('vertical');
    expect(dividers[0].posAlongPerp).toBeCloseTo(0, 1); // centered
    expect(dividers[0].spanStart).toBeCloseTo(-INNER_D / 2, 1);
    expect(dividers[0].spanEnd).toBeCloseTo(INNER_D / 2, 1);
  });

  it('returns vertical and horizontal dividers for 2×2 grid', () => {
    const params = makeParams({
      compartments: { rows: 2, cols: 2, thickness: 1.2, cells: [0, 1, 2, 3] },
    });
    const dividers = collectDividers(params, INNER_W, INNER_D);
    const verticals = dividers.filter((d) => d.axis === 'vertical');
    const horizontals = dividers.filter((d) => d.axis === 'horizontal');
    expect(verticals).toHaveLength(1);
    expect(horizontals).toHaveLength(1);
  });

  it('omits walls between merged cells', () => {
    const params = makeParams({
      compartments: { rows: 1, cols: 3, thickness: 1.2, cells: [0, 0, 1] },
    });
    const dividers = collectDividers(params, INNER_W, INNER_D);
    // Only one divider between cell 1 (id=0) and cell 2 (id=1)
    expect(dividers).toHaveLength(1);
    expect(dividers[0].axis).toBe('vertical');
  });
});

describe('buildDividerBlends', () => {
  it('returns null for slotted bins', () => {
    const params = makeParams({ style: 'slotted' });
    expect(buildDividerBlends(params, FRAME)).toBeNull();
  });

  it('returns null when walls disabled', () => {
    const params = makeParams({ walls: { ...BASE_PARAMS.walls, enabled: false } });
    expect(buildDividerBlends(params, FRAME)).toBeNull();
  });

  it('returns null for single-compartment bins', () => {
    const params = makeParams({
      compartments: { rows: 1, cols: 1, thickness: 1.2, cells: [0] },
    });
    expect(buildDividerBlends(params, FRAME)).toBeNull();
  });

  it('returns null when no cutouts are enabled', () => {
    const params = makeParams({
      walls: {
        ...BASE_PARAMS.walls,
        front: DISABLED_WALL_CUTOUT,
      },
    });
    expect(buildDividerBlends(params, FRAME)).toBeNull();
  });
});

describe('computeRampZones', () => {
  it('returns empty when walls disabled', () => {
    const params = makeParams({ walls: { ...BASE_PARAMS.walls, enabled: false } });
    expect(computeRampZones('front', params, FRAME)).toEqual([]);
  });

  it('returns empty for slotted bins', () => {
    const params = makeParams({ style: 'slotted' });
    expect(computeRampZones('front', params, FRAME)).toEqual([]);
  });

  it('returns empty when no dividers exist', () => {
    const params = makeParams({
      compartments: { rows: 1, cols: 1, thickness: 1.2, cells: [0] },
    });
    expect(computeRampZones('front', params, FRAME)).toEqual([]);
  });

  it('returns empty for walls without cutouts', () => {
    expect(computeRampZones('back', BASE_PARAMS, FRAME)).toEqual([]);
  });

  it('returns ramp zones only for dividers genuinely at a cutout edge', () => {
    // 3×1 grid: dividers at ±INNER_W/3 (~±13.6mm).
    // Wide cutout (30% width = 24.48mm): edges at ±12.24mm.
    // Gap from cutout edge to nearest divider: 13.6 - 12.24 = 1.36mm — a
    // sub-wall sliver → the ramp blends the divider end.
    const params = makeParams({
      compartments: { rows: 1, cols: 3, thickness: 1.2, cells: [0, 1, 2] },
      walls: {
        ...BASE_PARAMS.walls,
        front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 30, depth: 80 },
      },
    });
    const zones = computeRampZones('front', params, FRAME);
    expect(zones.length).toBeGreaterThan(0);
    for (const zone of zones) {
      expect(zone).toEqual(
        expect.objectContaining({
          offsetAlongWall: expect.any(Number),
          width: expect.any(Number),
          height: expect.any(Number),
        })
      );
    }
  });

  it('does NOT ramp a divider that is clear of the opening (#2276)', () => {
    // Same 3×1 grid, dividers at ±13.6mm. Narrow cutout (15% = 12.24mm) with
    // edges at ±6.12mm leaves a 7.48mm gap of clear wall to the nearest
    // divider. The old code ramped it anyway because 7.48 < userCutHeight
    // (15.84mm at 80% depth) — a tall cutout slanting a straight divider a
    // whole compartment away. A tall/narrow cutout must not change this.
    const params = makeParams({
      compartments: { rows: 1, cols: 3, thickness: 1.2, cells: [0, 1, 2] },
      walls: {
        ...BASE_PARAMS.walls,
        front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 15, depth: 80 },
      },
    });
    expect(computeRampZones('front', params, FRAME)).toEqual([]);
  });

  it('leaves no ramp on a divider that a rounded shoulder lowers along the path', () => {
    // A 3u lipless bin: the 1.2 mm dividers at x = +-20.52 sit 1 mm outside a
    // 39 mm opening, under its 5 mm shoulder.
    const innerW = 3 * 42 - 0.5 - 2.4;
    const frame: CutoutFrame = {
      innerW,
      innerD: innerW,
      wallHeight: 37.25,
      collarHeight: 0,
      hasLip: false,
      dividerTopZ: 37.25,
      dividersBaked: false,
      depthPadding: 0,
    };
    const front = { ...DISABLED_WALL_CUTOUT, enabled: true, widthMm: 39, depthMm: 18 };
    const withInterior = (enabled: boolean): BinParams =>
      makeParams({
        width: 3,
        depth: 3,
        height: 6,
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false },
        compartments: { rows: 1, cols: 3, thickness: 1.2, cells: [0, 1, 2] },
        walls: {
          ...BASE_PARAMS.walls,
          cornerRadiusTop: 5,
          front,
          interior: { ...DISABLED_WALL_CUTOUT, enabled, width: 40, depth: 50 },
        },
      });
    // Without the path, both dividers keep the ramp that blends them into the opening.
    expect(computeRampZones('front', withInterior(false), frame)).toHaveLength(2);
    expect(computeRampZones('front', withInterior(true), frame)).toEqual([]);

    // A matching back opening carries the same path, and the planner keeps one
    // of the two coincident cuts: the back end still must not ramp.
    const both = withInterior(true);
    const bothWalls: BinParams = { ...both, walls: { ...both.walls, back: front } };
    expect(computeRampZones('front', bothWalls, frame)).toEqual([]);
    expect(computeRampZones('back', bothWalls, frame)).toEqual([]);
  });
});

describe('computeDividerJunctionZones (#1345)', () => {
  it('returns empty for slotted bins', () => {
    const params = makeParams({ style: 'slotted' });
    expect(computeDividerJunctionZones('front', params, INNER_W, INNER_D, WALL_HEIGHT)).toEqual([]);
  });

  it('returns empty when no dividers exist', () => {
    const params = makeParams({
      compartments: { rows: 1, cols: 1, thickness: 1.2, cells: [0] },
    });
    expect(computeDividerJunctionZones('front', params, INNER_W, INNER_D, WALL_HEIGHT)).toEqual([]);
  });

  it('returns zones for perpendicular dividers touching the wall', () => {
    // 2×1 grid: one vertical divider at x=0, spanning full depth.
    // Vertical dividers are perpendicular to front/back walls.
    const params = makeParams({
      walls: { ...BASE_PARAMS.walls, front: DISABLED_WALL_CUTOUT },
    });
    const zones = computeDividerJunctionZones('front', params, INNER_W, INNER_D, WALL_HEIGHT);
    expect(zones).toHaveLength(1);
    expect(zones[0].offsetAlongWall).toBeCloseTo(0, 1); // centered divider
    expect(zones[0].height).toBe(WALL_HEIGHT);
    expect(zones[0].width).toBeGreaterThan(BASE_PARAMS.wallThickness);
  });

  it('returns zones for back wall too', () => {
    const params = makeParams({
      walls: { ...BASE_PARAMS.walls, front: DISABLED_WALL_CUTOUT },
    });
    const zones = computeDividerJunctionZones('back', params, INNER_W, INNER_D, WALL_HEIGHT);
    expect(zones).toHaveLength(1);
    expect(zones[0].offsetAlongWall).toBeCloseTo(0, 1);
  });

  it('returns empty for walls parallel to the divider', () => {
    // 2×1 grid: vertical divider is parallel to left/right walls.
    const zones = computeDividerJunctionZones('left', BASE_PARAMS, INNER_W, INNER_D, WALL_HEIGHT);
    expect(zones).toEqual([]);
  });

  it('returns zones for horizontal dividers touching left/right walls', () => {
    const params = makeParams({
      compartments: { rows: 2, cols: 1, thickness: 1.2, cells: [0, 1] },
      walls: { ...BASE_PARAMS.walls, front: DISABLED_WALL_CUTOUT },
    });
    const leftZones = computeDividerJunctionZones('left', params, INNER_W, INNER_D, WALL_HEIGHT);
    expect(leftZones).toHaveLength(1);
    expect(leftZones[0].offsetAlongWall).toBeCloseTo(0, 1);

    const rightZones = computeDividerJunctionZones('right', params, INNER_W, INNER_D, WALL_HEIGHT);
    expect(rightZones).toHaveLength(1);
  });

  it('returns multiple zones for multi-column grids', () => {
    const params = makeParams({
      compartments: { rows: 1, cols: 3, thickness: 1.2, cells: [0, 1, 2] },
      walls: { ...BASE_PARAMS.walls, front: DISABLED_WALL_CUTOUT },
    });
    const zones = computeDividerJunctionZones('front', params, INNER_W, INNER_D, WALL_HEIGHT);
    expect(zones).toHaveLength(2); // two vertical dividers
    // Dividers at -INNER_W/6 and +INNER_W/6 from center
    expect(zones[0].offsetAlongWall).not.toBeCloseTo(zones[1].offsetAlongWall, 1);
  });

  it('works independently of wall cutout configuration', () => {
    // Same compartments, different cutout configs → same junction zones
    const paramsNoCutout = makeParams({
      walls: { ...BASE_PARAMS.walls, front: DISABLED_WALL_CUTOUT },
    });
    const paramsWithCutout = makeParams(); // front cutout enabled
    const zonesNoCutout = computeDividerJunctionZones(
      'front',
      paramsNoCutout,
      INNER_W,
      INNER_D,
      WALL_HEIGHT
    );
    const zonesWithCutout = computeDividerJunctionZones(
      'front',
      paramsWithCutout,
      INNER_W,
      INNER_D,
      WALL_HEIGHT
    );
    expect(zonesNoCutout).toEqual(zonesWithCutout);
  });

  it('works when wall cutouts feature is entirely disabled (#1350)', () => {
    // walls.enabled = false (cutout feature off) should still produce junction zones
    const params = makeParams({
      walls: {
        ...BASE_PARAMS.walls,
        enabled: false,
        front: DISABLED_WALL_CUTOUT,
      },
    });
    const zones = computeDividerJunctionZones('front', params, INNER_W, INNER_D, WALL_HEIGHT);
    expect(zones).toHaveLength(1);
    expect(zones[0].height).toBe(WALL_HEIGHT);
  });

  const zonesWith = (
    side: 'front' | 'back' | 'left' | 'right',
    compartments: BinParams['compartments']
  ) => {
    const params = makeParams({ compartments });
    const direct = computeDividerJunctionZones(side, params, INNER_W, INNER_D, WALL_HEIGHT);
    const inputs = computeWallPatternInputs(params, FRAME);
    expect(
      computeDividerJunctionZones(side, params, INNER_W, INNER_D, WALL_HEIGHT, inputs)
    ).toEqual(direct);
    return direct;
  };
  const moved = (offsetStart: number, offsetEnd: number, rakeDeg?: number): DividerOverride => ({
    compartmentA: 0,
    compartmentB: 1,
    offsetStart,
    offsetEnd,
    rakeDeg,
  });
  const COLUMNS = { rows: 1, cols: 2, thickness: 1.2, cells: [0, 1] };
  const ROWS = { rows: 2, cols: 1, thickness: 1.2, cells: [0, 1] };

  it.each([
    ['vertical', 'front', COLUMNS],
    ['vertical', 'back', COLUMNS],
    ['horizontal', 'left', ROWS],
    ['horizontal', 'right', ROWS],
  ] as const)('moves the zone of a shifted %s divider on the %s wall', (_axis, side, grid) => {
    const compartments = { ...grid, cells: [...grid.cells] };
    const [straight] = zonesWith(side, compartments);
    const zones = zonesWith(side, { ...compartments, dividerOverrides: [moved(5, 5)] });
    expect(zones).toEqual([{ ...straight, offsetAlongWall: 5 }]);
  });

  it('keeps shifted dividers apart by pair', () => {
    const zones = zonesWith('front', {
      rows: 1,
      cols: 3,
      thickness: 1.2,
      cells: [0, 1, 2],
      dividerOverrides: [moved(-4, -4)],
    });
    const offsets = zones.map((z) => z.offsetAlongWall).sort((a, b) => a - b);
    expect(offsets).toHaveLength(2);
    expect(offsets[0]).toBeCloseTo(-INNER_W / 6 - 4, 6);
    expect(offsets[1]).toBeCloseTo(INNER_W / 6, 6);
  });

  it('makes a zone only on the wall that a shifted divider reaches', () => {
    const compartments = {
      rows: 2,
      cols: 2,
      thickness: 1.2,
      cells: [0, 1, 2, 2],
      dividerOverrides: [moved(5, 5)],
    };
    expect(zonesWith('front', compartments).map((z) => z.offsetAlongWall)).toEqual([5]);
    expect(zonesWith('back', compartments)).toEqual([]);
  });

  it.each([
    ['angled', moved(-5, 5)],
    ['leaning', moved(0, 0, 20)],
    ['shifted and leaning', moved(5, 5, 20)],
  ])('makes no zone for an %s divider', (_name, override) => {
    expect(zonesWith('front', { ...COLUMNS, dividerOverrides: [override] })).toEqual([]);
  });

  it('gives a shifted divider beside a cutout no ramp', () => {
    const front = { ...DISABLED_WALL_CUTOUT, enabled: true, widthMm: 20, depth: 50 };
    const walls = { ...BASE_PARAMS.walls, front };
    const [cutout] = resolveOuterCutouts(makeParams({ walls }), INNER_W, INNER_D, WALL_HEIGHT);
    const shift = cutout.cutRight + 0.5;
    const compartments = { ...COLUMNS, dividerOverrides: [moved(shift, shift)] };
    expect(computeRampZones('front', makeParams({ walls, compartments }), FRAME)).toEqual([]);
  });
});
