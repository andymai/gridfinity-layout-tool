/**
 * Compartment divider wall builder for Gridfinity bins.
 *
 * Generates internal walls between compartments based on the compartment grid.
 * Walls appear at boundaries between cells with different compartment IDs.
 */

import { box, withScope, clone, unwrap, fuseAll, cut } from 'brepjs';
import type { Shape3D, ValidSolid, DisposalScope } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
// Pure grid helpers, kept in the compartment-grid util so the main thread can
// reach them too — the lid's click rails notch around the same runs
// and cannot import this module, which pulls in brepjs.
import { buildOverrideLookup, findPairAwareRuns, overrideKey } from '@/shared/types/bin';

export { buildOverrideLookup, findPairAwareRuns, overrideKey };
import { buildCacheKey, compactKey, quantize, stableSerialize } from './cacheKeyUtils';
import { dividersFit } from '@/shared/utils/compartmentGrid';
import { dividersRiseIntoLip } from '@/shared/utils/compartmentCavities';
import { dividerFootDrift } from '@/shared/utils/dividerOverrides';
import { dividerJogs, dividerRuns } from '@/shared/utils/dividerRuns';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { isAbortError } from './utils/abort';
import {
  buildSpanningDividerClipTools,
  planSpanningDividerClips,
  spanningDividerClipsKey,
} from './labelTabBuilder';
import type { SpanningDividerClip } from './labelTabBuilder';

// Re-export for backwards compatibility with existing imports
export { fuseAllOrNull } from './utils/shapeOps';
export { buildCompartmentCavityDrawings } from './compartmentCavities';
import { buildTiltedWallSegment } from './compartmentDividerSegments';
export { interiorDividerSegments, findWallSegments } from './compartmentDividerSegments';
export type { InteriorDividerSegment } from './compartmentDividerSegments';

/**
 * Cache-key segment for the per-compartment cavity layout. Shared by the
 * shell-cache (in context) and the per-box cavity cache (in shellStage) so
 * both invalidate together when overrides change.
 */
export function buildCompartmentsCacheKey(params: BinParams): string {
  return compactKey(
    buildCacheKey(
      'comp',
      params.compartments.cols,
      params.compartments.rows,
      quantize(params.compartments.thickness),
      params.compartments.cells.join(','),
      stableSerialize(params.compartments.dividerOverrides ?? []),
      // Cavity corner rounding depends on wallThickness.
      quantize(params.wallThickness)
    )
  );
}

/** Build a positioned wall segment solid. */
function buildWallSegment(w: number, d: number, height: number, x: number, y: number): Shape3D {
  return box(w, d, height, { at: [x, y, height / 2] });
}

/**
 * Build compartment divider walls inside the bin.
 *
 * Uses the compartment grid to derive wall segments: walls appear at
 * boundaries between cells with different compartment IDs. This supports
 * non-uniform compartment layouts (merged cells have no wall between them).
 *
 * Positioned from Z=0 (floor) to Z=wallHeight.
 */
export function buildCompartmentWalls(
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  spanningClips: readonly SpanningDividerClip[] = []
): Shape3D | null {
  const { cols, rows, cells } = params.compartments;

  // Single compartment = no walls needed
  if (cols <= 1 && rows <= 1) return null;
  if (new Set(cells).size <= 1) return null;

  return withScope((scope: DisposalScope): Shape3D | null => {
    const fused = buildCompartmentWallsInScope(scope, params, innerW, innerD, wallHeight);
    if (!fused) return null;
    const clipped = clipUnderSpanningTabs(scope, fused, spanningClips, wallHeight);
    return clipped ? unwrap(clone(clipped)) : null;
  });
}

/**
 * Drop the divider tops that a wall-to-wall label shelf passes over,
 * so the span reads as one unbroken surface instead of being sliced by
 * dividers standing proud of it.
 *
 * A failed cut returns the unclipped walls: a divider poking through the shelf
 * is cosmetically wrong, a missing divider set is a broken bin.
 */
function clipUnderSpanningTabs(
  scope: DisposalScope,
  walls: Shape3D,
  clips: readonly SpanningDividerClip[],
  wallHeight: number
): Shape3D | null {
  if (clips.length === 0) return walls;
  const tools = buildSpanningDividerClipTools(clips, wallHeight + 1).map((t) => scope.register(t));
  if (tools.length === 0) return walls;
  let result = walls;
  for (const tool of tools) {
    try {
      result = scope.register(unwrap(cut(result as ValidSolid, tool as ValidSolid)));
    } catch (e: unknown) {
      if (isAbortError(e)) throw e;
      return walls;
    }
  }
  return result;
}

function buildCompartmentWallsInScope(
  scope: DisposalScope,
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number
): Shape3D | null {
  const { thickness } = params.compartments;
  if (!dividersFit(params.compartments, innerW, innerD)) return null;

  const runs = dividerRuns(params.compartments, innerW, innerD);
  const wallSegments: Shape3D[] = [];
  for (const run of runs) {
    const { axis, line, from, to, offsetStart, offsetEnd, rakeDeg } = run;
    const alongX = axis === 'x';
    if (offsetStart === 0 && offsetEnd === 0 && rakeDeg === 0) {
      const [w, d, x, y] = alongX
        ? [to - from, thickness, (from + to) / 2, line]
        : [thickness, to - from, line, (from + to) / 2];
      wallSegments.push(scope.register(buildWallSegment(w, d, wallHeight, x, y)));
      continue;
    }
    const start = line + offsetStart;
    const end = line + offsetEnd;
    const drift = dividerFootDrift(run, wallHeight);
    const tilted = buildTiltedWallSegment(scope, {
      startX: alongX ? from : start,
      startY: alongX ? start : from,
      endX: alongX ? to : end,
      endY: alongX ? end : to,
      driftX: alongX ? 0 : drift,
      driftY: alongX ? drift : 0,
      thickness,
      height: wallHeight,
      binInnerW: innerW,
      binInnerD: innerD,
    });
    if (tilted) wallSegments.push(tilted);
  }

  // A moved wall still meets the walls at its ends. Each jog reaches half a
  // wall into the pieces it joins, so the corners close.
  for (const jog of dividerJogs(params.compartments, innerW, innerD, runs)) {
    const alongY = jog.x0 === jog.x1;
    const len = Math.abs(alongY ? jog.y1 - jog.y0 : jog.x1 - jog.x0) + thickness;
    wallSegments.push(
      scope.register(
        buildWallSegment(
          alongY ? thickness : len,
          alongY ? len : thickness,
          wallHeight,
          (jog.x0 + jog.x1) / 2,
          (jog.y0 + jog.y1) / 2
        )
      )
    );
  }

  if (wallSegments.length === 0) return null;
  if (wallSegments.length === 1) return wallSegments[0];
  return scope.register(unwrap(fuseAll(wallSegments as ValidSolid[])));
}

// --- FeatureBuilder protocol ---

import type { FeatureBuilder } from './pipeline/featureBuilder';
import { FeatureTag } from './featureTags';

/**
 * Spanning-shelf clips that actually reach this bin's dividers.
 *
 * A divider shortened below the shelf underside (an explicit
 * `compartments.dividerHeight`) already ends under the span, so its clip cuts
 * nothing. Filtering here rather than at the cut keeps the cache key honest —
 * otherwise identical geometry would key differently and miss the cache.
 */
function spanClipsThatBite(ctx: {
  params: BinParams;
  dimensions: { innerW: number; innerD: number; interiorHeight: number };
}): SpanningDividerClip[] {
  const { params, dimensions: dim } = ctx;
  const dividerHeight = resolveCompartmentDividerHeight(
    params.compartments.dividerHeight,
    dim.interiorHeight,
    dividersRiseIntoLip(params, dim)
  );
  return planSpanningDividerClips(
    params,
    dim.innerW,
    dim.innerD,
    dim.interiorHeight,
    params.wallThickness
  ).filter((clip) => clip.zMin < dividerHeight);
}

export const compartmentWallsFeature: FeatureBuilder = {
  name: 'compartmentWalls',
  tag: FeatureTag.DIVIDER,
  target: 'fuse',
  // Skip when walls are already in the shell (multi-cavity cut path,).
  shouldBuild: (ctx) => !ctx.dimensions.isSlotted && !ctx.dimensions.compartmentsBakedIntoShell,
  cacheKey: (ctx) => {
    const { dimensions: dim, params } = ctx;
    return compactKey(
      buildCacheKey(
        // `v4`: a moved divider gets jog walls that join it to the walls at its ends.
        'v4',
        dim.shellKey,
        quantize(dim.innerW),
        quantize(dim.innerD),
        quantize(dim.interiorHeight),
        params.compartments.cols,
        params.compartments.rows,
        quantize(params.compartments.thickness),
        params.compartments.cells.join(','),
        stableSerialize(params.compartments.dividerOverrides ?? []),
        quantize(
          resolveCompartmentDividerHeight(
            params.compartments.dividerHeight,
            dim.interiorHeight,
            dividersRiseIntoLip(params, dim)
          )
        ),
        spanningDividerClipsKey(spanClipsThatBite(ctx))
      )
    );
  },
  build: (ctx) => {
    const { params, dimensions: dim } = ctx;
    const result = buildCompartmentWalls(
      params,
      dim.innerW,
      dim.innerD,
      resolveCompartmentDividerHeight(
        params.compartments.dividerHeight,
        dim.interiorHeight,
        dividersRiseIntoLip(params, dim)
      ),
      spanClipsThatBite(ctx)
    );
    return result ? [result] : null;
  },
};
