// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS, DISABLED_WALL_CUTOUT } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { InteriorTaper } from './interiorTaper';
import { builtTaperInsetAt } from '@/shared/utils/overhang';
import type { Shape3D } from 'brepjs';
import { loadTestFonts } from '@/test/loadTestFonts';
import { loadFont } from 'brepjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isErr } from '@/core/result';
import { initTestKernel } from '@/test/initTestKernel';
import { makeInsert } from './__kernel-tests__/scenarioTypes';

type BuildCompartmentWallsFn = (
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number
) => Shape3D | null;
type BuildInsertCutsFn = (
  params: BinParams,
  innerW: number,
  innerD: number,
  taper: InteriorTaper | undefined
) => Shape3D | null;
type BuildCutoutCutsFn = (
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number
) => { cutTools: Shape3D[]; fuseTools: Shape3D[] };
type BuildLabelTabsFn = (
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  wallThickness: number
) => Shape3D | null;
type BuildScoopRampsFn = (
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  wallThickness: number,
  floorZ: number
) => Shape3D | null;
type BuildWallCutoutCutsFn = (
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  collarHeight: number,
  hasLip: boolean,
  dividerTopZ: number
) => Shape3D | null;

let buildCompartmentWalls: BuildCompartmentWallsFn;
let buildInsertCuts: BuildInsertCutsFn;
let buildCutoutCuts: BuildCutoutCutsFn;
let buildLabelTabs: BuildLabelTabsFn;
let buildScoopRamps: BuildScoopRampsFn;
let buildWallCutoutCuts: BuildWallCutoutCutsFn;

let meshShape: (shape: unknown) => { vertices: ArrayLike<number>; triangles: ArrayLike<number> };
let shapeBounds: (shape: unknown) => {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  zMin: number;
  zMax: number;
};
let shapeVolume: (shape: unknown) => number;

beforeAll(async () => {
  const { mesh: meshFn, getBounds, measureVolume, unwrap } = await import('brepjs');
  await initTestKernel();
  await loadTestFonts();

  // `loadTestFonts` above covers the faces a default design reaches; this
  // keeps the file's own explicit load for the regular cut it asserts against.
  const buffer = readFileSync(
    resolve(__dirname, '../../../../shared/fonts/assets/AtkinsonHyperlegible-Regular.ttf')
  );
  const fontResult = await loadFont(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
    'atkinson'
  );
  if (isErr(fontResult)) throw new Error(`Font load failed: ${fontResult.error.message}`);

  const mod = await import('./featureBuilder');
  buildCompartmentWalls = mod.buildCompartmentWalls;
  buildInsertCuts = mod.buildInsertCuts;
  buildCutoutCuts = mod.buildCutoutCuts;
  buildLabelTabs = mod.buildLabelTabs;
  buildScoopRamps = mod.buildScoopRamps;
  buildWallCutoutCuts = mod.buildWallCutoutCuts;

  meshShape = (shape) => meshFn(shape as never, { tolerance: 1, angularTolerance: 30 });
  shapeBounds = (shape) => getBounds(shape as never);
  shapeVolume = (shape) => unwrap(measureVolume(shape as never));
}, 30000);

describe('buildCompartmentWalls', () => {
  it('returns null for single compartment', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      compartments: { cols: 1, rows: 1, cells: [0], thickness: 0.8 },
    };
    const result = buildCompartmentWalls(params, 80, 80, 16);
    expect(result).toBeNull();
  });

  it('builds walls for 2x2 compartments', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      compartments: { cols: 2, rows: 2, cells: [0, 1, 2, 3], thickness: 0.8 },
    };
    const result = buildCompartmentWalls(params, 80, 80, 16);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('returns null when all cells are merged', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      compartments: { cols: 2, rows: 2, cells: [0, 0, 0, 0], thickness: 0.8 },
    };
    const result = buildCompartmentWalls(params, 80, 80, 16);
    expect(result).toBeNull();
  });

  it('builds partial walls for merged compartments', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      compartments: { cols: 3, rows: 2, cells: [0, 0, 1, 2, 3, 4], thickness: 0.8 },
    };
    const result = buildCompartmentWalls(params, 80, 80, 16);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('builds walls when a divider has a tilt override (1×2)', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      compartments: {
        cols: 1,
        rows: 2,
        cells: [0, 1],
        thickness: 1.2,
        dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 10, offsetEnd: -10 }],
      },
    };
    const result = buildCompartmentWalls(params, 80, 80, 16);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('tilted divider produces a different mesh than the equivalent straight one', () => {
    const base: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      compartments: { cols: 1, rows: 2, cells: [0, 1], thickness: 1.2 },
    };
    const tilted: BinParams = {
      ...base,
      compartments: {
        ...base.compartments,
        dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 12, offsetEnd: -12 }],
      },
    };
    const straight = buildCompartmentWalls(base, 80, 80, 16);
    const skew = buildCompartmentWalls(tilted, 80, 80, 16);
    expect(straight).not.toBeNull();
    expect(skew).not.toBeNull();
    // Tilted divider has different vertex topology than the axis-aligned
    // box — at minimum, vertex counts differ.
    const straightMesh = meshShape(straight);
    const skewMesh = meshShape(skew);
    expect(skewMesh.vertices.length).not.toBe(straightMesh.vertices.length);
  });

  it('does not crash on a tilted override that pushes the divider outside the bin interior', () => {
    // Defensive guard against malformed JSON or invariant breakage where
    // the override drives the whole prism past the clip box. Build must
    // omit the bad divider silently — never crash the worker.
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      compartments: {
        cols: 1,
        rows: 2,
        cells: [0, 1],
        thickness: 1.2,
        dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 200, offsetEnd: 200 }],
      },
    };
    expect(() => buildCompartmentWalls(params, 80, 80, 16)).not.toThrow();
  });

  it('applies overrides only to the matching pair when a boundary spans multiple pairs', () => {
    // 2×2 grid with no merging — the vertical boundary between col 0 and col
    // 1 runs through pair (0,1) at row 0 and pair (2,3) at row 1. Before
    // the pair-aware run split, the whole vertical run was one segment and
    // the (0,1) override would silently apply to the (2,3) half — meaning
    // an override on ONLY (0,1) would produce identical geometry to
    // overriding BOTH pairs (because the bottom half secretly got the
    // same tilt). With the fix, top-only-override and both-override
    // produce DIFFERENT meshes.
    //
    // This is the load-bearing assertion. The previous version of this
    // test only compared against baseline, which would still pass if the
    // bug persisted (the buggy code does change the mesh — it just
    // changes the wrong part).
    const baseCells = [0, 1, 2, 3];
    const make = (
      overrides: {
        compartmentA: number;
        compartmentB: number;
        offsetStart: number;
        offsetEnd: number;
      }[]
    ): BinParams => ({
      ...DEFAULT_BIN_PARAMS,
      compartments: {
        cols: 2,
        rows: 2,
        cells: baseCells,
        thickness: 1.2,
        dividerOverrides: overrides,
      },
    });

    const topOnly = buildCompartmentWalls(
      make([{ compartmentA: 0, compartmentB: 1, offsetStart: 10, offsetEnd: -10 }]),
      80,
      80,
      16
    );
    // Use a DIFFERENT tilt for (2,3) than for (0,1) so the two halves
    // can't fuse into one indistinguishable parallelogram. With matched
    // offsets, two adjacent identical parallelograms fuse into a single
    // larger parallelogram with the same vertex count as the buggy
    // single-run output — the test would pass trivially and not catch
    // the bug. With mismatched offsets, the bottom half has a distinct
    // angle and can't fuse cleanly.
    const bothPairs = buildCompartmentWalls(
      make([
        { compartmentA: 0, compartmentB: 1, offsetStart: 10, offsetEnd: -10 },
        { compartmentA: 2, compartmentB: 3, offsetStart: -8, offsetEnd: 8 },
      ]),
      80,
      80,
      16
    );
    expect(topOnly).not.toBeNull();
    expect(bothPairs).not.toBeNull();
    // Use raw vertex-position sum as the discriminator rather than vertex
    // count: OCCT's fuse may normalize coincident vertices, and two
    // parallelograms with the same vertex count can land at different
    // positions. The position sum catches positional differences even
    // when the count happens to match. (Not a true centroid — no
    // division by count — but the differential check works the same.)
    const sumPositions = (mesh: { vertices: ArrayLike<number> }): number => {
      let s = 0;
      for (let i = 0; i < mesh.vertices.length; i++) s += mesh.vertices[i];
      return s;
    };
    const topOnlySum = sumPositions(meshShape(topOnly));
    const bothSum = sumPositions(meshShape(bothPairs));
    // Pre-fix: these would be identical because the (0,1) override would
    // silently tilt both halves of the boundary and the (2,3) override
    // would be a no-op. Post-fix: they differ because only the (2,3)
    // half changes — proving the override is now scoped to its pair.
    expect(Math.abs(topOnlySum - bothSum)).toBeGreaterThan(0.01);
  });
});

describe('buildInsertCuts', () => {
  it('returns null for empty inserts', () => {
    const params: BinParams = { ...DEFAULT_BIN_PARAMS, inserts: [] };
    const result = buildInsertCuts(params, 80, 80, undefined);
    expect(result).toBeNull();
  });

  it('builds a circle insert cut', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      inserts: [
        makeInsert({
          shape: 'circle',
          width: 20,
          depth: 20,
          cutDepth: 5,
          x: 0,
          y: 0,
          cornerRadius: 0,
        }),
      ],
    };
    const result = buildInsertCuts(params, 80, 80, undefined);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('builds a rounded-rect insert cut', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      inserts: [
        makeInsert({
          shape: 'rounded-rect',
          width: 30,
          depth: 20,
          cutDepth: 5,
          x: 0,
          y: 0,
          cornerRadius: 3,
        }),
      ],
    };
    const result = buildInsertCuts(params, 80, 80, undefined);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });
});

describe('buildInsertCuts placement', () => {
  const pocket = (rotation: 0 | 90): { xMin: number; xMax: number; yMin: number; yMax: number } => {
    const insert = makeInsert({ shape: 'rectangle', x: 5, y: 7, width: 20, depth: 10, rotation });
    const result = buildInsertCuts({ ...DEFAULT_BIN_PARAMS, inserts: [insert] }, 80, 60, undefined);
    if (result === null) throw new Error('no insert cut');
    return shapeBounds(result);
  };

  it('places a pocket by its left and front edges in the interior', () => {
    const { xMin, xMax, yMin, yMax } = pocket(0);
    expect([xMin, xMax, yMin, yMax].map((v) => +v.toFixed(3))).toEqual([-35, -15, -23, -13]);
  });

  it('turns a pocket a quarter and keeps its left and front edges', () => {
    const { xMin, xMax, yMin, yMax } = pocket(90);
    expect([xMin, xMax, yMin, yMax].map((v) => +v.toFixed(3))).toEqual([-35, -25, -23, -3]);
  });

  const cut = (
    at: { x: number; y?: number; width?: number },
    over: Partial<BinParams>,
    taper?: InteriorTaper
  ): number => {
    const { x, y = 20, width = 10 } = at;
    const insert = makeInsert({ shape: 'rectangle', x, y, width, depth: 10, cutDepth: 3 });
    const params = { ...DEFAULT_BIN_PARAMS, ...over, inserts: [insert] };
    const result = buildInsertCuts(params, 80, 60, taper);
    return result === null ? 0 : shapeVolume(result);
  };

  it('rounds a pocket in a corner as the shell rounds the cavity', () => {
    const radius = GRIDFINITY_SPEC.BOX_CORNER_RADIUS - 0.8;
    const corner = radius * radius * (1 - Math.PI / 4);
    expect(cut({ x: 0, y: 0 }, { wallThickness: 0.8 })).toBeCloseTo((100 - corner) * 3, 1);
    expect(cut({ x: 30 }, { wallThickness: 0.8 })).toBeCloseTo(300, 1);
  });

  it('trims a pocket to a wall that leans in toward the floor', () => {
    const lean: InteriorTaper = {
      outerW: 82.4,
      outerD: 62.4,
      wallHeight: 40,
      wallThickness: 1.2,
      taper: { profile: 'chamfer', bandHeight: 20, left: 10, right: 0, front: 0, back: 0 },
    };
    const over = { wallThickness: 1.2 };
    // A chamfer moves the wall in linearly, so the pocket keeps its width at mid-depth on average.
    const inset = 10 * (1 - 1.5 / 20);
    expect(cut({ x: 8 }, over, lean)).toBeCloseTo(10 * 3 * (18 - inset), 0);
    expect(cut({ x: 2, width: 4 }, over, lean)).toBe(0);
    expect(cut({ x: 30 }, over, lean)).toBeCloseTo(300, 1);
  });

  it('follows the wall as built under a fillet that leans in', () => {
    const fillet = { profile: 'fillet' as const, bandHeight: 200, right: 0, front: 0, back: 0 };
    const taper = { ...fillet, left: 42 };
    const lean: InteriorTaper = {
      outerW: 81.6,
      outerD: 61.6,
      wallHeight: 16,
      wallThickness: 0.8,
      taper,
    };
    const insert = makeInsert({
      shape: 'rectangle',
      x: 15,
      y: 20,
      width: 10,
      depth: 10,
      cutDepth: 3,
    });
    const params = { ...DEFAULT_BIN_PARAMS, wallThickness: 0.8, inserts: [insert] };
    const result = buildInsertCuts(params, 80, 60, lean);
    if (result === null) throw new Error('no insert cut');
    const wallAtTop = -40 + builtTaperInsetAt(taper, 42, 3, 16, 0.8);
    expect(shapeBounds(result).xMin).toBeGreaterThan(wallAtTop - 0.02);
  });
});

describe('buildCutoutCuts', () => {
  it('returns empty cut and fuse lists when no cutouts are configured', () => {
    const params: BinParams = { ...DEFAULT_BIN_PARAMS, cutouts: [] };
    expect(buildCutoutCuts(params, 80, 80, 16)).toEqual({ cutTools: [], fuseTools: [] });
  });

  it('returns one cut tool per logical cutout for boolean subtraction', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      cutoutConfig: { topOffset: 0 },
      cutouts: [
        {
          id: 'c1',
          shape: 'rectangle',
          width: 15,
          depth: 15,
          cutDepth: 5,
          x: 10,
          y: 10,
          rotation: 0,
          cornerRadius: 0,
          label: '',
          groupId: null,
        },
      ],
    };
    const { cutTools, fuseTools } = buildCutoutCuts(params, 80, 80, 16);
    expect(cutTools).toHaveLength(1);
    expect(fuseTools).toHaveLength(0);
    const meshed = meshShape(cutTools[0]);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('returns an embossed label as a fuse tool, not a cut', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      cutoutConfig: { topOffset: 0 },
      textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, mode: 'emboss' },
      cutouts: [
        {
          id: 'c1',
          shape: 'rectangle',
          width: 15,
          depth: 15,
          cutDepth: 5,
          x: 10,
          y: 30,
          rotation: 0,
          cornerRadius: 0,
          label: 'HI',
          engraveLabel: true,
          textSide: 'top',
          groupId: null,
        },
      ],
    };
    const { cutTools, fuseTools } = buildCutoutCuts(params, 80, 80, 16);
    // One cavity cut + one emboss fuse; the cavity stays subtractive.
    expect(cutTools).toHaveLength(1);
    expect(fuseTools).toHaveLength(1);
    const meshed = meshShape(fuseTools[0]);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  const recessedLabelCutout: BinParams['cutouts'][number] = {
    id: 'c1',
    shape: 'rectangle',
    width: 40,
    depth: 30,
    cutDepth: 5,
    x: 20,
    y: 25,
    rotation: 0,
    cornerRadius: 0,
    label: 'HI',
    engraveLabel: true,
    textAnchor: 'center',
    groupId: null,
  };

  it('engraves a center-anchored label at the recess floor, not the bin top (#2726)', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      cutoutConfig: { topOffset: 0 },
      cutouts: [recessedLabelCutout],
    };
    const { cutTools, fuseTools } = buildCutoutCuts(params, 80, 80, 16);
    expect(fuseTools).toHaveLength(0);
    expect(cutTools).toHaveLength(2);
    // Fill top = 15.3, cavity floor = 10.3. The glyph cut must cap at the floor —
    // a top-surface engraving would sit inside the cavity volume and vanish.
    const zMaxes = cutTools.map((t) => shapeBounds(t).zMax).sort((a, b) => a - b);
    expect(zMaxes[0]).toBeLessThan(10.8);
    expect(zMaxes[1]).toBeGreaterThan(14.8);
  });

  it('carves a floor-embossed center label out of the cavity instead of fusing it (#2726)', () => {
    const emboss: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      cutoutConfig: { topOffset: 0 },
      textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, mode: 'emboss' },
      cutouts: [recessedLabelCutout],
    };
    const labeled = buildCutoutCuts(emboss, 80, 80, 16);
    // No fuse tool: the pipeline fuses before it cuts, so fused floor text
    // would be sheared off by the cavity cut. Instead the glyphs are carved
    // out of the cavity tool and stand on the floor once it's subtracted.
    expect(labeled.fuseTools).toHaveLength(0);
    expect(labeled.cutTools).toHaveLength(1);

    const plain = buildCutoutCuts(
      { ...emboss, cutouts: [{ ...recessedLabelCutout, label: '' }] },
      80,
      80,
      16
    );
    expect(shapeVolume(labeled.cutTools[0])).toBeLessThan(shapeVolume(plain.cutTools[0]) - 1);
  });

  it('drops an engraved center label when the recess consumes the full fill depth', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      cutoutConfig: { topOffset: 0 },
      cutouts: [{ ...recessedLabelCutout, cutDepth: 16 }],
    };
    const { cutTools, fuseTools } = buildCutoutCuts(params, 80, 80, 16);
    // Cavity only — no floor is left to engrave into.
    expect(cutTools).toHaveLength(1);
    expect(fuseTools).toHaveLength(0);
  });

  it('keeps a label at the bin top when its center is outside a circle cutout footprint', () => {
    // Offset drags the center to (13.5, 13.5) from the cutout center — inside
    // the 30×30 bounding box but outside the circle, so the surface there is
    // un-recessed fill and the engraving must stay at the top.
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      cutoutConfig: { topOffset: 0 },
      cutouts: [
        {
          ...recessedLabelCutout,
          shape: 'circle',
          width: 30,
          depth: 30,
          textOffset: { x: 13.5, y: 13.5 },
        },
      ],
    };
    const { cutTools } = buildCutoutCuts(params, 80, 80, 16);
    expect(cutTools).toHaveLength(2);
    for (const tool of cutTools) {
      expect(shapeBounds(tool).zMax).toBeGreaterThan(14.8);
    }
  });

  it('keeps a label at the bin top for members of non-union groups', () => {
    // A subtract group's final cavity may not contain the member's footprint,
    // so the floor branch is disabled and the label engraves at the top.
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      cutoutConfig: { topOffset: 0 },
      cutouts: [
        { ...recessedLabelCutout, groupId: 'g1', groupOp: 'subtract' },
        {
          ...recessedLabelCutout,
          id: 'c2',
          x: 30,
          y: 35,
          width: 20,
          depth: 10,
          label: '',
          engraveLabel: false,
          groupId: 'g1',
        },
      ],
    };
    const { cutTools } = buildCutoutCuts(params, 80, 80, 16);
    // One merged group cavity + one label tool, both reaching the bin top.
    expect(cutTools).toHaveLength(2);
    for (const tool of cutTools) {
      expect(shapeBounds(tool).zMax).toBeGreaterThan(14.8);
    }
  });
});

describe('buildLabelTabs', () => {
  it('returns null when labels are disabled', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: false },
    };
    const result = buildLabelTabs(params, 80, 80, 16, 1.2);
    expect(result).toBeNull();
  });

  it('builds bracket-style label tabs', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, support: 'bracket' },
    };
    const result = buildLabelTabs(params, 80, 80, 16, 1.2);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('builds solid-style label tabs', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, support: 'solid' },
    };
    const result = buildLabelTabs(params, 80, 80, 16, 1.2);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });
});

describe('buildScoopRamps', () => {
  it('returns null when scoop is disabled', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      scoop: { enabled: false, radius: 'auto' },
    };
    const result = buildScoopRamps(params, 80, 80, 16, 1.2, 2);
    expect(result).toBeNull();
  });

  it('returns null for non-standard bin style', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      style: 'slotted',
      scoop: { enabled: true, radius: 'auto' },
    };
    const result = buildScoopRamps(params, 80, 80, 16, 1.2, 2);
    expect(result).toBeNull();
  });

  it('builds scoop ramps with auto radius', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      scoop: { enabled: true, radius: 'auto' },
    };
    const result = buildScoopRamps(params, 80, 80, 16, 1.2, 2);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('builds scoop ramps with fixed radius', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      scoop: { enabled: true, radius: 10 },
    };
    const result = buildScoopRamps(params, 80, 80, 16, 1.2, 2);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });
});

describe('buildWallCutoutCuts', () => {
  it('returns null when walls feature is disabled', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      walls: { ...DEFAULT_BIN_PARAMS.walls, enabled: false },
    };
    const result = buildWallCutoutCuts(params, 80, 80, 16, 0, false, 16);
    expect(result).toBeNull();
  });

  it('builds cutouts for enabled sides', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      walls: {
        enabled: true,
        shape: 'u-shape',
        width: 0,
        depth: 0,
        front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
        back: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
        left: DISABLED_WALL_CUTOUT,
        right: DISABLED_WALL_CUTOUT,
        interior: DISABLED_WALL_CUTOUT,
      },
    };
    const result = buildWallCutoutCuts(params, 80, 80, 16, 0, false, 16);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('returns null when all sides are disabled', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      walls: {
        enabled: true,
        shape: 'u-shape',
        width: 70,
        depth: 50,
        front: DISABLED_WALL_CUTOUT,
        back: DISABLED_WALL_CUTOUT,
        left: DISABLED_WALL_CUTOUT,
        right: DISABLED_WALL_CUTOUT,
        interior: DISABLED_WALL_CUTOUT,
      },
    };
    const result = buildWallCutoutCuts(params, 80, 80, 16, 0, false, 16);
    expect(result).toBeNull();
  });

  it('builds cutout for a single side override', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      walls: {
        enabled: true,
        shape: 'u-shape',
        width: 0,
        depth: 0,
        front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 60, depth: 40 },
        back: DISABLED_WALL_CUTOUT,
        left: DISABLED_WALL_CUTOUT,
        right: DISABLED_WALL_CUTOUT,
        interior: DISABLED_WALL_CUTOUT,
      },
    };
    const result = buildWallCutoutCuts(params, 80, 80, 16, 0, false, 16);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('returns null when width and depth are both 0', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      walls: {
        enabled: true,
        shape: 'u-shape',
        width: 0,
        depth: 0,
        front: DISABLED_WALL_CUTOUT,
        back: DISABLED_WALL_CUTOUT,
        left: DISABLED_WALL_CUTOUT,
        right: DISABLED_WALL_CUTOUT,
        interior: DISABLED_WALL_CUTOUT,
      },
    };
    const result = buildWallCutoutCuts(params, 80, 80, 16, 0, false, 16);
    expect(result).toBeNull();
  });

  it('builds interior wall cutouts with compartments', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      compartments: { cols: 2, rows: 2, cells: [0, 1, 2, 3], thickness: 1.2 },
      walls: {
        enabled: true,
        shape: 'u-shape',
        width: 70,
        depth: 50,
        front: DISABLED_WALL_CUTOUT,
        back: DISABLED_WALL_CUTOUT,
        left: DISABLED_WALL_CUTOUT,
        right: DISABLED_WALL_CUTOUT,
        interior: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
      },
    };
    const result = buildWallCutoutCuts(params, 80, 80, 16, 0, false, 16);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('handles 100% depth (full interior height cutout)', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      walls: {
        enabled: true,
        shape: 'u-shape',
        width: 0,
        depth: 0,
        front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 100 },
        back: DISABLED_WALL_CUTOUT,
        left: DISABLED_WALL_CUTOUT,
        right: DISABLED_WALL_CUTOUT,
        interior: DISABLED_WALL_CUTOUT,
      },
    };
    const result = buildWallCutoutCuts(params, 80, 80, 16, 0, true, 16);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('builds scoop shape cutouts for enabled sides', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      walls: {
        enabled: true,
        shape: 'scoop',
        width: 0,
        depth: 0,
        front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
        back: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
        left: DISABLED_WALL_CUTOUT,
        right: DISABLED_WALL_CUTOUT,
        interior: DISABLED_WALL_CUTOUT,
      },
    };
    const result = buildWallCutoutCuts(params, 80, 80, 16, 0, false, 16);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('builds funnel shape cutouts for enabled sides', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      walls: {
        enabled: true,
        shape: 'funnel',
        width: 0,
        depth: 0,
        front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
        back: DISABLED_WALL_CUTOUT,
        left: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
        right: DISABLED_WALL_CUTOUT,
        interior: DISABLED_WALL_CUTOUT,
      },
    };
    const result = buildWallCutoutCuts(params, 80, 80, 16, 0, false, 16);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });

  it('builds scoop with very wide cutout (width > 2*height) as floor-bounded arc', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      walls: {
        enabled: true,
        shape: 'scoop',
        width: 0,
        depth: 0,
        front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 90, depth: 30 },
        back: DISABLED_WALL_CUTOUT,
        left: DISABLED_WALL_CUTOUT,
        right: DISABLED_WALL_CUTOUT,
        interior: DISABLED_WALL_CUTOUT,
      },
    };
    const result = buildWallCutoutCuts(params, 80, 80, 16, 0, false, 16);
    expect(result).not.toBeNull();
    const meshed = meshShape(result);
    expect(meshed.vertices.length).toBeGreaterThan(0);
  });
});
