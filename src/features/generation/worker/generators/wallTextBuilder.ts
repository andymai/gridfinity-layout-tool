/**
 * Wall surface text, on either face of each outer wall.
 *
 * Builds engraved/embossed/through-cut glyph solids at the positions computed
 * by `wallTextLayout.ts` (which also drives the wall-pattern clearing behind
 * the same rect — keep both in sync by changing the layout, never the two
 * consumers).
 *
 * Geometry: each wall's text is built flat via `buildTextSolid` (XY frame,
 * glyph run +X, up +Y, sketch plane at Z=0), then stood up against its wall:
 * rotate +90° about X (up → +Z, engrave direction → +Y), yaw about Z so the
 * engrave direction points into the wall, and translate to the face. An inside
 * face looks the way the opposite wall's outside face does, so it takes that
 * wall's yaw. The builders run through the generic feature runner, which
 * applies the overhang interior offset and tags faces `FeatureTag.TEXT`.
 *
 * Registered as TWO builders because a FeatureBuilder has one static boolean
 * target: engrave/through-cut solids join the cut pile, embossed and flat text
 * join the fuse pile. Walls may carry their own style, so both can be active
 * in one generation.
 */

import {
  rotate,
  translate,
  withScope,
  clone,
  unwrap,
  cutAll,
  drawRectangle,
  fuseAll,
  intersect,
} from 'brepjs';
import type { Shape3D, DisposalScope, ValidSolid } from 'brepjs';
import type { BinParams, WallTextFace, WallTextSide } from '@/shared/types/bin';
import { WALL_TEXT_SIDES, resolveWallTextStyle } from '@/shared/types/bin';
import type { FeatureBuilder } from './pipeline/featureBuilder';
import type { PipelineContext } from './pipeline/types';
import { sketch } from '@/features/generation/worker/generators/meshUtils';
import { buildPullTabRecess } from '@/features/generation/worker/generators/pullTabBuilder';
import { FeatureTag } from './featureTags';
import { buildCacheKey, quantize, stableSerialize, compactKey } from './cacheKeyUtils';
import { buildTextSolid, textOpForMode } from './textBuilder';
import { computeWallTextLayouts, wallTextReadingSign } from './wallTextLayout';
import type { WallTextLayout } from './wallTextLayout';

/** Yaw (degrees about +Z) turning a front-facing glyph toward each wall. */
const WALL_YAW: Record<WallTextSide, number> = {
  front: 0,
  back: 180,
  left: -90,
  right: 90,
};

const OPPOSITE_WALL: Record<WallTextSide, WallTextSide> = {
  front: 'back',
  back: 'front',
  left: 'right',
  right: 'left',
};

function wallFaceYaw(side: WallTextSide, face: WallTextFace): number {
  return WALL_YAW[face === 'inside' ? OPPOSITE_WALL[side] : side];
}

function wallFaceTranslation(
  side: WallTextSide,
  face: WallTextFace,
  innerW: number,
  innerD: number,
  wallThickness: number
): [number, number, number] {
  const out = face === 'inside' ? 0 : wallThickness;
  switch (side) {
    case 'front':
      return [0, -(innerD / 2 + out), 0];
    case 'back':
      return [0, innerD / 2 + out, 0];
    case 'left':
      return [-(innerW / 2 + out), 0, 0];
    case 'right':
      return [innerW / 2 + out, 0, 0];
  }
}

function buildOneWallText(
  scope: DisposalScope,
  layout: WallTextLayout,
  innerW: number,
  innerD: number
): Shape3D | null {
  const sign = wallTextReadingSign(layout.side, layout.face);
  const result = buildTextSolid(scope, {
    text: layout.plan.lines.map((line) => line.text).join('\n'),
    style: layout.style,
    // The solver already resolved the placement inside the chosen rect, so the
    // plan travels with it: re-planning here against a different box is how a
    // caption ends up somewhere other than where the pattern was cleared.
    plan: layout.plan,
    availW: layout.availW,
    availD: layout.availD,
    // Reading-frame centre of the chosen rect; local Y becomes world Z after
    // the stand-up rotation, so the vertical centre rides through centerY.
    centerX: sign * layout.rectCenterU,
    centerY: layout.rectCenterZ,
    topZ: 0,
    depth: layout.depth,
    hostThickness: layout.hostThickness,
  });
  return result && standOnWall(scope, result.solid, layout, innerW, innerD);
}

function standOnWall(
  scope: DisposalScope,
  shape: Shape3D,
  layout: WallTextLayout,
  innerW: number,
  innerD: number
): Shape3D {
  const stood = scope.register(rotate(shape, 90, { axis: [1, 0, 0] }));
  const yaw = wallFaceYaw(layout.side, layout.face);
  const faced = yaw === 0 ? stood : scope.register(rotate(stood, yaw, { axis: [0, 0, 1] }));
  return scope.register(
    translate(
      faced,
      wallFaceTranslation(layout.side, layout.face, innerW, innerD, layout.hostThickness)
    )
  );
}

const OUTWARD: Record<WallTextSide, readonly [number, number]> = {
  front: [0, -1],
  back: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

const TOOL_CLEARANCE_MM = 0.1;

function engraveAcrossRecess(
  scope: DisposalScope,
  layout: WallTextLayout,
  ctx: PipelineContext
): Shape3D | null {
  const { innerW, innerD } = ctx.dimensions;
  const { side, face, depth, recessMm } = layout;
  const glyphs = buildOneWallText(
    scope,
    { ...layout, depth: recessMm + depth + TOOL_CLEARANCE_MM },
    innerW,
    innerD
  );
  const recess = buildPullTabRecess(ctx, face === 'outside');
  if (!recess) return glyphs;
  scope.register(recess);
  if (!glyphs) return null;

  const [outX, outY] = OUTWARD[side];
  const into = face === 'inside' ? depth : -depth;
  const belowRecess = scope.register(translate(recess, [outX * into, outY * into, 0]));
  const band = scope.register(
    sketch(
      drawRectangle(layout.textW + 2, layout.textH + 2).translate(
        wallTextReadingSign(side, face) * layout.centerU,
        layout.centerZ
      ),
      'XY',
      -depth
    ).extrude(depth + 1)
  );
  const belowFace = standOnWall(scope, band, layout, innerW, innerD);
  const reach = scope.register(
    unwrap(fuseAll([belowFace as ValidSolid, belowRecess as ValidSolid]))
  );
  return scope.register(unwrap(intersect(glyphs as ValidSolid, reach)));
}

function buildWallTextShapes(ctx: PipelineContext, wantFuse: boolean): readonly Shape3D[] | null {
  const { params, dimensions: dim } = ctx;
  const layouts = computeWallTextLayouts(params, dim).filter(
    (l) => (textOpForMode(l.mode) === 'fuse') === wantFuse
  );
  if (layouts.length === 0) return null;

  return withScope((scope: DisposalScope) => {
    const shapes = layouts
      .map((layout) =>
        layout.mode === 'engrave' && layout.recessMm > 0
          ? engraveAcrossRecess(scope, layout, ctx)
          : buildOneWallText(scope, layout, dim.innerW, dim.innerD)
      )
      .filter((shape) => shape !== null);
    if (shapes.length === 0) return null;

    // The feature pipeline applies only the FIRST shape a builder returns and
    // disposes the rest, so one solid per wall would engrave just one of them.
    // The per-wall solids are disjoint, so fusing them is equivalent to applying
    // each in turn.
    const combined =
      shapes.length === 1 ? shapes[0] : scope.register(unwrap(fuseAll(shapes as ValidSolid[])));
    return [unwrap(clone(combined))];
  });
}

export function raisedTextOverRecess(ctx: PipelineContext): WallTextLayout[] {
  return computeWallTextLayouts(ctx.params, ctx.dimensions).filter(
    (layout) => layout.recessMm > 0 && textOpForMode(layout.mode) === 'fuse'
  );
}

export function keepWallUnderText(
  ctx: PipelineContext,
  recess: Shape3D | null,
  face: WallTextFace
): Shape3D | null {
  const layouts = raisedTextOverRecess(ctx).filter((layout) => layout.face === face);
  if (!recess || layouts.length === 0) return recess;
  const { innerW, innerD } = ctx.dimensions;
  return withScope((scope: DisposalScope) => {
    scope.register(recess);
    const wall = layouts.flatMap((layout) => {
      const style = { ...layout.style, mode: 'engrave' as const, cutProfile: 'straight' as const };
      const depth = layout.recessMm;
      return buildOneWallText(scope, { ...layout, style, depth }, innerW, innerD) ?? [];
    });
    return unwrap(cutAll(recess as ValidSolid, wall as ValidSolid[]));
  });
}

function hasAnyWallText(params: BinParams): boolean {
  const walls = params.surfaceText?.walls;
  if (!walls) return false;
  return Object.values(walls).some((t) => typeof t === 'string' && t.trim() !== '');
}

/**
 * Whether any wall resolves to a fused mode. Per wall, not per design: a wall
 * may carry its own style override, so asking the shared style would send an
 * embossed wall to the cut builder and lose it.
 */
function hasWallTextMode(params: BinParams, wantFuse: boolean): boolean {
  const walls = params.surfaceText?.walls;
  if (!walls) return false;
  return WALL_TEXT_SIDES.some((side) => {
    if ((walls[side]?.trim() ?? '') === '') return false;
    const mode = resolveWallTextStyle(params.textDefaults, params.surfaceText, side).mode;
    return (textOpForMode(mode) === 'fuse') === wantFuse;
  });
}

/**
 * An inside caption's placement depends on most of the interior (dividers,
 * shelves, rails, lid parts, scoops), so the key carries the solved placement
 * rather than a list of inputs that would drift from it. Empty for a design
 * with no inside text, which keeps every earlier key unchanged.
 */
function insidePlacementKey(ctx: PipelineContext): string[] {
  if (!ctx.params.surfaceText?.wallFaces) return [];
  return [
    stableSerialize(
      computeWallTextLayouts(ctx.params, ctx.dimensions)
        .filter((l) => l.face === 'inside')
        .map((l) => [
          l.side,
          quantize(l.rectCenterU),
          quantize(l.rectCenterZ),
          quantize(l.availW),
          quantize(l.availD),
          quantize(l.plan.fontSize),
        ])
    ),
  ];
}

function wallTextCacheKey(ctx: PipelineContext): string {
  const { params, dimensions: dim } = ctx;
  // Placement depends on the wall obstacles (cutouts, handles, label back-wall
  // rule) and the band geometry, so all of it feeds the key. Correctness over
  // hit-rate: text edits are rare relative to their build cost.
  return compactKey(
    buildCacheKey(
      'v3',
      dim.shellKey,
      stableSerialize(params.surfaceText ?? {}),
      stableSerialize(params.textDefaults),
      stableSerialize(params.walls),
      stableSerialize(params.handles),
      params.label.enabled,
      params.style,
      quantize(dim.innerW),
      quantize(dim.innerD),
      quantize(dim.wallHeight),
      quantize(params.wallThickness),
      dim.hasLip,
      ...(params.pullTab?.enabled ? [stableSerialize(params.pullTab)] : []),
      ...insidePlacementKey(ctx)
    )
  );
}

export const wallTextCutFeature: FeatureBuilder = {
  name: 'wallTextCut',
  tag: FeatureTag.TEXT,
  target: 'cut',
  shouldBuild: (ctx) => hasAnyWallText(ctx.params) && hasWallTextMode(ctx.params, false),
  cacheKey: wallTextCacheKey,
  build: (ctx) => buildWallTextShapes(ctx, false),
};

export const wallTextEmbossFeature: FeatureBuilder = {
  name: 'wallTextEmboss',
  tag: FeatureTag.TEXT,
  target: 'fuse',
  shouldBuild: (ctx) => hasAnyWallText(ctx.params) && hasWallTextMode(ctx.params, true),
  cacheKey: wallTextCacheKey,
  build: (ctx) => buildWallTextShapes(ctx, true),
};
