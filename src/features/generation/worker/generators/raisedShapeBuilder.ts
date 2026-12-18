/**
 * Raised shapes: pegs, spines and posts fused onto the floor of a hollow bin.
 *
 * Each shape is built as the pocket tool the cutout builders would cut for it,
 * then mirrored about its mouth. A pocket hangs from its mouth and a post
 * stands on its root, so the mirror turns the pocket's floor round (the scoop
 * radii) into the post's top round, and its entry edge into a flare at the
 * root. The pen tool, polygons, repeats and the pathfinder group ops reach the
 * floor without a second implementation of any of them.
 */

import { clone, cut, fuseAll, intersect, mirror, unwrap, withScope } from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import type { Cutout } from '@/shared/types/bin';
import { isRaisedShapeKind } from '@/shared/types/bin';
import { raisedShapesBuild } from '@/shared/utils/raisedShapes';
import type { FeatureBuilder } from './pipeline/featureBuilder';
import type { PipelineContext } from './pipeline/types';
import { FeatureTag } from './featureTags';
import { buildCacheKey, compactKey, quantize, stableSerialize } from './cacheKeyUtils';
import {
  buildArrayUngroupedCutouts,
  buildGroupedCutouts,
  buildUngroupedCutout,
  clipToInterior,
} from './cutoutBuilder';
import type { InteriorTaper } from './cutoutBuilder';
import { interiorTaperOf } from './interiorTaper';
import { isPartialMask } from '@/shared/utils/cellMask';
import type { CellMask } from '@/shared/utils/cellMask';
import { buildMaskDrawingInset, buildMaskHoleDrawings } from './maskPolygon';

/** How far a post's root sinks into the floor, so the fuse overlaps real volume. */
export const RAISED_ROOT_OVERLAP_MM = 0.2;

export interface RaisedFrame {
  readonly innerW: number;
  readonly innerD: number;
  /** Z of the floor top, in the cavity frame. */
  readonly floorZ: number;
  /** The highest a post may reach: the full-height divider ceiling. */
  readonly ceilingZ: number;
  readonly taper?: InteriorTaper;
  /** A custom footprint: posts are trimmed to its cavity instead of the bounding box. */
  readonly mask?: {
    readonly cellMask: CellMask;
    readonly gridUnitMm: { readonly x: number; readonly y: number };
    readonly wallThickness: number;
  };
}

/**
 * The shapes the generator builds, each as the pocket tool for its post: the
 * height clamped under the ceiling and lengthened by the root overlap, and the
 * pocket-only fields stripped. Clearance would grow a post, lean is not
 * supported yet, and a finger, split, cradle, depth mode or open side describes
 * a cavity.
 */
export function raisedBuildList(
  shapes: readonly Cutout[] | undefined,
  frame: Pick<RaisedFrame, 'floorZ' | 'ceilingZ'>
): Cutout[] {
  const room = frame.ceilingZ - frame.floorZ;
  if (!shapes || room <= 0) return [];
  const out: Cutout[] = [];
  for (const c of shapes) {
    if (c.hidden === true || !isRaisedShapeKind(c.shape)) continue;
    const height = Math.min(c.cutDepth, room);
    if (!(height > 0)) continue;
    const {
      finger: _finger,
      split: _split,
      cradle: _cradle,
      depthMode: _depthMode,
      floorMm: _floorMm,
      openSides: _openSides,
      ...rest
    } = c;
    const flare = c.chamferWidth ?? 0;
    out.push({
      ...rest,
      cutDepth: height + RAISED_ROOT_OVERLAP_MM,
      clearance: 0,
      leanDeg: 0,
      // The root sits below the floor top by the overlap, so the flare starts
      // there too. Widening it by the overlap meets the floor at the width set.
      chamferWidth: flare > 0 ? flare + RAISED_ROOT_OVERLAP_MM : 0,
    });
  }
  return out;
}

function buildPocketTools(
  list: readonly Cutout[],
  surfaceZ: number,
  frame: RaisedFrame
): Shape3D[] {
  const originX = -frame.innerW / 2;
  const originY = -frame.innerD / 2;
  const groups = new Map<string, Cutout[]>();
  const tools: Shape3D[] = [];
  for (const c of list) {
    if (c.groupId !== null) {
      const members = groups.get(c.groupId);
      if (members) members.push(c);
      else groups.set(c.groupId, [c]);
      continue;
    }
    try {
      if (c.array) {
        tools.push(...buildArrayUngroupedCutouts(c, surfaceZ, originX, originY));
        continue;
      }
      const tool = buildUngroupedCutout(c, surfaceZ, originX, originY);
      if (tool) tools.push(tool);
    } catch {
      // One shape that cannot build is dropped; the rest still stand.
    }
  }
  for (const members of groups.values()) {
    try {
      tools.push(...buildGroupedCutouts(members, surfaceZ, originX, originY));
    } catch {
      // As above, per group.
    }
  }
  return tools;
}

/**
 * Every raised shape fused into one solid in the cavity frame, or null when
 * none builds. The caller owns the result.
 */
export function buildRaisedShapes(
  shapes: readonly Cutout[] | undefined,
  frame: RaisedFrame
): Shape3D | null {
  const list = raisedBuildList(shapes, frame);
  if (list.length === 0) return null;
  // The tools hang from `surfaceZ`, which only has to clear the tallest one.
  const surfaceZ = Math.max(...list.map((c) => c.cutDepth)) + 1;
  const rootZ = frame.floorZ - RAISED_ROOT_OVERLAP_MM;
  const tools = buildPocketTools(list, surfaceZ, frame);
  if (tools.length === 0) return null;

  return withScope((scope: DisposalScope): Shape3D | null => {
    for (const t of tools) scope.register(t);
    // The mirror plane sits halfway between the pocket mouth and the root, so
    // the mouth lands on the root and each tool's floor at its post's top.
    const at: [number, number, number] = [0, 0, (surfaceZ + rootZ) / 2];
    const posts = tools.map((t) => scope.register(mirror(t, { normal: [0, 0, 1], at })));
    const fused =
      posts.length === 1 ? posts[0] : scope.register(unwrap(fuseAll(posts as ValidSolid[])));
    // The clip reaches past the tallest top, which the height clamp already
    // holds under the ceiling, so it trims only the footprint and shares no
    // face with a post.
    const bottomZ = rootZ - RAISED_ROOT_OVERLAP_MM;
    const topZ = frame.ceilingZ + RAISED_ROOT_OVERLAP_MM;
    if (frame.mask) return clipToMask(scope, fused, frame.mask, bottomZ, topZ);
    const clipped = clipToInterior(
      [unwrap(clone(fused))],
      frame.innerW,
      frame.innerD,
      topZ,
      undefined,
      frame.taper,
      bottomZ
    );
    return clipped.at(0) ?? null;
  });
}

/**
 * Trim to a custom footprint's cavity, less its enclosed holes. A post may
 * fuse into the wall around a hole, so the holes are cut at their outer
 * surface, not grown by the wall.
 */
function clipToMask(
  scope: DisposalScope,
  solid: Shape3D,
  mask: NonNullable<RaisedFrame['mask']>,
  bottomZ: number,
  topZ: number
): Shape3D | null {
  try {
    const envelope = scope.register(
      buildMaskDrawingInset(mask.cellMask, mask.gridUnitMm, mask.wallThickness)
        .sketchOnPlane('XY', bottomZ)
        .extrude(topZ - bottomZ)
    );
    let result = scope.register(unwrap(intersect(solid as ValidSolid, envelope as ValidSolid)));
    for (const hole of buildMaskHoleDrawings(mask.cellMask, mask.gridUnitMm)) {
      const tool = scope.register(
        hole.sketchOnPlane('XY', bottomZ - 1).extrude(topZ - bottomZ + 2)
      );
      result = scope.register(unwrap(cut(result, tool)));
    }
    return unwrap(clone(result));
  } catch {
    return null;
  }
}

function frameOf(ctx: PipelineContext): RaisedFrame {
  const { dimensions: dim, params } = ctx;
  return {
    innerW: dim.innerW,
    innerD: dim.innerD,
    floorZ: dim.floorThickness,
    ceilingZ: dim.interiorHeight,
    taper: interiorTaperOf(params, dim),
    mask: isPartialMask(params.cellMask)
      ? {
          cellMask: params.cellMask,
          gridUnitMm: { x: dim.gridUnitMmX, y: dim.gridUnitMmY },
          wallThickness: params.wallThickness,
        }
      : undefined,
  };
}

export const raisedShapesFeature: FeatureBuilder = {
  name: 'raisedShapes',
  tag: FeatureTag.BASE,
  target: 'fuse',
  supportsCellMask: true,
  shouldBuild: (ctx) => raisedShapesBuild(ctx.params),
  cacheKey: (ctx) => {
    const frame = frameOf(ctx);
    return compactKey(
      buildCacheKey(
        'v1',
        quantize(frame.innerW),
        quantize(frame.innerD),
        quantize(frame.floorZ),
        quantize(frame.ceilingZ),
        stableSerialize(frame.taper ?? null),
        stableSerialize(frame.mask ?? null),
        stableSerialize(raisedBuildList(ctx.params.raisedShapes, frame))
      )
    );
  },
  build: (ctx) => {
    const solid = buildRaisedShapes(ctx.params.raisedShapes, frameOf(ctx));
    return solid ? [solid] : null;
  },
};
