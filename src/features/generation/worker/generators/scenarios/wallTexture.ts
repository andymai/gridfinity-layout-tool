/**
 * The wall texture, probed by rays that go straight into each wall. A mesh with
 * no texture at all passes each structural check, so every case measures how
 * deep the wall is cut, how much of it stays, and where it is smooth.
 */
import { expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, WallPatternSides } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import {
  resolveWallTexture,
  WALL_TEXTURE_BACK_MM,
  type WallSide,
} from '@/shared/utils/wallTexturePlan';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { defineScenario } from '../__kernel-tests__/scenarioTypes';
import type { ScenarioCase } from '../__kernel-tests__/scenarioTypes';
import { columnCrossings } from '../__kernel-tests__/meshAssertions';
import { deriveDimensions } from '../pipeline/context';

type WallPoint = readonly [along: number, up: number];

interface Probe {
  /** Walls that carry texture. All four by default. */
  readonly on?: readonly WallSide[];
  /** Part of those walls that has texture, as shares of its length and height. */
  readonly part?: { readonly u: WallPoint; readonly v: WallPoint };
  /** How far the foot of each wall stands in from its top (mm). */
  readonly leanMm?: number;
  /** Points (mm from the middle and the foot of the wall) that stay smooth. */
  readonly smooth?: Partial<Record<WallSide, readonly WallPoint[]>>;
}

const SIDES = ['left', 'right', 'front', 'back'] as const;
const NONE: WallPatternSides = { left: false, right: false, front: false, back: false };
const PROBES = 15;
const CLOSE_MM = 0.02;

/** For a point on one wall: how deep its face lies there, and how thick the wall is behind it. */
function wallProbe(
  mesh: MeshData,
  params: BinParams,
  side: WallSide,
  leanMm: number
): (along: number, up: number) => { readonly depth: number; readonly wall: number } {
  const dim = deriveDimensions(params, false);
  const acrossX = side === 'left' || side === 'right';
  const inward = side === 'left' || side === 'front' ? 1 : -1;
  const vertices = Float32Array.from(mesh.vertices, (_, i) => {
    const [x, y, z] = [0, 1, 2].map((k) => mesh.vertices[i - (i % 3) + k]);
    return acrossX ? [y, z, x][i % 3] : [x, z, y][i % 3];
  });
  const [middle, offset, half] = acrossX
    ? [dim.innerOffsetY, dim.innerOffsetX, dim.innerW / 2 + params.wallThickness]
    : [dim.innerOffsetX, dim.innerOffsetY, dim.innerD / 2 + params.wallThickness];
  const slant = resolveSlant(params);
  const slope = slant && (slant.axis === 'x') === acrossX ? slant.k * slant.sign : 0;
  return (along, up) => {
    const hits = columnCrossings({ ...mesh, vertices }, middle + along, dim.baseOffsetZ + up);
    const [face, back] = inward > 0 ? hits : [...hits].reverse();
    const foot = leanMm * (1 - up / dim.wallHeight);
    const plane = offset - inward * (half - foot) + slope * up;
    return { depth: inward * (face - plane), wall: Math.abs(back - face) };
  };
}

function assertTexture(mesh: MeshData, params: BinParams, probe: Probe): void {
  const texture = resolveWallTexture(params);
  if (!texture) throw new Error('expected a wall texture');
  const dim = deriveDimensions(params, false);
  const { u, v } = probe.part ?? { u: [-0.36, 0.36], v: [0.25, 0.75] };
  const on = probe.on ?? SIDES;
  for (const side of SIDES) {
    const at = wallProbe(mesh, params, side, probe.leanMm ?? 0);
    const length = side === 'left' || side === 'right' ? dim.innerD : dim.innerW;
    const hits = Array.from({ length: PROBES * PROBES }, (_, i) => {
      const [p, q] = [((i % PROBES) + 0.413) / PROBES, (Math.floor(i / PROBES) + 0.587) / PROBES];
      return at((u[0] + (u[1] - u[0]) * p) * length, (v[0] + (v[1] - v[0]) * q) * dim.wallHeight);
    });
    const depths = hits.map(({ depth }) => depth);
    if (on.includes(side)) {
      expect(Math.max(...depths), side).toBeGreaterThan(texture.depthMm * 0.85);
      expect(Math.max(...depths), side).toBeLessThan(texture.depthMm + CLOSE_MM);
      expect(Math.min(...depths), side).toBeLessThan(texture.depthMm * 0.5);
    } else {
      expect(Math.max(...depths.map(Math.abs)), side).toBeLessThan(CLOSE_MM);
    }
    expect(Math.min(...hits.map(({ wall }) => wall)), side).toBeGreaterThan(
      WALL_TEXTURE_BACK_MM - CLOSE_MM
    );
    for (const [along, up] of probe.smooth?.[side] ?? []) {
      expect(Math.abs(at(along, up).depth), `${side} ${along} ${up}`).toBeLessThan(CLOSE_MM);
    }
  }
}

function textured(name: string, params: Partial<BinParams>, probe: Probe = {}): ScenarioCase {
  return defineScenario('wall texture', name, {
    params: {
      width: 2,
      depth: 2,
      height: 5,
      wallThickness: 2,
      wallTexture: { pattern: 'diamond' },
      ...params,
    },
    assert: 'structural',
    customAssert: (mesh, full) => {
      assertTexture(mesh, full, probe);
    },
  });
}

const DEFAULTS = DEFAULT_BIN_PARAMS;
const FRONT_CUTOUT: BinParams['walls'] = {
  ...DEFAULTS.walls,
  enabled: true,
  front: { ...DEFAULTS.walls.front, enabled: true, width: 40, depth: 50 },
  back: { ...DEFAULTS.walls.back, enabled: false },
  left: { ...DEFAULTS.walls.left, enabled: false },
  right: { ...DEFAULTS.walls.right, enabled: false },
};

const flare = (profile: 'chamfer' | 'fillet', bandHeight: number): BinParams['overhang'] => {
  const sides = { left: 4, right: 4, front: 4, back: 4 };
  return { ...sides, taper: { enabled: true, profile, bandHeight, ...sides } };
};

export const wallTexture: ScenarioCase[] = [
  textured('diamond', {}),
  textured('ribs', { wallTexture: { pattern: 'ribs' } }),
  textured('fine ribs', { wallTexture: { pattern: 'ribs', scale: 0 } }),
  textured('bold diamond', { wallTexture: { pattern: 'diamond', scale: 1 } }),
  textured('diamond with straight edges', {
    wallTexture: { pattern: 'diamond', straightEdges: true },
  }),
  textured('ribs with straight edges', { wallTexture: { pattern: 'ribs', straightEdges: true } }),
  textured('a thin wall gets less depth', { wallThickness: 1.2 }),
  textured('a wall of 8 mm', { wallThickness: 8 }, { part: { u: [-0.3, 0.3], v: [0.25, 0.75] } }),
  textured(
    'only the walls that are on',
    { wallTexture: { pattern: 'ribs', sides: { ...NONE, left: true, back: true } } },
    { on: ['left', 'back'] }
  ),
  textured('a solid bin', { style: 'solid', base: { ...DEFAULTS.base, solid: true } }),
  textured('walls with divider slots', { style: 'slotted' }),
  textured(
    'keeps clear of a wall cutout',
    { walls: FRONT_CUTOUT },
    { part: { u: [-0.36, 0.36], v: [0.15, 0.32] }, smooth: { front: [[17.5, 25]] } }
  ),
  textured(
    'keeps clear of a wall cutout with straight edges',
    { walls: FRONT_CUTOUT, wallTexture: { pattern: 'diamond', straightEdges: true } },
    { part: { u: [-0.36, 0.36], v: [0.15, 0.32] }, smooth: { front: [[17.5, 25]] } }
  ),
  textured(
    'follows the slope of a low front',
    { depth: 3, height: 7, lowFront: { side: 'front', heightMm: 20, angleDeg: 45 } },
    { part: { u: [-0.36, 0.36], v: [0.06, 0.24] } }
  ),
  textured('leans with a slanted bin', { slant: { side: 'front', angleDeg: 20 } }),
  textured(
    'an uneven overhang',
    { overhang: { left: 4, right: 0, front: 0, back: 2 } },
    { part: { u: [-0.3, 0.3], v: [0.25, 0.75] } }
  ),
  textured(
    'a wall that flares over its whole height',
    { overhang: flare('chamfer', 40) },
    { leanMm: 4, part: { u: [-0.3, 0.3], v: [0.25, 0.75] } }
  ),
  textured(
    'starts above a flare round the foot',
    { overhang: flare('fillet', 8) },
    { part: { u: [-0.3, 0.3], v: [0.45, 0.75] } }
  ),
  textured('a grid with a different depth', { gridUnitMmY: 30 }),
  textured('a half cell', { width: 1.5, depth: 0.5 }),
];
