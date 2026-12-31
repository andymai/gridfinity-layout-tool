import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS, DISABLED_WALL_CUTOUT } from '@/shared/constants/bin';
import { DEFAULT_TRAY_BOTTOM } from '@/shared/types/bin';
import type { ResolvedBaseplateParams, BinParams, Cutout } from '@/shared/types/bin';
import {
  BASE_TIMEOUT_MS,
  BASEPLATE_CONNECTOR_BONUS_MS,
  BASEPLATE_LIGHTWEIGHT_BONUS_MS,
  BASEPLATE_MAGNET_BONUS_CAP_MS,
  BASEPLATE_MAGNET_MS_PER_CELL,
  BASEPLATE_MAX_TIMEOUT_MS,
  HEX_PATTERN_BONUS_MS,
  HEX_PLUS_CUTOUT_BONUS_MS,
  HEX_FOOTPRINT_BONUS_MS_PER_CELL,
  HEX_FOOTPRINT_BONUS_FLOOR_CELLS,
  HEIGHT_BONUS_MS,
  KUMIKO_PATTERN_BONUS_MS,
  KUMIKO_PERIMETER_BONUS_MS_PER_CELL,
  DIVIDER_PATTERN_MS_PER_SEGMENT,
  KUMIKO_DIVIDER_MS_PER_SEGMENT,
  FLOOR_PATTERN_BONUS_MS,
  TAPER_MULTI_COMPARTMENT_BONUS_MS,
  TAPER_MS_PER_COMPARTMENT,
  FLOOR_PATTERN_MS_PER_CELL,
  FLOOR_TEXTURE_MS_PER_CELL,
  WALL_TEXTURE_MS_PER_UNIT,
  MAX_TIMEOUT_MS,
  EXPORT_TIMEOUT_MULTIPLIER,
  EXPORT_MAX_TIMEOUT_MS,
  computeBaseplateTimeoutMs,
  computeBaseplateExportTimeoutMs,
  computeExportTimeoutMs,
  computeGenerationTimeoutMs,
  computeSplitExportTimeoutMs,
  SPLIT_PIECE_MS_PER_CELL,
  SCOOP_MS_PER_RAMP,
  MESH_IMPRINT_MS_PER_ASSET,
  MESH_IMPRINT_MS_PER_TRIANGLE,
} from './generationTimeout';

const HEX_ON = { enabled: true, pattern: 'honeycomb' } as const;
const KUMIKO_ON = { enabled: true, pattern: 'mitsukude' } as const;

function params(overrides: Partial<BinParams> = {}): BinParams {
  return { ...DEFAULT_BIN_PARAMS, ...overrides };
}

function bpParams(overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams {
  // lightweight defaults to `false` here so base-case assertions aren't
  // polluted by the implicit "undefined = on" bonus. Tests that care about
  // the lightweight bonus opt in explicitly.
  return {
    width: 2,
    depth: 2,
    gridUnitMm: 42,
    magnetHoles: false,
    magnetDiameter: 6.5,
    magnetDepth: 2.4,
    paddingLeft: 0,
    paddingRight: 0,
    paddingFront: 0,
    paddingBack: 0,
    fractionalEdgeX: 'end',
    fractionalEdgeY: 'end',
    lightweight: false,
    ...overrides,
  };
}

describe('computeGenerationTimeoutMs', () => {
  it('returns the base timeout for a trivial bin', () => {
    expect(computeGenerationTimeoutMs(params({ height: 3 }))).toBe(BASE_TIMEOUT_MS);
  });

  it('raises the budget floor to minTimeoutMs, but never below the static budget or above the ceiling', () => {
    const p = params({ height: 3 }); // static budget = BASE_TIMEOUT_MS
    // A device floor above the static budget wins.
    expect(computeGenerationTimeoutMs(p, BASE_TIMEOUT_MS + 20_000)).toBe(BASE_TIMEOUT_MS + 20_000);
    // A device floor below the static budget does not lower it.
    expect(computeGenerationTimeoutMs(p, 1_000)).toBe(BASE_TIMEOUT_MS);
    // The ceiling still bounds it.
    expect(computeGenerationTimeoutMs(p, MAX_TIMEOUT_MS * 5)).toBe(MAX_TIMEOUT_MS);
    // A non-finite floor is ignored.
    expect(computeGenerationTimeoutMs(p, NaN)).toBe(BASE_TIMEOUT_MS);
  });

  it('adds a pattern bonus when the hex pattern is enabled', () => {
    const t = computeGenerationTimeoutMs(
      params({
        height: 3,
        wallPattern: { enabled: true, pattern: 'honeycomb' },
      })
    );
    expect(t).toBe(BASE_TIMEOUT_MS + HEX_PATTERN_BONUS_MS);
  });

  it('stacks the cutout bonus only when a side is actually active', () => {
    const allSidesOff = {
      ...DEFAULT_BIN_PARAMS.walls,
      enabled: true,
      front: DISABLED_WALL_CUTOUT,
      back: DISABLED_WALL_CUTOUT,
      left: DISABLED_WALL_CUTOUT,
      right: DISABLED_WALL_CUTOUT,
      interior: DISABLED_WALL_CUTOUT,
    };
    const base = params({
      height: 3,
      wallPattern: { enabled: true, pattern: 'honeycomb' },
      walls: allSidesOff,
    });
    // walls.enabled but every side still disabled — no bonus.
    expect(computeGenerationTimeoutMs(base)).toBe(BASE_TIMEOUT_MS + HEX_PATTERN_BONUS_MS);

    const withSide = params({
      ...base,
      walls: {
        ...allSidesOff,
        front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
      },
    });
    expect(computeGenerationTimeoutMs(withSide)).toBe(
      BASE_TIMEOUT_MS + HEX_PATTERN_BONUS_MS + HEX_PLUS_CUTOUT_BONUS_MS
    );
  });

  it('does not grant the cutout bonus when the pattern is off', () => {
    const t = computeGenerationTimeoutMs(
      params({
        height: 3,
        walls: {
          ...DEFAULT_BIN_PARAMS.walls,
          enabled: true,
          front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
        },
      })
    );
    expect(t).toBe(BASE_TIMEOUT_MS);
  });

  it('adds one height bucket per 2 units above the floor', () => {
    expect(computeGenerationTimeoutMs(params({ height: 4 }))).toBe(BASE_TIMEOUT_MS);
    expect(computeGenerationTimeoutMs(params({ height: 6 }))).toBe(
      BASE_TIMEOUT_MS + HEIGHT_BONUS_MS
    );
    expect(computeGenerationTimeoutMs(params({ height: 8 }))).toBe(
      BASE_TIMEOUT_MS + 2 * HEIGHT_BONUS_MS
    );
  });

  it('grants a footprint bonus to large hex bins, scaled per grid cell above the floor', () => {
    // 8×8 = 64 cells; 64 - 16 floor = 48 chargeable cells.
    const t = computeGenerationTimeoutMs(
      params({ width: 8, depth: 8, height: 3, wallPattern: HEX_ON })
    );
    expect(t).toBe(BASE_TIMEOUT_MS + HEX_PATTERN_BONUS_MS + 48 * HEX_FOOTPRINT_BONUS_MS_PER_CELL);
  });

  it('rounds fractional footprint dimensions up when costing cells', () => {
    const frac = computeGenerationTimeoutMs(
      params({ width: 7.5, depth: 8, height: 3, wallPattern: HEX_ON })
    );
    const rounded = computeGenerationTimeoutMs(
      params({ width: 8, depth: 8, height: 3, wallPattern: HEX_ON })
    );
    expect(frac).toBe(rounded);
  });

  it('does not grant a footprint bonus below the cell floor', () => {
    // 4×4 = 16 cells = exactly the floor → no footprint bonus.
    const t = computeGenerationTimeoutMs(
      params({ width: 4, depth: 4, height: 3, wallPattern: HEX_ON })
    );
    expect(t).toBe(BASE_TIMEOUT_MS + HEX_PATTERN_BONUS_MS);
    expect(HEX_FOOTPRINT_BONUS_FLOOR_CELLS).toBe(16);
  });

  it('does not grant a footprint bonus when the hex pattern is off', () => {
    // A large plain bin tessellates fast — footprint cost is hex-driven.
    const t = computeGenerationTimeoutMs(params({ width: 12, depth: 12, height: 3 }));
    expect(t).toBe(BASE_TIMEOUT_MS);
  });

  it('adds the kumiko bonus plus a perimeter term for wrapped-lattice patterns', () => {
    const t = computeGenerationTimeoutMs(
      params({ width: 1, depth: 1, height: 3, wallPattern: KUMIKO_ON })
    );
    expect(t).toBe(
      BASE_TIMEOUT_MS +
        HEX_PATTERN_BONUS_MS +
        KUMIKO_PATTERN_BONUS_MS +
        2 * KUMIKO_PERIMETER_BONUS_MS_PER_CELL
    );
  });

  it('scales the kumiko perimeter term with width + depth, rounding up', () => {
    const small = computeGenerationTimeoutMs(
      params({ width: 1, depth: 1, height: 3, wallPattern: KUMIKO_ON })
    );
    const wider = computeGenerationTimeoutMs(
      params({ width: 2.5, depth: 1, height: 3, wallPattern: KUMIKO_ON })
    );
    expect(wider - small).toBe(2 * KUMIKO_PERIMETER_BONUS_MS_PER_CELL);
  });

  it('doubles the kumiko pattern bonus for filled patterns', () => {
    const filled = computeGenerationTimeoutMs(
      params({
        width: 1,
        depth: 1,
        height: 3,
        wallPattern: { enabled: true, pattern: 'asanoha' },
      })
    );
    const bare = computeGenerationTimeoutMs(
      params({ width: 1, depth: 1, height: 3, wallPattern: KUMIKO_ON })
    );
    expect(filled - bare).toBe(KUMIKO_PATTERN_BONUS_MS);
  });

  it('does not grant kumiko bonuses to stamp patterns', () => {
    const hex = computeGenerationTimeoutMs(
      params({ width: 1, depth: 1, height: 3, wallPattern: HEX_ON })
    );
    expect(hex).toBe(BASE_TIMEOUT_MS + HEX_PATTERN_BONUS_MS);
  });

  it('caps at the maximum timeout', () => {
    const t = computeGenerationTimeoutMs(
      params({
        height: 20,
        wallPattern: { enabled: true, pattern: 'honeycomb' },
        walls: {
          ...DEFAULT_BIN_PARAMS.walls,
          enabled: true,
          front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
        },
      })
    );
    expect(t).toBe(MAX_TIMEOUT_MS);
  });

  it('caps a large-footprint hex bin at the maximum timeout', () => {
    // 20×20×20 hex: raw budget (base + hex + 384-cell footprint + 8 height
    // buckets ≈ 261s) exceeds the 180s ceiling, so it clamps to MAX.
    const t = computeGenerationTimeoutMs(
      params({ width: 20, depth: 20, height: 20, wallPattern: HEX_ON })
    );
    expect(t).toBe(MAX_TIMEOUT_MS);
  });

  it('clamps non-finite or invalid dimensions into the supported range', () => {
    // Mid-edit UI state can transiently present NaN/negative dims. setTimeout(NaN)
    // coerces to 0ms and would cancel generation immediately, so the budget must
    // stay finite and ≥ BASE regardless of input.
    const cases = [
      params({ width: Number.NaN, depth: 8, height: 6, wallPattern: HEX_ON }),
      params({ width: 8, depth: Number.POSITIVE_INFINITY, height: 6, wallPattern: HEX_ON }),
      params({ width: -4, depth: 8, height: 6, wallPattern: HEX_ON }),
      params({ width: 8, depth: 8, height: Number.NaN, wallPattern: HEX_ON }),
    ];
    for (const p of cases) {
      const t = computeGenerationTimeoutMs(p);
      expect(Number.isFinite(t)).toBe(true);
      expect(t).toBeGreaterThanOrEqual(BASE_TIMEOUT_MS);
      expect(t).toBeLessThanOrEqual(MAX_TIMEOUT_MS);
    }
  });

  it('grants a per-segment bonus when the pattern is carried through dividers', () => {
    const compartments = { cols: 2, rows: 2, cells: [0, 1, 2, 3], thickness: 1.2 };
    const off = computeGenerationTimeoutMs(
      params({ wallPattern: { ...HEX_ON, dividers: false }, compartments })
    );
    const on = computeGenerationTimeoutMs(
      params({ wallPattern: { ...HEX_ON, dividers: true }, compartments })
    );
    // A 2x2 grid has 4 differing cell boundaries.
    expect(on - off).toBe(4 * DIVIDER_PATTERN_MS_PER_SEGMENT);
  });

  it('charges kumiko divider panels at the kumiko rate, stamp panels at the stamp rate', () => {
    const compartments = { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2 };
    const delta = (pattern: typeof HEX_ON | typeof KUMIKO_ON): number =>
      computeGenerationTimeoutMs(
        params({ wallPattern: { ...pattern, dividers: true }, compartments })
      ) -
      computeGenerationTimeoutMs(
        params({ wallPattern: { ...pattern, dividers: false }, compartments })
      );

    // One divider segment, so each delta is exactly one segment's charge —
    // which pins that the isKumikoPattern branch picks the right constant.
    expect(delta(HEX_ON)).toBe(DIVIDER_PATTERN_MS_PER_SEGMENT);
    expect(delta(KUMIKO_ON)).toBe(KUMIKO_DIVIDER_MS_PER_SEGMENT);
  });

  it('grants no divider bonus for configs the worker never patterns', () => {
    const compartments = { cols: 2, rows: 2, cells: [0, 1, 2, 3], thickness: 1.2 };
    const baseline = computeGenerationTimeoutMs(
      params({ wallPattern: { ...HEX_ON, dividers: false }, compartments })
    );
    const inapplicable: Array<Partial<BinParams>> = [
      { base: { ...DEFAULT_BIN_PARAMS.base, solid: true }, compartments },
      { compartments: { ...compartments, thickness: 0 } },
      { style: 'solid', compartments },
    ];
    for (const overrides of inapplicable) {
      expect(
        computeGenerationTimeoutMs(
          params({ wallPattern: { ...HEX_ON, dividers: true }, ...overrides })
        )
      ).toBe(baseline);
    }
  });

  it('charges a slotted bin for its removable piece panels', () => {
    const slotted: Partial<BinParams> = {
      style: 'slotted',
      slotConfig: {
        ...DEFAULT_BIN_PARAMS.slotConfig,
        x: { enabled: true, pitch: 20 },
        y: { enabled: false, pitch: 20 },
      },
    };
    const on = computeGenerationTimeoutMs(
      params({ wallPattern: { ...HEX_ON, dividers: true }, ...slotted })
    );
    const off = computeGenerationTimeoutMs(
      params({ wallPattern: { ...HEX_ON, dividers: false }, ...slotted })
    );
    expect(on).toBeGreaterThan(off);
  });

  it('charges a custom divider grid for each of its pieces', () => {
    const timeout = (customGrid: { cols: number; rows: number; cells: number[] }): number =>
      computeGenerationTimeoutMs(
        params({
          wallPattern: { ...HEX_ON, dividers: true },
          style: 'slotted',
          slotConfig: {
            ...DEFAULT_BIN_PARAMS.slotConfig,
            x: { enabled: false, pitch: 20 },
            y: { enabled: false, pitch: 20 },
            layout: 'custom',
            customGrid,
          },
        })
      );
    const none = timeout({ cols: 2, rows: 1, cells: [0, 0] });
    const one = timeout({ cols: 2, rows: 1, cells: [0, 1] });
    const three = timeout({ cols: 4, rows: 1, cells: [0, 1, 2, 3] });
    expect(one).toBeGreaterThan(none);
    expect(three).toBeGreaterThan(one);
  });

  it('grants a flat plus per-cell bonus for the floor pattern', () => {
    const off = computeGenerationTimeoutMs(params({ width: 2, depth: 3, height: 3 }));
    const on = computeGenerationTimeoutMs(
      params({
        width: 2,
        depth: 3,
        height: 3,
        floorPattern: { enabled: true, pattern: 'round', scale: 0.5 },
      })
    );
    expect(on - off).toBe(FLOOR_PATTERN_BONUS_MS + 6 * FLOOR_PATTERN_MS_PER_CELL);
  });

  it('grants a bonus for each cell of a floor texture, where the bin can carry one', () => {
    const floorTexture = { pattern: 'diamond' } as const;
    const size = { width: 2, depth: 3, height: 3 };
    const off = computeGenerationTimeoutMs(params(size));
    expect(computeGenerationTimeoutMs(params({ ...size, floorTexture })) - off).toBe(
      6 * FLOOR_TEXTURE_MS_PER_CELL
    );
    const solid = { ...size, base: { ...DEFAULT_BIN_PARAMS.base, solid: true } };
    expect(computeGenerationTimeoutMs(params({ ...solid, floorTexture }))).toBe(
      computeGenerationTimeoutMs(params(solid))
    );
  });

  it('grants the same bonus for a lid, where its plate can carry the texture', () => {
    const size = { width: 2, depth: 3, height: 3 };
    const lid = (topThicknessMm: number, texture?: { readonly pattern: 'ribs' }) =>
      computeGenerationTimeoutMs(
        params({
          ...size,
          lid: {
            ...DEFAULT_BIN_PARAMS.lid,
            enabled: true,
            stackableTop: false,
            topThicknessMm,
            texture,
          },
        })
      );
    expect(lid(2, { pattern: 'ribs' }) - lid(2)).toBe(6 * FLOOR_TEXTURE_MS_PER_CELL);
    expect(lid(0.8, { pattern: 'ribs' })).toBe(lid(0.8));
  });

  it('grants a bonus for the size of the walls that a texture covers', () => {
    const wallTexture = { pattern: 'diamond' } as const;
    const size = { width: 2, depth: 3, height: 3, wallThickness: 2 };
    const off = computeGenerationTimeoutMs(params(size));
    expect(computeGenerationTimeoutMs(params({ ...size, wallTexture })) - off).toBe(
      15 * WALL_TEXTURE_MS_PER_UNIT
    );
    const thin = { ...size, wallThickness: 0.8 };
    expect(computeGenerationTimeoutMs(params({ ...thin, wallTexture }))).toBe(
      computeGenerationTimeoutMs(params(thin))
    );
  });

  it('grants a flat plus per-compartment bonus for a tapered multi-compartment bin', () => {
    const compartments = {
      ...DEFAULT_BIN_PARAMS.compartments,
      cols: 2,
      rows: 2,
      cells: [0, 1, 2, 3],
    };
    const taper = {
      enabled: true,
      profile: 'chamfer' as const,
      bandHeight: 8,
      left: 5,
      right: 5,
      front: 5,
      back: 5,
    };
    const off = computeGenerationTimeoutMs(params({ compartments }));
    const on = computeGenerationTimeoutMs(
      params({
        compartments,
        overhang: { left: 5, right: 5, front: 5, back: 5, taper },
      })
    );
    expect(on - off).toBe(TAPER_MULTI_COMPARTMENT_BONUS_MS + 4 * TAPER_MS_PER_COMPARTMENT);
  });

  it('grants the taper bonus to a legacy config with `enabled` absent but sides set', () => {
    const compartments = {
      ...DEFAULT_BIN_PARAMS.compartments,
      cols: 2,
      rows: 1,
      cells: [0, 1],
    };
    const off = computeGenerationTimeoutMs(params({ compartments }));
    const on = computeGenerationTimeoutMs(
      params({
        compartments,
        overhang: {
          left: 5,
          right: 5,
          front: 5,
          back: 5,
          // No `enabled` — resolveTaper treats a non-zero side as active.
          taper: { profile: 'chamfer', bandHeight: 8, left: 5, right: 5, front: 5, back: 5 },
        },
      })
    );
    expect(on - off).toBe(TAPER_MULTI_COMPARTMENT_BONUS_MS + 2 * TAPER_MS_PER_COMPARTMENT);
  });

  it('grants no taper bonus to a polygon-mask bin, which drops the overhang', () => {
    const compartments = {
      ...DEFAULT_BIN_PARAMS.compartments,
      cols: 2,
      rows: 1,
      cells: [0, 1],
    };
    const taper = {
      enabled: true,
      profile: 'chamfer' as const,
      bandHeight: 8,
      left: 5,
      right: 5,
      front: 5,
      back: 5,
    };
    const overhang = { left: 5, right: 5, front: 5, back: 5, taper };
    const cellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0] as (0 | 1)[],
    };
    const off = computeGenerationTimeoutMs(params({ compartments, cellMask }));
    const on = computeGenerationTimeoutMs(params({ compartments, cellMask, overhang }));
    expect(on).toBe(off);
  });

  it('grants no taper bonus to a single-cavity bin, which builds only one loft', () => {
    const taper = {
      enabled: true,
      profile: 'chamfer' as const,
      bandHeight: 8,
      left: 5,
      right: 5,
      front: 5,
      back: 5,
    };
    const off = computeGenerationTimeoutMs(params({}));
    const on = computeGenerationTimeoutMs(
      params({ overhang: { left: 5, right: 5, front: 5, back: 5, taper } })
    );
    expect(on).toBe(off);
  });

  it('grants no floor-pattern bonus for bases the worker never patterns', () => {
    const baseline = computeGenerationTimeoutMs(params({ height: 3 }));
    const floorPattern = { enabled: true, pattern: 'round', scale: 0.5 } as const;
    const inapplicable: Array<Partial<BinParams>> = [
      { base: { ...DEFAULT_BIN_PARAMS.base, solid: true } },
      { base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true } },
      { style: 'solid' },
    ];
    for (const overrides of inapplicable) {
      expect(computeGenerationTimeoutMs(params({ height: 3, floorPattern, ...overrides }))).toBe(
        baseline
      );
    }
  });

  describe('finger scoops', () => {
    const grid = (cols: number, rows: number, cells?: number[]): BinParams['compartments'] => ({
      ...DEFAULT_BIN_PARAMS.compartments,
      cols,
      rows,
      cells: cells ?? Array.from({ length: cols * rows }, (_, i) => i),
    });
    const scoop = { ...DEFAULT_BIN_PARAMS.scoop, enabled: true };
    const lipless = { ...DEFAULT_BIN_PARAMS.base, stackingLip: false };

    it('gives a dense scoop grid a ramp of time per compartment', () => {
      const shape = { width: 3, depth: 3, height: 3, base: lipless, compartments: grid(7, 4) };
      const off = computeGenerationTimeoutMs(params(shape));
      const on = computeGenerationTimeoutMs(params({ ...shape, scoop }));
      expect(on - off).toBe(28 * SCOOP_MS_PER_RAMP);
    });

    it('counts a merged compartment once and every scoop side', () => {
      const compartments = grid(2, 2, [0, 0, 1, 2]);
      const off = computeGenerationTimeoutMs(params({ compartments }));
      const twoSides = computeGenerationTimeoutMs(
        params({ compartments, scoop: { ...scoop, sides: ['front', 'back'] } })
      );
      expect(twoSides - off).toBe(3 * 2 * SCOOP_MS_PER_RAMP);
    });

    it('grants nothing where the worker builds no ramps', () => {
      const compartments = grid(3, 3);
      const baseline = computeGenerationTimeoutMs(params({ compartments }));
      const cellMask = {
        cols: 3,
        rows: 3,
        cells: [1, 1, 1, 1, 1, 1, 1, 1, 0] as (0 | 1)[],
      };
      const nesting = {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'lid',
        trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true },
      } as const;
      const liteFloor = { ...DEFAULT_BIN_PARAMS.base, lightweight: true };
      for (const overrides of [
        { style: 'slotted' },
        { style: 'solid' },
        { cellMask },
        { base: nesting },
        { base: liteFloor },
      ] as const) {
        expect(computeGenerationTimeoutMs(params({ compartments, scoop, ...overrides }))).toBe(
          computeGenerationTimeoutMs(params({ compartments, ...overrides }))
        );
      }
      expect(
        computeGenerationTimeoutMs(params({ compartments, scoop: { ...scoop, enabled: false } }))
      ).toBe(baseline);
    });
  });

  describe('mesh imprints', () => {
    const asset = (triangleCount: number) => ({
      name: 'tool',
      data: 'AAAA',
      triangleCount,
      sizeMm: { x: 10, y: 10, z: 5 },
      outlines: [],
    });
    const imprint = (id: string, meshId: string, hidden = false): Cutout => ({
      id,
      shape: 'mesh',
      meshId,
      x: 0,
      y: 0,
      width: 10,
      depth: 10,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
      hidden,
    });

    it('grants per distinct imprinted mesh, scaled by its triangles', () => {
      const baseline = computeGenerationTimeoutMs(params());
      const meshAssets = { a: asset(10_000), b: asset(2_000) };
      const cutouts = [imprint('c1', 'a'), imprint('c2', 'a'), imprint('c3', 'b')];
      expect(computeGenerationTimeoutMs(params({ meshAssets, cutouts }))).toBe(
        baseline + 2 * MESH_IMPRINT_MS_PER_ASSET + 12_000 * MESH_IMPRINT_MS_PER_TRIANGLE
      );
    });

    it('grants nothing for a hidden imprint or one whose mesh is missing', () => {
      const baseline = computeGenerationTimeoutMs(params());
      const meshAssets = { a: asset(10_000) };
      const cutouts = [imprint('c1', 'a', true), imprint('c2', 'gone')];
      expect(computeGenerationTimeoutMs(params({ meshAssets, cutouts }))).toBe(baseline);
    });
  });

  it('grants no divider bonus without dividers to pattern', () => {
    const withOption = computeGenerationTimeoutMs(
      params({ wallPattern: { ...HEX_ON, dividers: true } })
    );
    const without = computeGenerationTimeoutMs(
      params({ wallPattern: { ...HEX_ON, dividers: false } })
    );
    expect(withOption).toBe(without);
  });
});

describe('computeBaseplateTimeoutMs', () => {
  it('returns the base timeout for a plain baseplate with no features', () => {
    expect(computeBaseplateTimeoutMs(bpParams())).toBe(BASE_TIMEOUT_MS);
  });

  it('scales with cell count when magnet holes are enabled', () => {
    // 3×3 = 9 cells × 200ms = 1800ms bonus, well under the cap.
    expect(computeBaseplateTimeoutMs(bpParams({ width: 3, depth: 3, magnetHoles: true }))).toBe(
      BASE_TIMEOUT_MS + 9 * BASEPLATE_MAGNET_MS_PER_CELL
    );
  });

  it('rounds fractional grid dimensions up when costing magnet cells', () => {
    // 2.5 × 3 rounds to 3 × 3 for cell cost — a fractional cell still costs a
    // full cell's worth of boolean work.
    const fractional = computeBaseplateTimeoutMs(
      bpParams({ width: 2.5, depth: 3, magnetHoles: true })
    );
    const rounded = computeBaseplateTimeoutMs(bpParams({ width: 3, depth: 3, magnetHoles: true }));
    expect(fractional).toBe(rounded);
  });

  it('caps the magnet bonus before the grid grows unbounded', () => {
    // 30×30 = 900 cells would be 180s of bonus without the cap; must clamp.
    const t = computeBaseplateTimeoutMs(bpParams({ width: 30, depth: 30, magnetHoles: true }));
    expect(t).toBe(BASE_TIMEOUT_MS + BASEPLATE_MAGNET_BONUS_CAP_MS);
  });

  it('stacks connector and lightweight bonuses on top of magnets', () => {
    const t = computeBaseplateTimeoutMs(
      bpParams({
        width: 5,
        depth: 5,
        magnetHoles: true,
        connectorNubs: true,
        lightweight: true,
      })
    );
    expect(t).toBe(
      BASE_TIMEOUT_MS +
        25 * BASEPLATE_MAGNET_MS_PER_CELL +
        BASEPLATE_CONNECTOR_BONUS_MS +
        BASEPLATE_LIGHTWEIGHT_BONUS_MS
    );
  });

  it('sums all bonuses (magnet-capped) when every feature is enabled on a large grid', () => {
    const t = computeBaseplateTimeoutMs(
      bpParams({
        width: 100,
        depth: 100,
        magnetHoles: true,
        connectorNubs: true,
        lightweight: true,
      })
    );
    expect(t).toBe(
      BASE_TIMEOUT_MS +
        BASEPLATE_MAGNET_BONUS_CAP_MS +
        BASEPLATE_CONNECTOR_BONUS_MS +
        BASEPLATE_LIGHTWEIGHT_BONUS_MS
    );
  });

  it('never exceeds BASEPLATE_MAX_TIMEOUT_MS regardless of input', () => {
    // Defensive ceiling — current bonuses sum below it, but future additions
    // could push past without the clamp.
    const t = computeBaseplateTimeoutMs(
      bpParams({
        width: 1000,
        depth: 1000,
        magnetHoles: true,
        connectorNubs: true,
        lightweight: true,
      })
    );
    expect(t).toBeLessThanOrEqual(BASEPLATE_MAX_TIMEOUT_MS);
  });

  it('clamps non-finite and invalid dimensions into the supported timeout range', () => {
    const cases = [
      bpParams({ width: Number.NaN, depth: 3, magnetHoles: true }),
      bpParams({ width: 3, depth: Number.NaN, magnetHoles: true }),
      bpParams({ width: -1, depth: 3, magnetHoles: true }),
      bpParams({ width: 3, depth: -1, magnetHoles: true }),
      bpParams({ width: Number.POSITIVE_INFINITY, depth: 3, magnetHoles: true }),
      bpParams({ width: 3, depth: Number.POSITIVE_INFINITY, magnetHoles: true }),
    ];

    for (const baseplateParams of cases) {
      const timeout = computeBaseplateTimeoutMs(baseplateParams);
      expect(Number.isFinite(timeout)).toBe(true);
      expect(timeout).toBeGreaterThanOrEqual(BASE_TIMEOUT_MS);
      expect(timeout).toBeLessThanOrEqual(BASEPLATE_MAX_TIMEOUT_MS);
    }
  });

  it('treats omitted lightweight field as enabled (matches generator default)', () => {
    // `baseplateGenerator.ts` runs the lightweight floor-cut whenever
    // `lightweight !== false`, so omitting the field triggers the work and
    // must also grant the bonus — otherwise the budget undercounts.
    const { lightweight: _omit, ...rest } = bpParams();
    void _omit;
    expect(computeBaseplateTimeoutMs(rest)).toBe(BASE_TIMEOUT_MS + BASEPLATE_LIGHTWEIGHT_BONUS_MS);
  });

  it('shares the 3-minute hard ceiling with bins', () => {
    // Honeycomb bins are now the heaviest pipeline, so baseplates no longer get a
    // higher ceiling than bins — both clamp at the agreed 3-minute cap.
    expect(BASEPLATE_MAX_TIMEOUT_MS).toBe(MAX_TIMEOUT_MS);
  });
});

describe('export budget tuning', () => {
  it('models the slowest user hardware with a 6× multiplier', () => {
    // Tuned up from 4× after users still hit ExportTimeoutError on heavy designs:
    // old phones / throttled mobile browsers run ~5–6× the reference machine.
    expect(EXPORT_TIMEOUT_MULTIPLIER).toBe(6);
  });

  it('caps exports at 20 minutes', () => {
    // High enough that the heaviest honeycomb pipeline receives the full 6×
    // budget; still bounds a genuinely-wedged WASM heap.
    expect(EXPORT_MAX_TIMEOUT_MS).toBe(20 * 60_000);
  });
});

describe('computeExportTimeoutMs', () => {
  it('scales a trivial bin by the export multiplier', () => {
    // raw = BASE (30s); export = BASE × multiplier. Exports run on the user's
    // possibly-slow hardware and are user-committed + cancellable, so they get a
    // far more generous budget than the live preview.
    expect(computeExportTimeoutMs(params({ height: 3 }))).toBe(
      BASE_TIMEOUT_MS * EXPORT_TIMEOUT_MULTIPLIER
    );
  });

  it('preserves the complexity ordering — a hex bin still gets more than a plain one', () => {
    const plain = computeExportTimeoutMs(params({ height: 3 }));
    const hex = computeExportTimeoutMs(params({ height: 3, wallPattern: HEX_ON }));
    expect(hex).toBeGreaterThan(plain);
    // Specifically: (BASE + hex bonus) × multiplier.
    expect(hex).toBe((BASE_TIMEOUT_MS + HEX_PATTERN_BONUS_MS) * EXPORT_TIMEOUT_MULTIPLIER);
  });

  it('grows with the square of the points on a floor or a lid', () => {
    const lid = {
      ...DEFAULT_BIN_PARAMS.lid,
      enabled: true,
      stackableTop: false,
      topThicknessMm: 2,
    };
    const extra = (width: number, over: Partial<BinParams>, smooth: Partial<BinParams> = {}) => {
      const size = { width, depth: 4, height: 3 };
      const bonus = 4 * width * FLOOR_TEXTURE_MS_PER_CELL * EXPORT_TIMEOUT_MULTIPLIER;
      return (
        computeExportTimeoutMs(params({ ...size, ...over })) -
        computeExportTimeoutMs(params({ ...size, ...smooth })) -
        bonus
      );
    };
    const floor = { floorTexture: { pattern: 'diamond' } } as const;
    expect(extra(4, floor)).toBeGreaterThan(60_000);
    expect(extra(4, floor) / extra(2, floor)).toBeCloseTo(4);
    const top = { lid: { ...lid, texture: { pattern: 'diamond' } } } as const;
    expect(extra(4, top, { lid })).toBeCloseTo(extra(4, floor));
    expect(extra(4, { floorTexture: { pattern: 'ribs' } })).toBe(0);
  });

  it('runs well past the preview ceiling for heavy bins', () => {
    // A bin that clamps to the 3-minute preview cap should get a much larger
    // export budget — the whole point of the change.
    const t = computeExportTimeoutMs(
      params({ width: 20, depth: 20, height: 20, wallPattern: HEX_ON })
    );
    expect(t).toBeGreaterThan(MAX_TIMEOUT_MS);
  });

  it('caps at the export ceiling', () => {
    // 20×20×20 hex raw ≈ 261s; ×6 ≈ 1566s, above the 1200s export ceiling → clamp.
    const t = computeExportTimeoutMs(
      params({ width: 20, depth: 20, height: 20, wallPattern: HEX_ON })
    );
    expect(t).toBe(EXPORT_MAX_TIMEOUT_MS);
  });

  it('clamps non-finite or invalid dimensions into the supported range', () => {
    const cases = [
      params({ width: Number.NaN, depth: 8, height: 6, wallPattern: HEX_ON }),
      params({ width: 8, depth: Number.POSITIVE_INFINITY, height: 6, wallPattern: HEX_ON }),
      params({ width: -4, depth: 8, height: 6, wallPattern: HEX_ON }),
      params({ width: 8, depth: 8, height: Number.NaN, wallPattern: HEX_ON }),
    ];
    for (const p of cases) {
      const t = computeExportTimeoutMs(p);
      expect(Number.isFinite(t)).toBe(true);
      expect(t).toBeGreaterThanOrEqual(BASE_TIMEOUT_MS);
      expect(t).toBeLessThanOrEqual(EXPORT_MAX_TIMEOUT_MS);
    }
  });
});

describe('computeSplitExportTimeoutMs', () => {
  it('adds a per-piece, per-cell cut cost on top of the whole-bin export budget', () => {
    const p = params({ width: 13, depth: 11, height: 3 });
    expect(computeSplitExportTimeoutMs(p, 6)).toBe(
      (BASE_TIMEOUT_MS + 6 * 13 * 11 * SPLIT_PIECE_MS_PER_CELL) * EXPORT_TIMEOUT_MULTIPLIER
    );
  });

  it('matches the whole-bin export budget when no pieces are cut', () => {
    const p = params({ width: 13, depth: 11, height: 3 });
    expect(computeSplitExportTimeoutMs(p, 0)).toBe(computeExportTimeoutMs(p));
  });

  it('charges a pool worker only for its share of the pieces', () => {
    const p = params({ width: 13, depth: 11, height: 3 });
    expect(computeSplitExportTimeoutMs(p, 2)).toBeLessThan(computeSplitExportTimeoutMs(p, 6));
  });

  it('caps at the export ceiling', () => {
    const p = params({ width: 20, depth: 20, height: 20, wallPattern: HEX_ON });
    expect(computeSplitExportTimeoutMs(p, 16)).toBe(EXPORT_MAX_TIMEOUT_MS);
  });

  it('treats a non-finite piece count or dimension as no cut work', () => {
    const p = params({ width: Number.NaN, depth: 11, height: 3 });
    expect(computeSplitExportTimeoutMs(p, Number.NaN)).toBe(computeExportTimeoutMs(p));
    expect(computeSplitExportTimeoutMs(p, 6)).toBe(computeExportTimeoutMs(p));
  });
});

describe('computeBaseplateExportTimeoutMs', () => {
  it('scales a plain baseplate by the export multiplier', () => {
    expect(computeBaseplateExportTimeoutMs(bpParams())).toBe(
      BASE_TIMEOUT_MS * EXPORT_TIMEOUT_MULTIPLIER
    );
  });

  it('scales the magnet bonus alongside the base', () => {
    // (BASE + 9-cell magnet bonus) × multiplier.
    const t = computeBaseplateExportTimeoutMs(bpParams({ width: 3, depth: 3, magnetHoles: true }));
    expect(t).toBe(
      (BASE_TIMEOUT_MS + 9 * BASEPLATE_MAGNET_MS_PER_CELL) * EXPORT_TIMEOUT_MULTIPLIER
    );
  });

  it('never exceeds the export ceiling regardless of input', () => {
    const t = computeBaseplateExportTimeoutMs(
      bpParams({
        width: 1000,
        depth: 1000,
        magnetHoles: true,
        connectorNubs: true,
        lightweight: true,
      })
    );
    expect(t).toBeLessThanOrEqual(EXPORT_MAX_TIMEOUT_MS);
  });

  it('clamps non-finite and invalid dimensions into the supported range', () => {
    const cases = [
      bpParams({ width: Number.NaN, depth: 3, magnetHoles: true }),
      bpParams({ width: 3, depth: Number.POSITIVE_INFINITY, magnetHoles: true }),
      bpParams({ width: -1, depth: 3, magnetHoles: true }),
    ];
    for (const p of cases) {
      const t = computeBaseplateExportTimeoutMs(p);
      expect(Number.isFinite(t)).toBe(true);
      expect(t).toBeGreaterThanOrEqual(BASE_TIMEOUT_MS);
      expect(t).toBeLessThanOrEqual(EXPORT_MAX_TIMEOUT_MS);
    }
  });
});
