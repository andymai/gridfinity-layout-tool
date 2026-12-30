/**
 * The label holder in a low front: a block behind the low wall, and the slots
 * that the plates drop into. The block runs from side wall to side wall, so no
 * gap beside it catches small parts, and it goes past the top of the low wall
 * for the low front's own cut to trim.
 */

import { clone, draw, drawRoundedRectangle, intersect, unwrap, withScope } from 'brepjs';
import type { DisposalScope, Shape3D } from 'brepjs';
import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import type { LowFrontLabelBlock, LowFrontLabelPlan } from '@/shared/utils/lowFrontLabelPlan';
import type { BinParams, LowFrontSide } from '@/shared/types/bin';
import type { FeatureBuilder } from './pipeline/featureBuilder';
import type { BinDimensions } from './pipeline/types';
import { buildCacheKey, compactKey, quantize, stableSerialize } from './cacheKeyUtils';
import { FeatureTag } from './featureTags';
import { BOX_CORNER_RADIUS } from './generatorTypes';
import { sketch } from './meshUtils';
import { buildLabelSlotCuts, placeOnWall } from './wallLabelSlotBuilder';

/** Growth (mm) of the block into the walls it welds to. */
const WELD_MM = 0.2;
/** Height (mm) that the low front's cut takes off the block. */
const TRIM_MM = 1;

function buildBlock(
  scope: DisposalScope,
  { depthMm, topZ, innerZ, wallZ }: LowFrontLabelBlock,
  side: LowFrontSide,
  params: BinParams,
  { innerW, innerD }: BinDimensions
): Shape3D {
  const top = topZ + TRIM_MM;
  const section = draw([-WELD_MM, wallZ])
    .lineTo([0, wallZ])
    .lineTo([depthMm, innerZ])
    .lineTo([depthMm, top])
    .lineTo([-WELD_MM, top])
    .close();
  const length = (side === 'front' || side === 'back' ? innerW : innerD) + 2 * WELD_MM;
  const bar = scope.register(sketch(section, 'YZ', -length / 2).extrude(length));
  const placed = placeOnWall(scope, bar, side, innerW, innerD);
  // A square end would come out through the bin's rounded corner.
  const radius = Math.max(BOX_CORNER_RADIUS - params.wallThickness, 0) + WELD_MM;
  const bottom = wallZ - TRIM_MM;
  const interior = scope.register(
    sketch(
      drawRoundedRectangle(innerW + 2 * WELD_MM, innerD + 2 * WELD_MM, radius),
      'XY',
      bottom
    ).extrude(top + TRIM_MM - bottom)
  );
  return scope.register(unwrap(intersect(placed, interior)));
}

function labelKey(tag: string, params: BinParams, dim: BinDimensions): string {
  const { joint, block } = planLowFrontLabel(params);
  return compactKey(
    buildCacheKey(
      tag,
      stableSerialize({ joint, block }),
      quantize(params.wallThickness),
      quantize(dim.innerW),
      quantize(dim.innerD),
      dim.hasLip
    )
  );
}

function builtOnce(
  build: (scope: DisposalScope, plan: LowFrontLabelPlan) => Shape3D | null,
  params: BinParams
): Shape3D[] | null {
  const plan = planLowFrontLabel(params);
  const solid = withScope((scope: DisposalScope) => {
    const built = build(scope, plan);
    return built ? unwrap(clone(built)) : null;
  });
  return solid ? [solid] : null;
}

const hasLabel = (ctx: { params: BinParams }): boolean =>
  planLowFrontLabel(ctx.params).joint !== null;

export const lowFrontLabelBlockFeature: FeatureBuilder = {
  name: 'lowFrontLabelBlock',
  tag: FeatureTag.LOW_FRONT,
  target: 'fuse',
  shouldBuild: hasLabel,
  cacheKey: ({ params, dimensions }) => labelKey('lfl-block-v1', params, dimensions),
  build: ({ params, dimensions }) =>
    builtOnce(
      (scope, { block, joint }) =>
        block && joint ? buildBlock(scope, block, joint.slots[0].side, params, dimensions) : null,
      params
    ),
};

export const lowFrontLabelCutsFeature: FeatureBuilder = {
  name: 'lowFrontLabelCuts',
  tag: FeatureTag.LOW_FRONT,
  target: 'cut',
  shouldBuild: hasLabel,
  cacheKey: ({ params, dimensions }) => labelKey('lfl-cut-v1', params, dimensions),
  build: ({ params, dimensions }) =>
    builtOnce(
      (scope, { joint }) => (joint ? buildLabelSlotCuts(scope, joint, params, dimensions) : null),
      params
    ),
};
