// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Brepjs from 'brepjs';
import type { Shape3D } from 'brepjs';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { LipTipStyle } from '@/shared/types/bin';
import type { CellMask } from '@/shared/utils/cellMask';
import { initTestKernel } from '@/test/initTestKernel';
import { LIP_TAPER_WIDTH, LIP_OVERLAP, lipSupportDepthMm } from './generatorConstants';
import { clearAllCaches } from './shapeCache';
import type * as BoxBuilder from './boxBuilder';

type BuildBinBoxFn = (
  gridW: number,
  gridD: number,
  wallHeight: number,
  wallThickness: number,
  solid: boolean,
  cutoutTopOffset?: number
) => Shape3D;
type BuildTopShapeFn = typeof BoxBuilder.buildTopShape;

let buildBinBox: BuildBinBoxFn;
let buildCustomShape: typeof BoxBuilder.buildBinBox;
let buildTopShape: BuildTopShapeFn;

let meshShape: (shape: unknown) => { vertices: ArrayLike<number>; triangles: ArrayLike<number> };
let simplifies: (shape: Shape3D) => boolean;
let solidFraction: (shape: Shape3D, at: [number, number, number]) => number;
let shapeBounds: (shape: unknown) => {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  zMin: number;
  zMax: number;
};

beforeAll(async () => {
  const {
    mesh: meshFn,
    getBounds,
    simplify,
    isOk,
    isErr,
    box,
    intersect,
    measureVolume,
    unwrap,
  } = await import('brepjs');
  await initTestKernel();

  const mod = await import('./boxBuilder');
  buildBinBox = mod.buildBinBox;
  buildCustomShape = mod.buildBinBox;
  buildTopShape = mod.buildTopShape;

  meshShape = (shape) => meshFn(shape as never, { tolerance: 1, angularTolerance: 30 });
  shapeBounds = (shape) => getBounds(shape as never);
  simplifies = (shape) => isOk(simplify(shape));
  solidFraction = (shape, at) => {
    const SIDE = 0.4;
    const probe = box(SIDE, SIDE, SIDE, { at });
    const hit = intersect(shape, probe);
    probe.delete();
    // A probe clear of the solid intersects to nothing, reported as not 3D.
    if (isErr(hit)) {
      if (hit.error.code === 'INTERSECT_NOT_3D') return 0;
      throw new Error(`${hit.error.code}: ${hit.error.message}`);
    }
    const fraction = unwrap(measureVolume(hit.value)) / SIDE ** 3;
    hit.value.delete();
    return fraction;
  };
}, 30000);

describe('buildBinBox', () => {
  it('builds a hollow 2x2 box', () => {
    const shape = buildBinBox(2, 2, 16, 1.2, false);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
    expect(result.triangles.length).toBeGreaterThan(0);
  });

  it('builds a solid 2x2 box', () => {
    const shape = buildBinBox(2, 2, 16, 1.2, true);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
  });

  it('solid box has fewer triangles than hollow box', () => {
    const hollow = meshShape(buildBinBox(2, 2, 16, 1.2, false));
    const solid = meshShape(buildBinBox(2, 2, 16, 1.2, true));
    expect(solid.triangles.length).toBeLessThan(hollow.triangles.length);
  }, 60000);

  it('builds a solid box with cutout top offset', () => {
    const shape = buildBinBox(2, 2, 16, 1.2, true, 5);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
  });

  it('builds a 0.5x0.5 box (minimum size)', () => {
    const shape = buildBinBox(0.5, 0.5, 9, 1.2, false);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
  });
});

describe('dividers lowered in a bin whose walls lean up to the rim', () => {
  it('takes material from the divider and none from the walls', async () => {
    const { measureVolume, unwrap } = await import('brepjs');
    const { buildCompartmentCavityDrawings } =
      await import('@/features/generation/worker/generators/compartmentCavities');
    const wallHeight = 23;
    const drop = 0.7;
    const thickness = 1.2;
    const innerAtRim = 101.1;
    const sides = { left: 10, right: 10, front: 10, back: 10 };
    const drawings = buildCompartmentCavityDrawings(
      {
        ...DEFAULT_BIN_PARAMS,
        wallThickness: 1.2,
        compartments: { cols: 2, rows: 1, cells: [0, 1], thickness },
      },
      innerAtRim,
      innerAtRim
    );
    const volume = (dividerDropMm: number): number => {
      const shape = buildCustomShape(
        2,
        2,
        wallHeight,
        1.2,
        false,
        0,
        42,
        undefined,
        drawings,
        'halves',
        {
          ...sides,
          feet: false,
          taper: { profile: 'chamfer', bandHeight: wallHeight, ...sides },
        },
        undefined,
        undefined,
        dividerDropMm
      );
      return unwrap(measureVolume(shape));
    };
    const lean = (sides.left / wallHeight) * drop;
    expect(volume(0) - volume(drop)).toBeCloseTo(drop * thickness * (innerAtRim - lean), 1);
  }, 60000);
});

describe('dividers lowered in a bin whose walls barely clear its floor', () => {
  it('keeps the floor at its full thickness', async () => {
    const { measureVolume, unwrap } = await import('brepjs');
    const { buildCompartmentCavityDrawings } =
      await import('@/features/generation/worker/generators/compartmentCavities');
    const wallHeight = 2.1;
    const wall = 2;
    const inner = 83.5 - 2 * wall;
    const drawings = buildCompartmentCavityDrawings(
      {
        ...DEFAULT_BIN_PARAMS,
        wallThickness: wall,
        compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2 },
      },
      inner,
      inner
    );
    const volume = (cavities?: typeof drawings, drop = 0): number =>
      unwrap(
        measureVolume(
          buildCustomShape(
            2,
            2,
            wallHeight,
            wall,
            false,
            0,
            42,
            undefined,
            cavities,
            'halves',
            undefined,
            undefined,
            undefined,
            drop
          )
        )
      );
    expect(volume(drawings, 0.7)).toBeCloseTo(volume(), 1);
  }, 60000);
});

describe('a custom shape that cannot be hollowed', () => {
  let brepjs: typeof Brepjs;

  beforeAll(async () => {
    brepjs = await import('brepjs');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearAllCaches();
  });

  const L_SHAPE: CellMask = { cols: 2, rows: 2, cells: [1, 1, 1, 0] };
  const volumeOf = (shape: Shape3D): number => brepjs.unwrap(brepjs.measureVolume(shape));

  it.each([
    ['hollow', false, 0],
    ['filled to below the rim', true, 5],
  ] as const)('stays whole for the next bin with the same walls: %s', (_name, solid, topOffset) => {
    clearAllCaches();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(brepjs.getKernel(), 'cutWithHistory').mockImplementationOnce(() => {
      throw new Error('cut failed');
    });
    const build = (): Shape3D =>
      buildCustomShape(1, 1, 21, 1.2, solid, topOffset, undefined, L_SHAPE);

    const block = volumeOf(build());

    expect(volumeOf(build())).toBeCloseTo(block, 6);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('buildTopShape', () => {
  it('builds lip with stacking interface', () => {
    const shape = buildTopShape(2, 2, true);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
    expect(result.triangles.length).toBeGreaterThan(0);
  });

  it('builds lip without stacking interface', () => {
    const shape = buildTopShape(2, 2, false);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
  });

  it('builds lip for a 1x1 bin', () => {
    const shape = buildTopShape(1, 1, true);
    const result = meshShape(shape);
    expect(result.vertices.length).toBeGreaterThan(0);
  });

  it('lip with stacking has more triangles than without', () => {
    const withLip = meshShape(buildTopShape(2, 2, true));
    const withoutLip = meshShape(buildTopShape(2, 2, false));
    expect(withLip.triangles.length).toBeGreaterThan(withoutLip.triangles.length);
  }, 60000);

  // Regression: — lip must not overhang the box boundary on non-square bins
  it.each([
    [4, 3, '4x3'],
    [3, 4, '3x4'],
    [1, 4, '1x4'],
    [2, 3, '2x3'],
  ])(
    'rectangular %sx%s lip does not exceed box bounds',
    (gridW, gridD, _label) => {
      const SIZE = 42;
      const CLEARANCE = 0.5;
      const outerW = gridW * SIZE - CLEARANCE;
      const outerD = gridD * SIZE - CLEARANCE;

      const shape = buildTopShape(gridW, gridD, true);
      const bounds = shapeBounds(shape);
      const TOL = 0.5;

      expect(bounds.xMax - bounds.xMin).toBeLessThanOrEqual(outerW + TOL);
      expect(bounds.yMax - bounds.yMin).toBeLessThanOrEqual(outerD + TOL);
    },
    30000
  );

  // Regression: lip outer face should be flush with bin outer edge
  it('lip outer face is flush with bin wall (not tapered)', () => {
    const SIZE = 42;
    const CLEARANCE = 0.5;
    const outerW = 4 * SIZE - CLEARANCE;
    const outerD = 3 * SIZE - CLEARANCE;

    const lip = buildTopShape(4, 3, true);
    const lipBounds = shapeBounds(lip);

    // Lip X/Y extent should match outerW/outerD (flush with bin wall)
    const TOL = 0.5;
    expect(lipBounds.xMax - lipBounds.xMin).toBeGreaterThan(outerW - TOL);
    expect(lipBounds.yMax - lipBounds.yMin).toBeGreaterThan(outerD - TOL);
  });

  // The lip has to reach LIP_TAPER_WIDTH below the base plane, or its underside
  // is a flat shelf with no support to print on.
  it('lip extends below Z_EXT with angled support (no flat overhang)', () => {
    const lipNoStack = buildTopShape(2, 2, false);
    const lipWithStack = buildTopShape(2, 2, true);
    const noStackBounds = shapeBounds(lipNoStack);
    const withStackBounds = shapeBounds(lipWithStack);

    // Both arms reach below the base plane, so the delta is the difference of
    // their reaches rather than LIP_TAPER_WIDTH itself. Taking a delta also
    // cancels the BREP getBounds epsilon (~0.3mm) present in both.
    const expectedDelta = LIP_TAPER_WIDTH - LIP_OVERLAP;
    const lipDepthDelta = noStackBounds.zMin - withStackBounds.zMin;
    expect(lipDepthDelta).toBeGreaterThan(expectedDelta - 0.1);
    expect(lipDepthDelta).toBeLessThan(expectedDelta + 0.1);
  }, 60000);

  // A Nesting body merges same-domain faces across the whole bin, and OCCT's
  // unifySameDomain throws on a face two of the lip's cuts both laid down.
  // `buildTopShape` falls back to the plain lip when the notched cut throws,
  // and the plain lip merges too, so the notch has to be found first.
  it.each<LipTipStyle>(['sharp', 'round', 'chamfer', 'flat'])(
    'a notched lip with a %s tip merges its same-domain faces',
    (lipTip) => {
      const notches = { fractionalEdgeX: 'end', fractionalEdgeY: 'end' } as const;
      // 3mm in from the front face of a 3x2, past the plain lip's 2.6mm inset
      // and short of the notch's reach, 1.4mm under the notch top.
      const frontY = -(2 * 42 - 0.5) / 2 + 3;
      const onGridLine: [number, number, number] = [-21, frontY, 2];
      const midCell: [number, number, number] = [0, frontY, 2];
      for (const includeLip of [true, false]) {
        const label = `support: ${includeLip}`;
        const plain = buildTopShape(3, 2, includeLip, 42, undefined, undefined, lipTip);
        expect(solidFraction(plain, onGridLine), `${label}, plain lip`).toBe(0);
        const lip = buildTopShape(3, 2, includeLip, 42, undefined, undefined, lipTip, notches);
        expect(solidFraction(lip, onGridLine), `${label}, notch`).toBeGreaterThan(0.99);
        expect(solidFraction(lip, midCell), `${label}, mid-cell`).toBe(0);
        expect(simplifies(lip), label).toBe(true);
      }
    },
    60000
  );

  it('runs a notched lip’s support down to a thin wall, and keeps the notch', () => {
    const notches = { fractionalEdgeX: 'end', fractionalEdgeY: 'end' } as const;
    const depth = lipSupportDepthMm(0.4);
    const frontFace = -(2 * 42 - 0.5) / 2;
    // Under the support's foot on a 1.2mm wall, inside it on a 0.4mm one.
    const underFoot: [number, number, number] = [0, frontFace + 0.4, -2.9];
    const onGridLine: [number, number, number] = [-21, frontFace + 3, 2];
    for (const grid of [undefined, notches]) {
      const label = grid ? 'notched' : 'plain';
      const lip = buildTopShape(3, 2, true, 42, undefined, undefined, 'sharp', grid, depth);
      expect(solidFraction(lip, underFoot), label).toBeGreaterThan(0.99);
      expect(shapeBounds(lip).zMin, label).toBeCloseTo(-depth, 3);
    }
    const notched = buildTopShape(3, 2, true, 42, undefined, undefined, 'sharp', notches, depth);
    expect(solidFraction(notched, onGridLine)).toBeGreaterThan(0.99);
  }, 60000);
});

describe('buildTopShape when the lip loft fails', () => {
  let brepjs: typeof Brepjs;

  beforeAll(async () => {
    brepjs = await import('brepjs');
  });

  beforeEach(() => clearAllCaches());
  afterEach(() => {
    vi.restoreAllMocks();
    clearAllCaches();
  });

  function failFirstLoft(): ReturnType<typeof vi.spyOn> {
    const kernel = brepjs.getKernel();
    let failed = false;
    for (const method of ['loft', 'loftAdvanced'] as const) {
      const real = kernel[method].bind(kernel) as (...args: unknown[]) => never;
      vi.spyOn(kernel, method).mockImplementation((...args: unknown[]) => {
        if (failed) return real(...args);
        failed = true;
        throw new Error('no loft');
      });
    }
    return vi.spyOn(console, 'warn').mockImplementation(() => {});
  }

  it('logs one warning and sweeps a plain lip', () => {
    const warn = failFirstLoft();
    const lip = buildTopShape(2, 2, true);
    expect(meshShape(lip).triangles.length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('falling back to a sweep'),
      expect.objectContaining({ err: expect.stringContaining('LOFT_FAILED'), width: 2, depth: 2 })
    );
  });

  it('logs one warning and drops the notches', () => {
    const warn = failFirstLoft();
    const notches = { fractionalEdgeX: 'end', fractionalEdgeY: 'end' } as const;
    const lip = buildTopShape(2, 1, true, 42, undefined, undefined, 'sharp', notches);
    expect(meshShape(lip).triangles.length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('falling back to a plain lip'),
      expect.objectContaining({ err: expect.stringContaining('LOFT_FAILED'), width: 2, depth: 1 })
    );
  });
});
