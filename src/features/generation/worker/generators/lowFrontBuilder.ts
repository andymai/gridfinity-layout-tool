/**
 * The low front's cut: one prism across the bin that takes everything above the
 * profile in `lowFrontPlan`. It runs in the cut pass, after every fuse, so the
 * walls, the lip, the dividers and whatever leans on them end on one slope.
 */

import { clone, draw, rotate, translate, unwrap, withScope } from 'brepjs';
import type { DisposalScope, Shape3D } from 'brepjs';
import { lowFrontCorners, lowFrontTopZ, resolveLowFront } from '@/shared/utils/lowFrontPlan';
import type { LowFrontPlan } from '@/shared/utils/lowFrontPlan';
import type { LowFrontSide } from '@/shared/types/bin';
import { shoulderBlend } from '@/shared/utils/wallCutoutPosition';
import type { FeatureBuilder } from './pipeline/featureBuilder';
import { buildCacheKey, compactKey, stableSerialize } from './cacheKeyUtils';
import { FeatureTag } from './featureTags';
import { CUT_RIM_CLEARANCE } from './generatorConstants';
import { sketch } from './meshUtils';
import type { WallCutoutReach } from './wallCutoutBuilder';

/** How far the prism runs past the bin, so no face of it lies in an outer face. */
const OVERSHOOT_MM = 5;
const LEDGE_RADIUS_MM = 3;
const KNEE_RADIUS_MM = 6;
const RIM_RADIUS_MM = 4;

/** Turns the front, which opens toward -Y, to the plan's side. */
const TURN_DEG: Record<LowFrontSide, number> = { front: 0, right: 90, back: 180, left: -90 };

/**
 * The opening as a solid in the cavity-centred frame, Z above the box bottom.
 * With `growMm` it reaches that far into the walls that stay, for the border a
 * wall pattern keeps along the slope. Caller owns the result.
 */
export function buildLowFrontTool(plan: LowFrontPlan, growMm = 0): Shape3D {
  const { ledge, knee, rim } = lowFrontCorners(plan, growMm);
  const { slopeLean } = plan;
  const y = (d: number): number => d - plan.spanMm / 2;
  const topZ = plan.rimZ + CUT_RIM_CLEARANCE;
  const outsideY = y(-OVERSHOOT_MM);

  const slopeMm = Math.hypot(rim[0] - knee[0], rim[1] - knee[1]);
  const stepMm = Math.hypot(knee[0] - ledge[0], knee[1] - ledge[1]);
  const rimBlend = shoulderBlend(
    y(rim[0]),
    plan.rimZ,
    slopeLean,
    Math.min(RIM_RADIUS_MM, slopeMm * 0.4)
  );
  const ledgeRadius = Math.min(LEDGE_RADIUS_MM, ledge[0] * 0.5, stepMm * 0.4);
  const kneeRadius = Math.min(KNEE_RADIUS_MM, stepMm * 0.8, slopeMm * 0.4);
  const bends = slopeLean - plan.stepLean > 0.05;

  let pen = draw([outsideY, ledge[1]])
    .lineTo([y(ledge[0]), ledge[1]])
    .customCorner(ledgeRadius);
  pen = pen.lineTo([y(knee[0]), knee[1]]);
  if (bends) pen = pen.customCorner(kneeRadius);
  const profile = pen
    .lineTo([rimBlend.side[0], rimBlend.side[1]])
    .threePointsArcTo([rimBlend.rim[0], rimBlend.rim[1]], [rimBlend.mid[0], rimBlend.mid[1]])
    .lineTo([rimBlend.rim[0], topZ])
    .lineTo([outsideY, topZ])
    .close();

  return withScope((scope: DisposalScope) => {
    const length = plan.widthMm + 2 * OVERSHOOT_MM;
    const prism = scope.register(sketch(profile, 'YZ').extrude(length));
    const centred = scope.register(translate(prism, [-length / 2, 0, 0]));
    const turn = TURN_DEG[plan.side];
    const placed =
      turn === 0 ? centred : scope.register(rotate(centred, turn, { axis: [0, 0, 1] }));
    return unwrap(clone(placed));
  });
}

/** Longest stretch of slope that one box of {@link lowFrontReaches} stands for. */
const REACH_STEP_MM = 2;

/**
 * Boxes that together cover the opening, in the frame of {@link buildLowFrontTool},
 * for a feature that must know how high a wall still stands. They follow the slope
 * in short steps: one box as low as the sill would take the height from the whole
 * side wall.
 */
export function lowFrontReaches(plan: LowFrontPlan): WallCutoutReach[] {
  const end = lowFrontCorners(plan).rim[0];
  const starts = [-OVERSHOOT_MM];
  for (let d = plan.ledgeMm; d < end; d += REACH_STEP_MM) starts.push(d);
  const across = plan.widthMm / 2 + OVERSHOOT_MM;
  return starts.map((from, i) => {
    const to = starts[i + 1] ?? end;
    const near = from - plan.spanMm / 2;
    const far = to - plan.spanMm / 2;
    const zMin = lowFrontTopZ(plan, from);
    switch (plan.side) {
      case 'front':
        return { xMin: -across, xMax: across, yMin: near, yMax: far, zMin };
      case 'back':
        return { xMin: -across, xMax: across, yMin: -far, yMax: -near, zMin };
      case 'left':
        return { xMin: near, xMax: far, yMin: -across, yMax: across, zMin };
      case 'right':
        return { xMin: -far, xMax: -near, yMin: -across, yMax: across, zMin };
    }
  });
}

export function lowFrontKey(plan: LowFrontPlan): string {
  return compactKey(buildCacheKey('v1', stableSerialize(plan)));
}

export const lowFrontFeature: FeatureBuilder = {
  name: 'lowFront',
  tag: FeatureTag.LOW_FRONT,
  target: 'cut',
  shouldBuild: (ctx) => resolveLowFront(ctx.params) !== null,
  cacheKey: (ctx) => {
    const plan = resolveLowFront(ctx.params);
    return plan ? lowFrontKey(plan) : 'none';
  },
  build: (ctx) => {
    const plan = resolveLowFront(ctx.params);
    return plan ? [buildLowFrontTool(plan)] : null;
  },
};
