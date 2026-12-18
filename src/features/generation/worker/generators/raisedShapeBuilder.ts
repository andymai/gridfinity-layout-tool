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

import {
  box,
  clone,
  cut,
  fuseAll,
  getBounds,
  getSolids,
  intersect,
  mirror,
  unwrap,
  withScope,
} from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import type { Cutout } from '@/shared/types/bin';
import { isRaisedShapeKind } from '@/shared/types/bin';
import { raisedShapesBuild } from '@/shared/utils/raisedShapes';
import { entryChamferWidth } from '@/shared/utils/cutoutFit';
import type { BinParams } from '@/shared/types/bin';
import { resolveFloorRaises } from './floorRaisePlan';
import { floorRaiseFeature } from './floorRaiseBuilder';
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

/** The thickness of the slice that measures a post's body. */
const BODY_SLICE_MM = 0.1;

const EDGE_EPS_MM = 1e-3;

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
  /** Raised compartment floors, absent when no compartment is raised. */
  readonly floorRaises?: FloorRaiseGrid;
}

/** Each compartment cell's floor raise, on the cavity-centred frame. */
export interface FloorRaiseGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cellW: number;
  readonly cellD: number;
  readonly originX: number;
  readonly originY: number;
  /** Raise (mm) of each cell, row by row from the front left; 0 for none. */
  readonly raise: readonly number[];
  /** Half a divider: a box that reaches no further into a cell stands on the divider. */
  readonly slack: number;
}

interface Box2D {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

export function floorRaiseGrid(
  params: BinParams,
  innerW: number,
  innerD: number,
  floorZ: number,
  ceilingZ: number
): FloorRaiseGrid | undefined {
  const raises = resolveFloorRaises(params, floorZ, ceilingZ);
  if (raises.size === 0) return undefined;
  const { cols, rows, cells, thickness } = params.compartments;
  return {
    cols,
    rows,
    cellW: innerW / cols,
    cellD: innerD / rows,
    originX: -innerW / 2,
    originY: -innerD / 2,
    raise: cells.map((id) => raises.get(id) ?? 0),
    slack: thickness / 2,
  };
}

function cellSpan(min: number, max: number, size: number, count: number, slack: number): number[] {
  const clamp = (i: number): number => Math.min(count - 1, Math.max(0, i));
  // A box that ends on a cell's edge does not stand over that cell. The kernel's
  // bounds carry a tolerance, so the edge test allows a micrometre.
  let first = clamp(Math.floor((min + slack + EDGE_EPS_MM) / size));
  let last = clamp(Math.ceil((max - slack - EDGE_EPS_MM) / size) - 1);
  // A box no wider than a divider, on a cell edge.
  if (last < first) first = last = clamp(Math.floor((min + max) / 2 / size));
  const out: number[] = [];
  for (let i = first; i <= last; i++) out.push(i);
  return out;
}

/**
 * The raises of the cells a box in the cavity-centred frame stands over,
 * reduced by `pick`: the lowest floor is the one a root must reach.
 */
export function raiseUnder(
  grid: FloorRaiseGrid | undefined,
  box: Box2D,
  pick: (a: number, b: number) => number
): number {
  if (!grid) return 0;
  const cols = cellSpan(
    box.xMin - grid.originX,
    box.xMax - grid.originX,
    grid.cellW,
    grid.cols,
    grid.slack
  );
  const rows = cellSpan(
    box.yMin - grid.originY,
    box.yMax - grid.originY,
    grid.cellD,
    grid.rows,
    grid.slack
  );
  let out: number | undefined;
  for (const row of rows) {
    for (const col of cols) {
      const raise = grid.raise[row * grid.cols + col] ?? 0;
      out = out === undefined ? raise : pick(out, raise);
    }
  }
  return out ?? 0;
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

/** The shapes that build together: an ungrouped shape with its copies, or a group. */
function buildUnits(list: readonly Cutout[]): Cutout[][] {
  const units: Cutout[][] = [];
  const groups = new Map<string, Cutout[]>();
  for (const c of list) {
    if (c.groupId === null) {
      units.push([c]);
      continue;
    }
    const members = groups.get(c.groupId);
    if (members) {
      members.push(c);
      continue;
    }
    const fresh = [c];
    groups.set(c.groupId, fresh);
    units.push(fresh);
  }
  return units;
}

function buildUnitTools(unit: Cutout[], surfaceZ: number, frame: RaisedFrame): Shape3D[] {
  const originX = -frame.innerW / 2;
  const originY = -frame.innerD / 2;
  const first = unit.at(0);
  if (!first) return [];
  try {
    if (first.groupId !== null) return buildGroupedCutouts(unit, surfaceZ, originX, originY);
    if (first.array) return buildArrayUngroupedCutouts(first, surfaceZ, originX, originY);
    const tool = buildUngroupedCutout(first, surfaceZ, originX, originY);
    return tool ? [tool] : [];
  } catch {
    // A shape or group that cannot build is dropped; the rest still stand.
    return [];
  }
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
  const room = frame.ceilingZ - frame.floorZ;
  const grid = frame.floorRaises;

  return withScope((scope: DisposalScope): Shape3D | null => {
    const build = (unit: Cutout[]): Shape3D[] =>
      buildUnitTools(unit, surfaceZ, frame).map((t) => scope.register(t));
    // The mirror plane sits halfway between the pocket mouth and the root, so
    // the mouth lands on the root and each tool's floor at its post's top.
    const stand = (t: Shape3D, root: number): Shape3D => {
      const at: [number, number, number] = [0, 0, (surfaceZ + root) / 2];
      return scope.register(mirror(t, { normal: [0, 0, 1], at }));
    };
    const posts: Shape3D[] = [];
    for (const unit of buildUnits(list)) {
      const tools = build(unit);
      if (!grid) {
        posts.push(...tools.map((t) => stand(t, rootZ)));
        continue;
      }
      // A group builds one tool, which can hold separate solids. Each solid
      // stands on the lowest compartment floor under its body, so a root that
      // spans a divider reaches the lower floor and fuses into the higher slab.
      // The flare is left out: where it reaches over a divider, it fuses there.
      const floorsOf = (built: Cutout[], solids: Shape3D[]): number[] => {
        // A flare is as deep as it is wide, and its clamp leaves a straight
        // wall below it. Past each member's flare, deepest first: a solid that
        // ends above a sibling's deeper flare slices empty there.
        const sliceZs = [...new Set(built.map(entryChamferWidth))]
          .sort((a, b) => b - a)
          .map((flare) => surfaceZ - flare - BODY_SLICE_MM);
        return solids.map((solid) => {
          const bounds = getBounds(solid);
          const lowest = raiseUnder(grid, bounds, Math.min);
          if (lowest === raiseUnder(grid, bounds, Math.max)) return lowest;
          return raiseUnder(grid, bodyBounds(scope, solid, bounds, sliceZs), Math.min);
        });
      };
      let built = unit;
      let solids = tools.flatMap((t) => getSolids(t));
      let floors = floorsOf(built, solids);
      // The height cap comes from the solids, not the shapes: a boolean can
      // leave a piece on a floor that no single shape's bounds show. All the
      // members and copies of a unit share the cap, so a subtract stays level.
      // A lower cap can cut a subtract through and split a piece onto a higher
      // floor, so it repeats; the cap only falls, once for each floor at most.
      for (let pass = 0; pass <= grid.raise.length; pass++) {
        const limit = room - Math.max(0, ...floors) + RAISED_ROOT_OVERLAP_MM;
        if (!built.some((c) => c.cutDepth > limit + 1e-6)) break;
        if (limit <= RAISED_ROOT_OVERLAP_MM) {
          solids = [];
          break;
        }
        built = built.map((c) => ({ ...c, cutDepth: Math.min(c.cutDepth, limit) }));
        solids = build(built).flatMap((t) => getSolids(t));
        floors = floorsOf(built, solids);
      }
      posts.push(...solids.map((solid, i) => stand(solid, rootZ + (floors[i] ?? 0))));
    }
    if (posts.length === 0) return null;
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
 * The bounds of a solid's body: a thin slice past the flare, in the tool frame.
 * A subtract's cut faces have no flare, so no one inset of the solid's own
 * bounds finds the body on every side.
 */
function bodyBounds(
  scope: DisposalScope,
  solid: Shape3D,
  bounds: Box2D,
  sliceZs: readonly number[]
): Box2D {
  for (const z of sliceZs) {
    try {
      const slab = scope.register(
        box(bounds.xMax - bounds.xMin + 1, bounds.yMax - bounds.yMin + 1, BODY_SLICE_MM, {
          at: [(bounds.xMin + bounds.xMax) / 2, (bounds.yMin + bounds.yMax) / 2, z],
        })
      );
      const slice = scope.register(unwrap(intersect(solid as ValidSolid, slab)));
      const b = getBounds(slice);
      if (b.xMax > b.xMin && b.yMax > b.yMin) return b;
    } catch {
      // Try the next slice.
    }
  }
  // The whole solid's bounds hold the lowest floor a root can always reach.
  return bounds;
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

/** As `featuresStage` decides, so a post never stands on a slab that is not built. */
function slabsBuild(ctx: PipelineContext): boolean {
  if (isPartialMask(ctx.params.cellMask) && floorRaiseFeature.supportsCellMask !== true) {
    return false;
  }
  return floorRaiseFeature.shouldBuild(ctx);
}

function frameOf(ctx: PipelineContext): RaisedFrame {
  const { dimensions: dim, params } = ctx;
  return {
    floorRaises: slabsBuild(ctx)
      ? floorRaiseGrid(params, dim.innerW, dim.innerD, dim.floorThickness, dim.interiorHeight)
      : undefined,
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
        stableSerialize(frame.floorRaises ?? null),
        stableSerialize(raisedBuildList(ctx.params.raisedShapes, frame))
      )
    );
  },
  build: (ctx) => {
    const solid = buildRaisedShapes(ctx.params.raisedShapes, frameOf(ctx));
    return solid ? [solid] : null;
  },
};
