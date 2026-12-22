/**
 * Insert cavity builder for Gridfinity bins.
 *
 * Generates insert cuts (circular, rounded-rect, slot, rectangle)
 * that are boolean-subtracted from the bin interior.
 */

import { isNestingBase } from '@/shared/types/bin';
import {
  drawRoundedRectangle,
  drawRectangle,
  drawCircle,
  unwrap,
  fuseAll,
  translate,
  withScope,
  clone,
} from 'brepjs';
import type { Shape3D, ValidSolid, Drawing, DisposalScope } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import { rectStraddlesTiltedDivider } from '@/shared/types/bin';
import { insertFootprint } from '@/shared/utils/insertPlacement';
import { clipToInterior, roundedInterior } from './interiorClip';
import { interiorTaperOf } from './interiorTaper';
import type { InteriorTaper } from './interiorTaper';
import { sketch } from './meshUtils';
/**
 * Build the 2D insert profile (Drawing) for a given insert shape.
 * All profiles are centered at the origin.
 */
function makeInsertProfile(
  shape: string,
  width: number,
  depth: number,
  cornerRadius: number
): Drawing {
  switch (shape) {
    case 'circle':
    case 'hexagon':
      // Hexagon approximated with circle (polygon support TBD)
      return drawCircle(width / 2);
    case 'rounded-rect': {
      const maxR = Math.min(width, depth) / 2 - 0.01;
      return drawRoundedRectangle(width, depth, Math.min(cornerRadius, maxR));
    }
    case 'slot':
      return drawRoundedRectangle(width, depth, Math.min(width, depth) / 2);
    case 'rectangle':
    default:
      return drawRectangle(width, depth);
  }
}
/** Build insert cavity cuts, in the frame centered on the interior. */
export function buildInsertCuts(
  params: BinParams,
  innerW: number,
  innerD: number,
  taper: InteriorTaper | undefined
): Shape3D | null {
  if (params.inserts.length === 0) return null;
  const hasTiltedDividers = (params.compartments.dividerOverrides?.length ?? 0) > 0;

  return withScope((scope: DisposalScope): Shape3D | null => {
    const insertShapes: Shape3D[] = [];

    for (const insert of params.inserts) {
      // Guard: skip inserts with degenerate dimensions that would crash WASM
      if (insert.cutDepth <= 0 || insert.width <= 0 || insert.depth <= 0) continue;

      const box = insertFootprint(insert, innerW, innerD);
      // A pocket across a tilted divider would punch through its wedge into the
      // next compartment, so it is left out. The check over-rejects, which only
      // leaves an insert out.
      if (
        hasTiltedDividers &&
        rectStraddlesTiltedDivider(params.compartments, innerW, innerD, box)
      ) {
        continue;
      }

      const profile = makeInsertProfile(insert.shape, box.width, box.depth, insert.cornerRadius);
      const solid = scope.register(sketch(profile, 'XY').extrude(insert.cutDepth));
      const center: [number, number, number] = [box.x + box.width / 2, box.y + box.depth / 2, 0];
      insertShapes.push(scope.register(translate(solid, center)));
    }

    if (insertShapes.length === 0) return null;
    const fused =
      insertShapes.length === 1
        ? insertShapes[0]
        : scope.register(unwrap(fuseAll(insertShapes as ValidSolid[])));
    // The clip reaches past the pockets, so it shares no face with them. Under a leaning wall it ends
    // at the shell's top: a loft section at any other height stands off the wall's chords.
    const deepest = Math.max(...params.inserts.map((insert) => insert.cutDepth));
    const top = Math.max(deepest + 1, taper?.wallHeight ?? 0);
    const interior = roundedInterior(innerW, innerD, params.wallThickness, taper);
    return clipToInterior([unwrap(clone(fused))], interior, top, undefined, -1).at(0) ?? null;
  });
}

// --- FeatureBuilder protocol ---

import type { FeatureBuilder } from './pipeline/featureBuilder';
import { FeatureTag } from './featureTags';
import { buildCacheKey, stableSerialize, compactKey } from './cacheKeyUtils';

export const insertCutsFeature: FeatureBuilder = {
  name: 'insertCuts',
  tag: FeatureTag.INSERT,
  target: 'cut',
  // Inserts cut recesses into the interior floor; a lightweight floor is a thin
  // shell over a hollow base, so the cut would punch through. Mutually exclusive
  // in the UI; suppress here too for any legacy design carrying both.
  shouldBuild: (ctx) =>
    !isNestingBase(ctx.params.base) && ctx.params.inserts.length > 0 && !ctx.dimensions.lightweight,
  cacheKey: (ctx) =>
    compactKey(
      buildCacheKey(
        // `v2`: insert-vs-tilted-divider skip means dividerOverrides
        // affects which inserts render. Cache namespace bumped.
        'v2',
        ctx.dimensions.shellKey,
        stableSerialize(ctx.params.inserts),
        stableSerialize(ctx.params.compartments.dividerOverrides ?? [])
      )
    ),
  build: (ctx) => {
    const { innerW, innerD } = ctx.dimensions;
    const taper = interiorTaperOf(ctx.params, ctx.dimensions);
    const result = buildInsertCuts(ctx.params, innerW, innerD, taper);
    return result ? [result] : null;
  },
};
