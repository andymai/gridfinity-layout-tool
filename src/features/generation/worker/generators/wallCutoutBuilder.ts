/**
 * Wall cutout builder for Gridfinity bins.
 *
 * Generates cutouts in outer walls and interior divider walls with support
 * for u-shape, scoop (semicircle), and funnel (tapered U) profiles.
 */

import { draw, translate, rotate, clone, unwrap, withScope, fuseAll } from 'brepjs';
import type { Shape3D, Drawing, DisposalScope, ValidSolid } from 'brepjs';
import type { BinParams, WallCutoutShape } from '@/shared/types/bin';
import { sketch } from './meshUtils';
import { CUT_RIM_CLEARANCE } from './generatorConstants';
import { interiorDividerSegments } from './compartmentBuilder';
import { outerCutterHalfDepth } from '@/features/generation/worker/generators/wallCutterReach';
import { isPartialMask } from '@/shared/utils/cellMask';
import { pathWallClearance } from './wallCutoutPathClearance';
import {
  cutoutFrame,
  interiorDividerTopZ,
  planDividerPathCuts,
  planOuterCutoutTools,
  wallCutoutPathsActive,
  type CutoutFrame,
  type DividerPathCut,
  type WallCutoutTool,
} from './wallCutoutPaths';
import { buildDividerPathCutsInScope } from './wallCutoutPathBuilder';
import {
  buildCornerCut,
  planCornerCuts,
  type CornerCut,
} from '@/features/generation/worker/generators/wallCutoutCornerCuts';
import { openCutoutCorners } from '@/shared/utils/wallCutoutCorners';
import {
  MIN_CUTOUT_CORNER_RADIUS,
  UNBOUNDED_SLACK,
  computeCutoutCenter,
  cornerSlackFor,
  cutoutSide,
  resolveCutoutCornerRadii,
  resolveCutoutDrop,
  resolveCutoutSpan,
  safeCutoutCornerRadii,
  shoulderBlend,
  wallCutterDepthMm,
  type CornerSlack,
  type CutoutCornerRadii,
  type ShoulderBlend,
} from '@/shared/utils/wallCutoutPosition';

// Re-exported for consumers that were importing them from this module
export {
  computeCutoutCenter,
  autoCornerRadius,
  cornerSlackFor,
} from '@/shared/utils/wallCutoutPosition';
export type { CornerSlack } from '@/shared/utils/wallCutoutPosition';
export { interiorDividerTopZ } from './wallCutoutPaths';

/**
 * Build a 2D cutout profile (Drawing) for the given shape.
 *
 * The profile is centered at the origin in 2D space (X = horizontal, Y = vertical).
 * Total height includes overshoot above the wall top.
 *
 * @param cutoutShape - Shape style
 * @param cutWidth - Horizontal span of the cutout in mm
 * @param userCutHeight - User-visible height (depth from wall top) in mm
 * @param overshoot - Height above the wall top: the collar and lip the cut
 *   passes through, plus `CUT_RIM_CLEARANCE`
 * @param cornerSlack - Wall left standing at each end of the span
 * @param radii - Resolved corner radii; omit for square shoulders + auto fillet
 * @param collarHeight - The part of `overshoot` that is collar
 */
export function buildCutoutProfile(
  cutoutShape: WallCutoutShape,
  cutWidth: number,
  userCutHeight: number,
  overshoot: number,
  cornerSlack: CornerSlack = UNBOUNDED_SLACK,
  radii: CutoutCornerRadii = resolveCutoutCornerRadii(undefined, undefined, cutWidth),
  collarHeight = 0
): Drawing {
  const totalHeight = userCutHeight + overshoot;
  const topY = totalHeight / 2;
  const bottomY = -totalHeight / 2;
  // Highest material the cut passes through: the lip's top face when there is
  // one, the wall's otherwise. The round-over is tangent to this plane, which
  // is what makes the shoulder read as one continuous curve rather than a
  // rounded wall with a square lip perched on it.
  const rimY = topY - CUT_RIM_CLEARANCE;
  const safe = safeCutoutCornerRadii(
    radii,
    cutWidth,
    userCutHeight,
    overshoot - CUT_RIM_CLEARANCE,
    cornerSlack
  );

  switch (cutoutShape) {
    case 'scoop': {
      // Semicircle arc clamped by available height (floor boundary).
      // When cutWidth/2 > chord depth, the arc becomes a shallow circular
      // segment instead of a full semicircle.
      const hw = cutWidth / 2;
      const topR = Math.max(safe.topLeft, safe.topRight);
      // The chord is one horizontal line, so it drops by the DEEPER of the two
      // round-overs and the shallower end keeps a short straight run down to
      // it. With no round-over this is `topY - overshoot`, the arc's original
      // seat at the wall body's top face. The drop is taken from the rim a
      // collarless bin has, so a collar lengthens the sides, not the floor.
      const chordY = Math.min(topY - overshoot, rimY - collarHeight - topR);
      const sagitta = Math.min(hw, chordY - bottomY);
      const right = blendOrSquare(hw, rimY, 0, safe.topRight);
      const left = blendOrSquare(hw, rimY, 0, safe.topLeft);
      // Where the cut's own side starts on each end: under the round-over when
      // there is one, at the profile's top edge when there is not.
      const sideTop = (blend: ShoulderBlend | null): number => blend?.side[1] ?? topY;

      let pen = draw([-(left?.rim[0] ?? hw), topY]).lineTo([right?.rim[0] ?? hw, topY]);
      pen = penTopFlare(pen, right, 1);
      if (chordY < sideTop(right) - 1e-6) pen = pen.lineTo([hw, chordY]);
      pen = pen.sagittaArc(-cutWidth, 0, sagitta);
      if (chordY < sideTop(left) - 1e-6) pen = pen.lineTo([-hw, sideTop(left)]);
      return penTopFlare(pen, left, -1).close();
    }

    case 'u-shape':
    case 'funnel': {
      // U-shape and funnel are the same pen — a straight-sided u-shape is the
      // degenerate funnel with no taper.
      const topHW = cutWidth / 2;
      const side = cutoutSide(cutoutShape, cutWidth, rimY - bottomY, topY - rimY);
      const bottomHW = side.bottomHalfWidth;
      const right = blendOrSquare(side.halfWidthAtRim, rimY, side.lean, safe.topRight);
      const left = blendOrSquare(side.halfWidthAtRim, rimY, side.lean, safe.topLeft);

      let pen = draw([-(left?.rim[0] ?? topHW), topY]).lineTo([right?.rim[0] ?? topHW, topY]);
      pen = penTopFlare(pen, right, 1);
      pen = pen.lineTo([bottomHW, bottomY]);
      if (safe.bottomRight > MIN_CUTOUT_CORNER_RADIUS) pen = pen.customCorner(safe.bottomRight);
      pen = pen.lineTo([-bottomHW, bottomY]);
      if (safe.bottomLeft > MIN_CUTOUT_CORNER_RADIUS) pen = pen.customCorner(safe.bottomLeft);
      if (left) pen = pen.lineTo([-left.side[0], left.side[1]]);
      return penTopFlare(pen, left, -1).close();
    }
  }
}

function blendOrSquare(
  sideAtRim: number,
  rimY: number,
  lean: number,
  radius: number
): ShoulderBlend | null {
  return radius > MIN_CUTOUT_CORNER_RADIUS ? shoulderBlend(sideAtRim, rimY, lean, radius) : null;
}

/**
 * Draw one end of the top round-over: from the rim plane, outboard of the cut,
 * down to where the cut's own side resumes.
 *
 * Written as an explicit arc rather than `customCorner`, which fillets two
 * drawn curves and would need the rim run to be LONGER than the blend's reach
 * to have something left to trim. Sized exactly it silently declines to fillet
 * (`removeCorner` returns the curves untouched); sized longer it leaves a
 * horizontal face lying in the material's own top plane, which is a coincident
 * face for the boolean to trip over. Neither failure is loud.
 *
 * `dir` is +1 for the right end of the span and -1 for the left; on the left
 * the pen is travelling the other way round the profile, so the arc runs from
 * the cut side back out to the rim.
 */
function penTopFlare(
  pen: ReturnType<typeof draw>,
  blend: ShoulderBlend | null,
  dir: 1 | -1
): ReturnType<typeof draw> {
  if (!blend) return pen;
  const at = ([x, y]: readonly [number, number]): [number, number] => [dir * x, y];
  return dir === 1
    ? pen.lineTo(at(blend.rim)).threePointsArcTo(at(blend.side), at(blend.mid))
    : pen.threePointsArcTo(at(blend.rim), at(blend.mid));
}

/**
 * Internal: build a cutout solid, registering every intermediate in `scope`.
 *
 * Each brepjs transform (extrude, translate, rotate) allocates a new WASM
 * handle while the previous shape becomes garbage. Without scope tracking
 * those intermediates leak across regenerations and eventually exhaust the
 * WASM heap, surfacing as `RuntimeError: memory access out of bounds` on
 * long bins (1×10 with wall cutouts was the reported repro).
 */
function buildSingleCutoutInScope(
  scope: DisposalScope,
  cutoutShape: WallCutoutShape,
  cutWidth: number,
  userCutHeight: number,
  overshoot: number,
  extrudeDepth: number,
  wallHeight: number,
  position: { x: number; y: number; rotateZ: number },
  cornerSlack: CornerSlack,
  radii?: CutoutCornerRadii,
  collarHeight = 0
): Shape3D {
  const profile = buildCutoutProfile(
    cutoutShape,
    cutWidth,
    userCutHeight,
    overshoot,
    cornerSlack,
    radii,
    collarHeight
  );

  // Sketch on XZ plane: X = horizontal span, Z = vertical height.
  // Extrusion goes along -Y (through the wall).
  let shape = scope.register(sketch(profile, 'XZ').extrude(extrudeDepth));

  // Center extrusion around Y=0 so the cut straddles the wall face.
  shape = scope.register(translate(shape, [0, extrudeDepth / 2, 0]));

  if (position.rotateZ !== 0) {
    shape = scope.register(rotate(shape, position.rotateZ, { axis: [0, 0, 1] }));
  }

  // Position: bottom of visible cutout at (wallHeight - userCutHeight),
  // shape center is offset upward by overshoot/2 from the visual center
  const cutZ = wallHeight - userCutHeight / 2 + overshoot / 2;
  return scope.register(translate(shape, [position.x, position.y, cutZ]));
}

/**
 * Build a single cutout solid from a 2D profile, extruded and positioned.
 *
 * Caller owns the returned shape and must dispose it via `.delete()` (or
 * register it with their own DisposalScope). All intermediate WASM handles
 * allocated during construction are disposed internally before returning.
 *
 * @returns Positioned Shape3D ready for boolean subtraction
 */
export function buildSingleCutout(
  cutoutShape: WallCutoutShape,
  cutWidth: number,
  userCutHeight: number,
  overshoot: number,
  extrudeDepth: number,
  wallHeight: number,
  position: { x: number; y: number; rotateZ: number },
  cornerSlack: CornerSlack = UNBOUNDED_SLACK,
  radii?: CutoutCornerRadii,
  collarHeight = 0
): Shape3D {
  return withScope((scope: DisposalScope) => {
    const tracked = buildSingleCutoutInScope(
      scope,
      cutoutShape,
      cutWidth,
      userCutHeight,
      overshoot,
      extrudeDepth,
      wallHeight,
      position,
      cornerSlack,
      radii,
      collarHeight
    );
    // Clone so the scope-owned original can be safely disposed while the
    // caller receives a fresh, independently-owned handle.
    return unwrap(clone(tracked));
  });
}

/**
 * Build wall cutout cuts for all enabled sides and interior divider walls.
 *
 * Supports multiple cutout shapes: u-shape (rectangular notch with rounded corners),
 * scoop (semicircle), and funnel (tapered U with wider top, narrower bottom).
 */
export function buildWallCutoutCuts(
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  collarHeight: number,
  hasLip: boolean,
  dividerTopZ: number,
  /** Extra reach either side of the wall, for trimming what stands in front of it. */
  depthPadding = 0,
  /** See {@link CutoutFrame.dividersBaked}. */
  dividersBaked = false
): Shape3D | null {
  if (!params.walls.enabled) return null;

  return withScope((scope: DisposalScope): Shape3D | null => {
    const result = buildWallCutoutCutsInScope(scope, params, {
      innerW,
      innerD,
      wallHeight,
      collarHeight,
      hasLip,
      dividerTopZ,
      dividersBaked,
      depthPadding,
    });
    // The fused/returned shape is registered in `scope` (directly or via
    // fuseAllOrNull's single-element passthrough). Clone it so the original
    // can be safely disposed when the scope exits, while the caller receives
    // a fresh, independently-owned handle.
    return result ? unwrap(clone(result)) : null;
  });
}

/** A single interior-divider cutout window, resolved in bin-centered mm. */
export interface InteriorDividerCutout {
  /** Cut span along the divider's length. */
  readonly cutW: number;
  /** Cut depth, measured down from the divider's own top. */
  readonly cutH: number;
  readonly x: number;
  readonly y: number;
  /** In-plane rotation (deg) so the window lies in the (possibly tilted) wall. */
  readonly rotateZ: number;
  /** Divider material left standing at each end of the window. */
  readonly cornerSlack: CornerSlack;
  /** Corner radii resolved from `walls.interior` and the wall-level defaults. */
  readonly radii: CutoutCornerRadii;
}

/**
 * Resolve the interior-divider cutout windows for a bin.
 *
 * Crucially, this honours `dividerOverrides` (tilted dividers): each window is
 * translated to the tilted segment's midpoint and rotated to lie IN the wall.
 * Without this the cutout is carved at the original grid line while the wall is
 * tilted, so it slices the divider at a slant. Pure + exported so the geometry
 * can be asserted without a WASM build.
 */
export function computeInteriorDividerCutouts(
  params: BinParams,
  innerW: number,
  innerD: number,
  dividerTopZ: number,
  wallHeight: number
): InteriorDividerCutout[] {
  const cfg = params.walls.interior;
  if (!cfg.enabled || isPartialMask(params.cellMask)) return [];
  // An outer opening carries through the dividers instead, along its path.
  if (wallCutoutPathsActive(params, { innerW, innerD, wallHeight })) return [];

  // The divider standing above the cavity floor, which is thicker than the wall
  // on a spec base. Measured against the wall, a cut at 100% carries on past
  // the divider and slots the floor.
  const dividerH = dividerTopZ - resolveBinFloorMm(params);
  const out: InteriorDividerCutout[] = [];
  for (const seg of interiorDividerSegments(params, innerW, innerD, dividerTopZ)) {
    // `seg.x/y` is the wall's TOP edge. A leaning divider is a non-vertical
    // plane, so a feature placed against that line lands in open air lower
    // down; stand down until the placement can express the plane.
    if (seg.leanDeg !== 0) continue;
    // Width and alignment are measured ALONG the wall, so use the true wall
    // length (`wallLen`), which exceeds the axis-projected `segLen` on tilted
    // dividers.
    const cutW = resolveCutoutSpan(cfg, seg.wallLen);
    const cutH = resolveCutoutDrop(cfg, dividerH);
    if (cutW < 0.1 || cutH < 0.1) continue;
    // Honour alignment + offset like outer walls. The cutout's span axis points
    // along the (possibly tilted) divider, so project the along-wall centre
    // offset onto the segment direction (cos/sin of its in-plane rotation).
    const centerOffset = computeCutoutCenter(
      seg.wallLen,
      cutW,
      params.wallThickness,
      cfg.alignment,
      cfg.offset
    );
    const rad = (seg.rotateZ * Math.PI) / 180;
    out.push({
      cutW,
      cutH,
      x: seg.x + centerOffset * Math.cos(rad),
      y: seg.y + centerOffset * Math.sin(rad),
      rotateZ: seg.rotateZ,
      cornerSlack: cornerSlackFor(seg.wallLen, cutW, centerOffset),
      radii: resolveCutoutCornerRadii(params.walls, cfg, cutW),
    });
  }
  return out;
}

interface SizedCutoutTool extends WallCutoutTool {
  readonly halfDepth: number;
}

function planWallCutoutTools(
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  collarHeight: number,
  hasLip: boolean,
  dividerTopZ: number
): { tools: SizedCutoutTool[]; corners: readonly CornerCut[] } {
  const dividers = isPartialMask(params.cellMask)
    ? []
    : interiorDividerSegments(params, innerW, innerD, dividerTopZ);
  const outerTools = planOuterCutoutTools(
    params,
    innerW,
    innerD,
    wallHeight,
    collarHeight,
    hasLip
  ).map((tool) => ({
    ...tool,
    halfDepth: outerCutterHalfDepth(params, hasLip, tool.position, dividers),
  }));
  const plan = planCornerCuts(params, { innerW, innerD, wallHeight }, outerTools);
  const tools: SizedCutoutTool[] = [...plan.tools];

  // Interior divider walls — skip entirely on polygon bins, since
  // compartmentWallsFeature is filtered out for custom shapes and the
  // corresponding divider walls won't exist. Cutting where there's no
  // material would be wasted boolean work (and risks carving the shell
  // if a cut crosses it). Placement honours tilted dividers (dividerOverrides)
  // so the window lands ON the angled wall instead of slicing it at a slant.
  for (const c of computeInteriorDividerCutouts(params, innerW, innerD, dividerTopZ, wallHeight)) {
    tools.push({
      cutWidth: c.cutW,
      cutHeight: c.cutH,
      // A divider carries no stacking lip, so its own top face IS the rim the
      // shoulder round-over is tangent to. Given the wall's rim instead, the
      // blend runs its whole radius through the air above the divider and
      // reaches it — if at all — as a sliver hundredths of a millimetre wide.
      overshoot: CUT_RIM_CLEARANCE,
      topZ: dividerTopZ,
      position: { x: c.x, y: c.y, rotateZ: c.rotateZ },
      cornerSlack: c.cornerSlack,
      radii: c.radii,
      collarHeight: 0,
      halfDepth: wallCutterDepthMm(params, hasLip) / 2,
    });
  }
  return { tools, corners: plan.corners };
}

function buildWallCutoutCutsInScope(
  scope: DisposalScope,
  params: BinParams,
  frame: CutoutFrame
): Shape3D | null {
  const { innerW, innerD, wallHeight, collarHeight, hasLip, dividerTopZ, depthPadding } = frame;
  const { tools, corners } = planWallCutoutTools(
    params,
    innerW,
    innerD,
    wallHeight,
    collarHeight,
    hasLip,
    dividerTopZ
  );
  const cutShapes = tools.map((tool) =>
    buildSingleCutoutInScope(
      scope,
      params.walls.shape,
      tool.cutWidth,
      tool.cutHeight,
      tool.overshoot,
      2 * (tool.halfDepth + depthPadding),
      tool.topZ,
      tool.position,
      tool.cornerSlack,
      tool.radii,
      tool.collarHeight
    )
  );
  const pathCuts = buildDividerPathCutsInScope(scope, params, frame, (tool, depth, position) =>
    buildSingleCutoutInScope(
      scope,
      params.walls.shape,
      tool.cutWidth,
      tool.cutHeight,
      tool.overshoot,
      depth,
      tool.topZ,
      position,
      tool.cornerSlack,
      tool.radii,
      tool.collarHeight
    )
  );
  cutShapes.push(
    ...corners.map((corner) => buildCornerCut(scope, corner, depthPadding)),
    ...pathCuts
  );

  // Inline fuse so the fused intermediate is registered in `scope` — the
  // shared fuseAllOrNull allocates a new WASM handle that would otherwise
  // escape the scope and leak.
  if (cutShapes.length === 0) return null;
  if (cutShapes.length === 1) return cutShapes[0]; // already scope-registered
  // Path cuts overlap where dividers cross and share their floor plane. Left
  // split, every piece of that plane lands on the divider tops as a seam.
  const opts = pathCuts.length > 0 || corners.length > 0 ? { simplify: true } : undefined;
  return scope.register(unwrap(fuseAll(cutShapes as ValidSolid[], opts)));
}

/** Where one cutter can remove material, in the cavity frame: everything above `zMin`. */
export interface WallCutoutReach {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly zMin: number;
}

/**
 * The box around each cutter `buildWallCutoutCuts` builds for the same inputs,
 * so a feature can tell whether a cut reaches it without a boolean.
 */
export function wallCutoutReaches(
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  collarHeight: number,
  hasLip: boolean,
  dividerTopZ: number,
  depthPadding = 0,
  /** See {@link CutoutFrame.dividersBaked}. */
  dividersBaked = false
): WallCutoutReach[] {
  if (!params.walls.enabled) return [];
  const paths = planDividerPathCuts(params, {
    innerW,
    innerD,
    wallHeight,
    collarHeight,
    hasLip,
    dividerTopZ,
    dividersBaked,
    depthPadding,
  }).map(pathCutReach);
  const { tools, corners } = planWallCutoutTools(
    params,
    innerW,
    innerD,
    wallHeight,
    collarHeight,
    hasLip,
    dividerTopZ
  );
  const walls = tools.map((tool) => {
    const safe = safeCutoutCornerRadii(
      tool.radii,
      tool.cutWidth,
      tool.cutHeight,
      tool.overshoot - CUT_RIM_CLEARANCE,
      tool.cornerSlack
    );
    // A top round-over flares the opening past the span by at most its radius.
    const along = tool.cutWidth / 2 + Math.max(safe.topLeft, safe.topRight);
    const across = tool.halfDepth + depthPadding;
    const rad = (tool.position.rotateZ * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const halfX = along * cos + across * sin;
    const halfY = along * sin + across * cos;
    return {
      xMin: tool.position.x - halfX,
      xMax: tool.position.x + halfX,
      yMin: tool.position.y - halfY,
      yMax: tool.position.y + halfY,
      zMin: tool.topZ - tool.cutHeight,
    };
  });
  const cornerReaches = corners.map((c) => ({
    xMin: c.x - c.halfX - depthPadding,
    xMax: c.x + c.halfX + depthPadding,
    yMin: c.y - c.halfY - depthPadding,
    yMax: c.y + c.halfY + depthPadding,
    zMin: c.zMin,
  }));
  return [...walls, ...cornerReaches, ...paths];
}

/** The box around one path cut, its divider's lean included. */
function pathCutReach(cut: DividerPathCut): WallCutoutReach {
  const { segment: seg } = cut;
  const rad = (seg.rotateZ * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const u of [cut.uMin, cut.uMax]) {
    for (const v of [cut.vMin, cut.vMax]) {
      xs.push(seg.x + u * cos - v * sin);
      ys.push(seg.y + u * sin + v * cos);
    }
  }
  const driftX = Math.abs(seg.footX - seg.x);
  const driftY = Math.abs(seg.footY - seg.y);
  return {
    xMin: Math.min(...xs) - driftX,
    xMax: Math.max(...xs) + driftX,
    yMin: Math.min(...ys) - driftY,
    yMax: Math.max(...ys) + driftY,
    zMin: cut.zMin,
  };
}

// --- FeatureBuilder protocol ---

import type { FeatureBuilder } from './pipeline/featureBuilder';
import { FeatureTag } from './featureTags';
import { buildCacheKey, quantize, stableSerialize, compactKey } from './cacheKeyUtils';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';

export const wallCutoutsFeature: FeatureBuilder = {
  name: 'wallCutoutCuts',
  tag: FeatureTag.WALL_CUTOUT,
  target: 'cut',
  supportsCellMask: true,
  shouldBuild: (ctx) => ctx.params.walls.enabled,
  cacheKey: (ctx) => {
    const { dimensions: dim, params } = ctx;
    // cellMask presence + shape affect the polygon-edge resolution, so
    // include the mask hash (via context's derived maskKey) to prevent
    // rect-bin cache bleed into polygon bins with identical wall config.
    const frame = cutoutFrame(params, dim);
    const { dividerTopZ } = frame;
    // Keyed on the solved paths rather than their inputs: label tabs, raised
    // floors, the lip and the fillet all move them, and no list stays complete.
    const pathKey = wallCutoutPathsActive(params, frame)
      ? stableSerialize([planDividerPathCuts(params, frame), pathWallClearance(params, frame)])
      : 'none';
    return compactKey(
      buildCacheKey(
        'v3',
        dim.shellKey,
        stableSerialize(params.walls),
        quantize(dim.innerW),
        quantize(dim.innerD),
        quantize(dim.wallHeight),
        quantize(dim.collarHeight),
        dim.hasLip,
        params.compartments.cols,
        params.compartments.rows,
        params.compartments.cells.join(','),
        quantize(params.compartments.thickness),
        // Tilted dividers move interior cutouts off the grid line; omitting this
        // would reuse the stale grid-aligned cut.
        stableSerialize(params.compartments.dividerOverrides ?? []),
        quantize(dividerTopZ),
        stableSerialize(openCutoutCorners(params, dim)),
        pathKey
      )
    );
  },
  build: (ctx) => {
    const result = buildWallCutoutCuts(
      ctx.params,
      ctx.dimensions.innerW,
      ctx.dimensions.innerD,
      ctx.dimensions.wallHeight,
      ctx.dimensions.collarHeight,
      ctx.dimensions.hasLip,
      interiorDividerTopZ(ctx.params, ctx.dimensions),
      0,
      ctx.dimensions.compartmentsBakedIntoShell
    );
    return result ? [result] : null;
  },
};
