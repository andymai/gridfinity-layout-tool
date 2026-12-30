/**
 * The low front, probed against its plan. A bounding box and a watertight check
 * both pass on a slope that sits on the wrong wall, so each case measures how
 * high the walls and dividers stand at points along the profile.
 */
import { expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, LowFrontConfig, LowFrontSide } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { lowFrontCorners, lowFrontReachMm, resolveLowFront } from '@/shared/utils/lowFrontPlan';
import type { LowFrontPlan } from '@/shared/utils/lowFrontPlan';
import { defineScenario } from '../__kernel-tests__/scenarioTypes';
import type { ScenarioCase } from '../__kernel-tests__/scenarioTypes';
import { boundingBox, columnCrossings } from '../__kernel-tests__/meshAssertions';
import { deriveDimensions } from '../pipeline/context';

const LIPPED = { ...DEFAULT_BIN_PARAMS.base, stackingLip: true };
const PLAIN_RIM = { ...DEFAULT_BIN_PARAMS.base, stackingLip: false };

const low = (over: Partial<LowFrontConfig> = {}): LowFrontConfig => ({
  side: 'front',
  heightMm: 13,
  angleDeg: 45,
  ...over,
});

const grid = (cols: number, rows: number): BinParams['compartments'] => ({
  ...DEFAULT_BIN_PARAMS.compartments,
  cols,
  rows,
  cells: Array.from({ length: cols * rows }, (_, i) => i),
});

/** Bin-frame XY of the point `d` in from the low outer face and `u` along it. */
function pointAt(
  params: BinParams,
  plan: LowFrontPlan,
  d: number,
  u: number
): readonly [number, number] {
  const { innerOffsetX: ox, innerOffsetY: oy } = deriveDimensions(params, false);
  const inward = plan.spanMm / 2 - d;
  const at: Record<LowFrontSide, readonly [number, number]> = {
    front: [ox + u, oy - inward],
    back: [ox + u, oy + inward],
    left: [ox - inward, oy + u],
    right: [ox + inward, oy + u],
  };
  return at[plan.side];
}

/** Height of the slope over the point `d` in from the low outer face. */
function profileZ(plan: LowFrontPlan, d: number): number {
  const { ledge, knee } = lowFrontCorners(plan);
  if (d <= ledge[0]) return plan.sillZ;
  if (d <= knee[0]) return plan.sillZ + (d - ledge[0]) / plan.stepLean;
  return Math.min(plan.rimZ, plan.stepZ + (d - knee[0]) / plan.slopeLean);
}

/** `u` positions of walls that run away from the low wall: the two side walls, then any dividers. */
function assertProfile(mesh: MeshData, params: BinParams, dividers: readonly number[] = []): void {
  const plan = resolveLowFront(params);
  if (!plan) throw new Error('expected a low front');
  const z0 = deriveDimensions(params, false).baseOffsetZ;
  const topAt = (d: number, u: number): number => {
    const [x, y] = pointAt(params, plan, d, u);
    return Math.max(...columnCrossings(mesh, x, y)) - z0;
  };
  const inWall = plan.widthMm / 2 - params.wallThickness / 2 + 0.013;

  // Beside the window of a label plate, which opens the middle of the front.
  const onSill = params.lowFront?.label ? plan.widthMm / 2 - 2.6 : 1.37;
  expect(topAt(params.wallThickness / 2, onSill)).toBeCloseTo(plan.sillZ, 1);

  const { ledge, knee, rim } = lowFrontCorners(plan);
  const middleOf = (a: number, b: number): number => a + (b - a) * 0.5;
  // Clear of the outer corner and of each rounded bend.
  const probes = [ledge[0] * 0.6, middleOf(knee[0], rim[0])];
  for (const d of probes) {
    for (const u of [-inWall, inWall, ...dividers]) {
      expect(topAt(d, u), `d=${d.toFixed(2)} u=${u.toFixed(2)}`).toBeCloseTo(profileZ(plan, d), 1);
    }
  }
  // Behind the slope the side walls stand up to the rim, minus the lip's own slant.
  const behind = middleOf(rim[0], plan.spanMm);
  for (const u of [-inWall, inWall]) {
    expect(topAt(behind, u)).toBeGreaterThanOrEqual(plan.wallTopZ - 0.05);
  }
  expect(boundingBox(mesh.vertices).maxZ - z0).toBeCloseTo(plan.rimZ, 0);
  // Nothing hangs in the air over the opening.
  const openU = params.compartments.cols === 1 ? 0.37 : params.compartments.thickness + 3.1;
  for (const z of [plan.stepZ, plan.wallTopZ]) {
    const d = lowFrontReachMm(plan, z) * 0.7;
    expect(topAt(d, openU)).toBeLessThanOrEqual(profileZ(plan, d) + 0.1);
  }
}

function lowered(
  name: string,
  params: Partial<BinParams>,
  config: { readonly dividers?: readonly number[]; readonly timeout?: number } = {}
): ScenarioCase {
  return defineScenario('low front', name, {
    params: { width: 2, depth: 3, height: 7, base: LIPPED, lowFront: low(), ...params },
    assert: 'structural',
    ...(config.timeout === undefined ? {} : { timeout: config.timeout }),
    customAssert: (mesh, full) => {
      assertProfile(mesh, full, config.dividers);
    },
  });
}

const PATTERN: BinParams['wallPattern'] = {
  ...DEFAULT_BIN_PARAMS.wallPattern,
  enabled: true,
  pattern: 'honeycomb',
  dividers: true,
};

export const lowFront: ScenarioCase[] = [
  lowered('2x3x7 with a lip', {}),
  lowered('without a lip', { base: PLAIN_RIM }),
  ...(['back', 'left', 'right'] as const).map((side) =>
    lowered(`faces ${side}`, { lowFront: low({ side }) })
  ),
  lowered(
    'lanes and scoops follow the slope',
    {
      width: 3,
      depth: 2,
      compartments: grid(2, 1),
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
    },
    { dividers: [0] }
  ),
  lowered(
    'patterned walls and dividers',
    { compartments: grid(2, 1), wallPattern: PATTERN },
    { dividers: [0] }
  ),
  lowered(
    'a wrapped kumiko lattice',
    { depth: 2, height: 5, wallPattern: { ...PATTERN, pattern: 'asanoha', dividers: false } },
    { timeout: 180_000 }
  ),
  lowered('a shallow half-unit bin gets a steeper slope', {
    width: 1.5,
    depth: 1,
    height: 6,
    lowFront: low({ angleDeg: 30 }),
  }),
  lowered('an uneven overhang', {
    overhang: { enabled: true, left: 6, right: 2, front: 9, back: 0 },
  }),
  lowered('label tabs only where the wall keeps its height', {
    depth: 2,
    height: 6,
    compartments: grid(1, 3),
    label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, edges: 'both' },
  }),
  lowered('a label tab beside a low left wall', {
    lowFront: low({ side: 'left' }),
    label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
  }),
  lowered('a wide label plate in front of two lanes', {
    height: 6,
    compartments: grid(1, 2),
    lowFront: low({ label: { plates: 'wide' } }),
  }),
  lowered('label plates on the cells of a patterned bin', {
    width: 3,
    height: 9,
    lowFront: low({ heightMm: 30, label: { plates: 'cells' } }),
    wallPattern: { ...PATTERN, dividers: false },
  }),
  lowered('a thick wall and the steepest slope', {
    wallThickness: 2.4,
    lowFront: low({ angleDeg: 80, heightMm: 24 }),
  }),
];
