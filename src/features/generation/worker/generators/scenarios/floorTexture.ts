/**
 * The floor texture, probed by the height of the floor. A mesh with no texture
 * at all passes each structural check, so every case measures where the floor
 * is raised, how far, and where it stays smooth.
 */
import { expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import type { RegionBounds } from '@/shared/utils/convexRegion';
import { TEXTURE_BORDER_MM } from '@/shared/utils/floorTexturePlan';
import { textureShape } from '@/shared/utils/textureShape';
import { defineScenario } from '../__kernel-tests__/scenarioTypes';
import type { ScenarioCase } from '../__kernel-tests__/scenarioTypes';
import { columnCrossings } from '../__kernel-tests__/meshAssertions';
import { deriveDimensions } from '../pipeline/context';

interface Probe {
  /** Part of the interior that has texture, as shares of its width and depth from the middle. */
  readonly textured?: RegionBounds;
  /** Floor above the floor of the bin in that part (mm). */
  readonly raiseMm?: number;
  /** Points in the interior frame (mm) that stay smooth. */
  readonly smooth?: (halfW: number, halfD: number) => readonly (readonly [number, number])[];
}

const MIDDLE: RegionBounds = { x0: -0.3, x1: 0.3, y0: -0.3, y1: 0.3 };
const PROBES = 17;
const UNDER_THE_LIP_MM = 5;

/** Just inside each wall, in the border that the texture leaves. */
const ALONG_WALLS = (halfW: number, halfD: number): readonly (readonly [number, number])[] => {
  const x = halfW - TEXTURE_BORDER_MM / 2;
  const y = halfD - TEXTURE_BORDER_MM / 2;
  return [
    [x, 1.37],
    [-x, 1.37],
    [1.37, y],
    [1.37, -y],
  ];
};

function assertTexture(mesh: MeshData, params: BinParams, probe: Probe): void {
  if (!params.floorTexture) throw new Error('expected a floor texture');
  const dim = deriveDimensions(params, false);
  const floorZ = dim.baseOffsetZ + dim.floorThickness;
  // The stacking lip hangs over the border, far above the texture.
  const topAt = (x: number, y: number, raiseMm = 0): number =>
    Math.max(
      ...columnCrossings(mesh, x + dim.innerOffsetX, y + dim.innerOffsetY)
        .map((z) => z - floorZ - raiseMm)
        .filter((z) => z < UNDER_THE_LIP_MM)
    );

  const { heightMm } = textureShape(params.floorTexture);
  const { x0, x1, y0, y1 } = probe.textured ?? MIDDLE;
  const tops = Array.from({ length: PROBES * PROBES }, (_, i) => {
    const [u, v] = [(i % PROBES) + 0.413, Math.floor(i / PROBES) + 0.587];
    const x = (x0 + ((x1 - x0) * u) / PROBES) * dim.innerW;
    const y = (y0 + ((y1 - y0) * v) / PROBES) * dim.innerD;
    return topAt(x, y, probe.raiseMm);
  });
  expect(Math.max(...tops)).toBeLessThanOrEqual(heightMm + 0.001);
  expect(Math.max(...tops)).toBeGreaterThan(heightMm * 0.75);
  expect(Math.min(...tops)).toBeGreaterThanOrEqual(-0.001);
  expect(Math.min(...tops)).toBeLessThan(heightMm * 0.5);

  for (const [x, y] of (probe.smooth ?? ALONG_WALLS)(dim.innerW / 2, dim.innerD / 2)) {
    expect(topAt(x, y), `x=${x.toFixed(2)} y=${y.toFixed(2)}`).toBeCloseTo(0, 2);
  }
}

function textured(name: string, params: Partial<BinParams>, probe: Probe = {}): ScenarioCase {
  return defineScenario('floor texture', name, {
    params: { width: 2, depth: 2, height: 4, floorTexture: { pattern: 'diamond' }, ...params },
    assert: 'structural',
    customAssert: (mesh, full) => {
      assertTexture(mesh, full, probe);
    },
  });
}

const grid = (cols: number, rows: number): BinParams['compartments'] => ({
  ...DEFAULT_BIN_PARAMS.compartments,
  cols,
  rows,
  cells: Array.from({ length: cols * rows }, (_, i) => i),
});

export const floorTexture: ScenarioCase[] = [
  textured('diamond', {}),
  textured('ribs', { floorTexture: { pattern: 'ribs' } }),
  textured('fine diamond', { floorTexture: { pattern: 'diamond', scale: 0 } }),
  textured('bold ribs', { floorTexture: { pattern: 'ribs', scale: 1 } }),
  textured('diamond with straight edges', {
    floorTexture: { pattern: 'diamond', straightEdges: true },
  }),
  textured('ribs with straight edges', { floorTexture: { pattern: 'ribs', straightEdges: true } }),
  textured('a flat base', { base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' } }),
  textured(
    'stops at a divider',
    { compartments: grid(2, 1) },
    {
      textured: { x0: -0.45, x1: -0.1, y0: -0.3, y1: 0.3 },
      smooth: (halfW, halfD) => [
        ...ALONG_WALLS(halfW, halfD).filter(([x]) => Math.abs(x) > 2),
        [1.35, 1.37],
        [-1.35, 1.37],
      ],
    }
  ),
  textured(
    'stands on a raised compartment floor',
    { compartments: { ...grid(2, 1), floorRaises: [6] } },
    {
      textured: { x0: -0.45, x1: -0.1, y0: -0.3, y1: 0.3 },
      raiseMm: 6,
      smooth: (halfW) => [[halfW - TEXTURE_BORDER_MM / 2, 1.37]],
    }
  ),
  textured(
    'stands on the raised floor of an undivided bin',
    { compartments: { ...grid(1, 1), floorRaises: [6] } },
    { raiseMm: 6, smooth: () => [] }
  ),
  textured(
    'stays on the floor of a custom shape, which never builds a raised one',
    {
      cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
      compartments: { ...grid(1, 1), floorRaises: [6] },
    },
    { textured: { x0: -0.4, x1: -0.05, y0: -0.4, y1: 0.4 }, smooth: () => [] }
  ),
  textured(
    'keeps clear of a scoop and an interior fillet',
    {
      height: 6,
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
      interiorFilletMm: 3,
    },
    {
      textured: { x0: -0.3, x1: 0.3, y0: 0.1, y1: 0.42 },
      smooth: (halfW, halfD) => [
        [halfW - 3 - TEXTURE_BORDER_MM / 2, halfD - 12],
        [1.37, halfD - 3 - TEXTURE_BORDER_MM / 2],
      ],
    }
  ),
  textured(
    'follows a wall that flares over an uneven overhang',
    {
      overhang: {
        left: 4,
        right: 0,
        front: 0,
        back: 2,
        taper: {
          enabled: true,
          profile: 'chamfer',
          bandHeight: 8,
          left: 4,
          right: 0,
          front: 0,
          back: 2,
        },
      },
    },
    {
      smooth: (halfW, halfD) => {
        const cameIn = 1 - DEFAULT_BIN_PARAMS.wallThickness / 8;
        return [
          [-halfW + 4 * cameIn + TEXTURE_BORDER_MM / 2, 1.37],
          [1.37, halfD - 2 * cameIn - TEXTURE_BORDER_MM / 2],
          [halfW - TEXTURE_BORDER_MM / 2, 1.37],
        ];
      },
    }
  ),
  textured(
    'a slanted bin',
    { height: 6, slant: { side: 'front', angleDeg: 20 } },
    { textured: { x0: -0.3, x1: 0.3, y0: -0.25, y1: 0.1 }, smooth: () => [] }
  ),
];
