import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_TRAY_BOTTOM } from '@/shared/types/bin';
import { resolveTrayBottomInputs } from './trayBottomInputs';
import type { BinParams } from '@/shared/types/bin';
import type { CellMask } from '@/shared/utils/cellMask';
import { deriveDimensions } from './pipeline/context';
import { floorPatternApplies, planFloorPattern } from './floorPatterns';
import { resolveDetachableFeet } from '@/shared/utils/detachableFeetPlan';
import {
  FLOOR_PATTERN_BORDER,
  floorWindowInset,
  nestingFloorWindowSpan,
} from './floorPatternWindow';
import { CLEARANCE, FOOT_INSET_BOT, SIZE, SOCKET_HEIGHT } from './generatorConstants';

function makeParams(overrides: Partial<BinParams> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 4,
    floorPattern: { enabled: true, pattern: 'round', scale: 0.5 },
    ...overrides,
  };
}

function plan(params: BinParams) {
  return planFloorPattern(params, deriveDimensions(params, false));
}

describe('floorPatternApplies', () => {
  it('requires the feature to be enabled', () => {
    const off = makeParams({ floorPattern: { enabled: false, pattern: 'round' } });
    expect(floorPatternApplies(off, deriveDimensions(off, false))).toBe(false);
    expect(floorPatternApplies(makeParams(), deriveDimensions(makeParams(), false))).toBe(true);
  });

  it('treats a design saved before the feature as off', () => {
    const legacy = makeParams({ floorPattern: undefined });
    expect(floorPatternApplies(legacy, deriveDimensions(legacy, false))).toBe(false);
  });

  it('rejects solid bins (no floor distinct from the body)', () => {
    const solid = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, solid: true } });
    expect(floorPatternApplies(solid, deriveDimensions(solid, false))).toBe(false);
  });

  it("rejects a solid STYLE even when base.solid didn't come along", () => {
    // The two are tied by a runtime constraint rule, not by migration, so a
    // hand-edited design can carry the style without the base flag.
    const crafted = makeParams({ style: 'solid' });
    expect(crafted.base.solid).toBe(false);
    expect(floorPatternApplies(crafted, deriveDimensions(crafted, false))).toBe(false);
  });

  it('rejects a crafted design that also stands raised shapes on the floor', () => {
    const peg = {
      id: 'p',
      shape: 'circle',
      x: 10,
      y: 10,
      width: 8,
      depth: 8,
      cutDepth: 10,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    } as const;
    const crafted = makeParams({ raisedShapes: [peg] });
    expect(floorPatternApplies(crafted, deriveDimensions(crafted, false))).toBe(false);
  });

  it('rejects a lightweight base (already open, no slab to perforate)', () => {
    const lite = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true } });
    expect(floorPatternApplies(lite, deriveDimensions(lite, false))).toBe(false);
  });
});

describe('planFloorPattern windows', () => {
  it('keeps Nesting drainage inside its mating skirt and at the lowered floor', () => {
    const params = makeParams({
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'lid',
        trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true, attachment: 'magnetic' },
      },
    });
    const dim = deriveDimensions(params, false);
    const inputs = resolveTrayBottomInputs(params);
    const result = plan(params);
    expect(result?.windows).toHaveLength(1);
    const window = result!.windows[0];
    expect(window.patternSpan).toBeLessThan(inputs.lidOuterW - 2 * inputs.cavityInset);
    expect(window.patternDepth).toBeLessThan(inputs.lidOuterD - 2 * inputs.cavityInset);
    // The panel predicts fit from this helper, so the two must agree exactly.
    expect(window.patternSpan).toBeCloseTo(
      nestingFloorWindowSpan(params.width, params.gridUnitMm),
      6
    );
    expect(window.patternDepth).toBeCloseTo(
      nestingFloorWindowSpan(params.depth, params.gridUnitMmY ?? params.gridUnitMm),
      6
    );
    expect(window.keepOuts).toHaveLength(4);
    expect(result!.cutZ0).toBeLessThan(-dim.baseOffsetZ);
    expect(result!.cutZ1).toBeGreaterThan(dim.floorThickness - dim.baseOffsetZ);
    expect(result!.cutZ1).toBeLessThan(dim.floorThickness);
    expect(plan({ ...params, cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] } })).toBeNull();
  });

  it('emits one window per socket cell, inset for the foot underside', () => {
    const result = plan(makeParams());
    expect(result?.windows).toHaveLength(4);

    const inset = floorWindowInset(DEFAULT_BIN_PARAMS.wallThickness);
    const expectedSpan = SIZE - CLEARANCE - 2 * inset;
    for (const window of result?.windows ?? []) {
      expect(window.patternSpan).toBeCloseTo(expectedSpan, 6);
      expect(window.patternDepth).toBeCloseTo(expectedSpan, 6);
    }
  });

  it('keeps every window inside the flat part of its foot', () => {
    const result = plan(makeParams());
    // A foot's underside stops FOOT_INSET_BOT in from the cell edge; anything past
    // that would exit through the baseplate-mating taper.
    const flatHalfSpan = (SIZE - CLEARANCE) / 2 - FOOT_INSET_BOT;
    for (const window of result?.windows ?? []) {
      const cellCenterX = Math.sign(window.x) * (SIZE / 2);
      expect(Math.abs(window.x - cellCenterX) + window.patternSpan / 2).toBeLessThanOrEqual(
        flatHalfSpan
      );
    }
  });

  it('spans the floor slab and the socket below it', () => {
    const result = plan(makeParams());
    expect(result?.cutZ0).toBeLessThan(-SOCKET_HEIGHT);
    expect(result?.cutZ1).toBeGreaterThan(DEFAULT_BIN_PARAMS.wallThickness);
  });

  it('gives a flat base one interior-wide window and stops at the floor', () => {
    const params = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' } });
    const result = plan(params);
    expect(result?.windows).toHaveLength(1);
    expect(result?.cutZ0).toBeGreaterThan(-SOCKET_HEIGHT);

    const dim = deriveDimensions(params, false);
    expect(result?.windows[0]?.patternSpan).toBeLessThan(dim.innerW);
  });

  it('splits each foot into four windows under half sockets', () => {
    const params = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, halfSockets: true } });
    expect(plan(params)?.windows).toHaveLength(16);
  });

  it('skips cells the mask leaves empty', () => {
    const params = makeParams({
      cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
    });
    expect(plan(params)?.windows).toHaveLength(3);
  });

  it('widens the inset when the wall is thicker than the foot taper', () => {
    const thick = 2 * FOOT_INSET_BOT;
    const params = makeParams({ wallThickness: thick });
    const result = plan(params);
    expect(result?.windows[0]?.patternSpan).toBeCloseTo(
      SIZE - CLEARANCE - 2 * floorWindowInset(thick),
      6
    );
  });
});

describe('planFloorPattern keep-outs', () => {
  it('reserves the magnet pockets', () => {
    const params = makeParams({
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet' },
    });
    const window = plan(params)?.windows[0];
    // Four corner pockets per foot, all inside the window.
    expect(window?.keepOuts).toHaveLength(4);
  });

  it('reserves only the drilled pockets when holes sit at the corners alone', () => {
    const corners = { ...DEFAULT_BIN_PARAMS.base, style: 'magnet' as const, cornerHolesOnly: true };
    const windows = plan(makeParams({ base: corners }))?.windows ?? [];
    expect(windows.map((w) => w.keepOuts.length)).toEqual([1, 1, 1, 1]);
  });

  it('reserves the screw bores detachable feet drill at the corners', () => {
    const params = makeParams({
      width: 2.5,
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'screw',
        feet: 'detachable',
        cornerHolesOnly: true,
      },
    });
    const dim = deriveDimensions(params, false);
    expect(dim.detachableFeet).toBe(true);
    const centres = (planFloorPattern(params, dim)?.windows ?? []).flatMap((w) =>
      w.keepOuts.map((k) => `${w.x + (k.uMin + k.uMax) / 2},${w.y + (k.zMin + k.zMax) / 2}`)
    );
    for (const [x, y] of resolveDetachableFeet(params).screw?.positions ?? []) {
      expect(centres).toContain(`${x},${y}`);
    }
  });

  it('reserves the corners an underside-relief base drills in a split cell', () => {
    // 2x2 at half-unit resolution with only the top-right half-unit removed, so
    // the lightweight base splits that cell into three half cells.
    const notch: CellMask = { cols: 4, rows: 4, cells: [...Array<1>(15).fill(1), 0] };
    const params = makeParams({
      cellMask: notch,
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'magnet',
        lightweight: true,
        lightweightMode: 'underside',
        cornerHolesOnly: true,
      },
    });
    const dim = deriveDimensions(params, false);
    const centres = (planFloorPattern(params, dim)?.windows ?? []).flatMap((w) =>
      w.keepOuts.map((k) => `${w.x + (k.uMin + k.uMax) / 2},${w.y + (k.zMin + k.zMax) / 2}`)
    );
    expect(centres.sort()).toEqual(['-34,-34', '-34,34', '10.5,34', '34,-34', '34,10.5']);
  });

  it('reserves a 10mm pocket where the foot drills it, pulled in from the flank', () => {
    const params = makeParams({
      width: 1,
      depth: 1,
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet', magnetDiameter: 10 },
    });
    const centres = (plan(params)?.windows ?? []).flatMap((w) =>
      w.keepOuts.map((k) => [w.x + (k.uMin + k.uMax) / 2, w.y + (k.zMin + k.zMax) / 2])
    );
    expect(centres).toHaveLength(4);
    for (const [x, y] of centres) {
      expect(Math.abs(x)).toBeCloseTo(12.4, 6);
      expect(Math.abs(y)).toBeCloseTo(12.4, 6);
    }
  });

  it("reserves a half foot's corner pocket 8mm from the bin's edge", () => {
    const params = makeParams({
      width: 1.5,
      depth: 1,
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet', cornerHolesOnly: true },
    });
    const centres = (plan(params)?.windows ?? []).flatMap((w) =>
      w.keepOuts.map((k) => `${w.x + (k.uMin + k.uMax) / 2},${w.y + (k.zMin + k.zMax) / 2}`)
    );
    expect(centres.sort()).toEqual(['-23.5,-13', '-23.5,13', '23.5,-13', '23.5,13']);
  });

  it("reserves the half foot's centred pocket when a chamfer there would thin its wall", () => {
    const params = makeParams({
      width: 1.5,
      depth: 1,
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'magnet',
        cornerHolesOnly: true,
        magnetChamfer: true,
      },
    });
    const centres = (plan(params)?.windows ?? []).flatMap((w) =>
      w.keepOuts.map((k) => `${w.x + (k.uMin + k.uMax) / 2},${w.y + (k.zMin + k.zMax) / 2}`)
    );
    expect(centres.sort()).toEqual(['-23.5,-13', '-23.5,13', '21,-13', '21,13']);
  });

  it("reserves a half foot's corner pocket when only the magnet mouth takes the chamfer", () => {
    // The 6mm screw is wider than the 4mm magnet's chamfered mouth, so the
    // half foot's hole keeps its wall 8mm from the bin's edge.
    const params = makeParams({
      width: 1.5,
      depth: 1,
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'magnet_and_screw',
        magnetDiameter: 4,
        screwDiameter: 6,
        cornerHolesOnly: true,
        magnetChamfer: true,
      },
    });
    const centres = (plan(params)?.windows ?? []).flatMap((w) =>
      w.keepOuts.map((k) => `${w.x + (k.uMin + k.uMax) / 2},${w.y + (k.zMin + k.zMax) / 2}`)
    );
    expect(centres.sort()).toEqual(['-23.5,-13', '-23.5,13', '23.5,-13', '23.5,13']);
  });

  it("keeps an L-shaped bin's five corner pockets, not the removed cell's", () => {
    const corners = { ...DEFAULT_BIN_PARAMS.base, style: 'magnet' as const, cornerHolesOnly: true };
    // 2x2 at half-unit resolution, bottom row first, top-right unit removed.
    const lShape: CellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0],
    };
    const windows = plan(makeParams({ base: corners, cellMask: lShape }))?.windows ?? [];
    expect(windows.reduce((n, w) => n + w.keepOuts.length, 0)).toBe(5);
  });

  it.each(['flat', 'lid'] as const)(
    'reserves the cut-out cells of a custom shape on a %s base',
    (style) => {
      const cellMask: CellMask = {
        cols: 4,
        rows: 4,
        cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1],
      };
      const params = makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, style }, cellMask });
      const keepOuts = plan(params)?.windows[0].keepOuts ?? [];
      const reach = CLEARANCE / 2 + params.wallThickness + FLOOR_PATTERN_BORDER;
      expect(keepOuts).toEqual([
        { uMin: SIZE / 2 - reach, uMax: SIZE + reach, zMin: -reach, zMax: SIZE / 2 + reach },
      ]);
    }
  );

  it('reserves the footprint of a divider that crosses a foot', () => {
    expect(plan(makeParams())?.windows[0]?.keepOuts).toHaveLength(0);

    // Three columns across a two-cell bin puts a divider mid-foot.
    const divided = plan(
      makeParams({
        compartments: { cols: 3, rows: 1, cells: [0, 1, 2], thickness: 1.2 },
      })
    )?.windows[0];
    expect(divided?.keepOuts.length ?? 0).toBeGreaterThan(0);
  });

  it('reserves the walls that close the gaps between moved dividers', () => {
    const base = { ...DEFAULT_BIN_PARAMS.base, style: 'flat' as const };
    const moved = { offsetStart: 20, offsetEnd: 20 };
    const params = makeParams({
      base,
      compartments: {
        cols: 2,
        rows: 2,
        thickness: 1.2,
        cells: [0, 1, 2, 3],
        dividerHeight: 10,
        dividerOverrides: [
          { compartmentA: 0, compartmentB: 2, ...moved },
          { compartmentA: 2, compartmentB: 3, ...moved },
        ],
      },
    });
    // Without it, nothing stands on the centre line between the two rows' walls.
    const covers = (u: number, v: number): boolean | undefined =>
      plan(params)?.windows[0].keepOuts.some(
        (k) => u >= k.uMin && u <= k.uMax && v >= k.zMin && v <= k.zMax
      );
    expect(covers(0, 10)).toBe(true);
    expect(covers(-10, 10)).toBe(false);
  });

  it('reserves an angled divider as far as the moved one that it is cut up to', () => {
    const moves = [
      [0, 1, -5, 5],
      [2, 3, 20, 20],
      [0, 2, 15, 15],
      [1, 3, 15, 15],
    ];
    const compartments = {
      cols: 2,
      rows: 2,
      thickness: 1.2,
      cells: [0, 1, 2, 3],
      dividerOverrides: moves.map(([compartmentA, compartmentB, offsetStart, offsetEnd]) => ({
        compartmentA,
        compartmentB,
        offsetStart,
        offsetEnd,
      })),
    };
    const params = makeParams({
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' },
      compartments,
    });
    const keepOuts = plan(params)?.windows[0].keepOuts ?? [];
    const holds = (u: number, v: number): boolean =>
      keepOuts.some((k) => u >= k.uMin && u <= k.uMax && v >= k.zMin && v <= k.zMax);
    // The divider's line passes 7.5 mm at 10 mm from the junction, where its own cell has ended.
    expect(holds(7.5, 10)).toBe(true);
    expect(holds(20, 10)).toBe(false);
  });

  it('needs no keep-out for a divider that lands on a cell boundary', () => {
    // The window inset already holds more material aside than the divider
    // occupies, so a 2-column split of a 2-cell bin clears itself.
    const divided = plan(
      makeParams({
        compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2 },
      })
    );
    expect(divided?.windows.every((w) => w.keepOuts.length === 0)).toBe(true);
  });

  it('reserves the scoop ramp footing', () => {
    const scooped = plan(
      makeParams({
        height: 6,
        scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
      })
    );
    const anyKeepOut = (scooped?.windows ?? []).some((w) => w.keepOuts.length > 0);
    expect(anyKeepOut).toBe(true);
  });
});
