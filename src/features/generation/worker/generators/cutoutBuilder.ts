/**
 * Cutout cavity builder for solid-mode Gridfinity bins.
 *
 * Generates cutout shapes (rectangle, circle, path) that are boolean-subtracted
 * from the solid fill surface. Supports grouped cutouts with adaptive scoop fillets
 * and ungrouped cutouts with individual fillets.
 */

/* oxlint-disable max-lines -- Cohesive cutout geometry builder; the boolean grouping, adaptive
   scoop fillets, and path/shape construction share local helpers and geometry invariants.
   Splitting these print-critical paths for a soft line-count limit risks regressions; kept
   together deliberately. */

import {
  draw,
  drawRoundedRectangle,
  box,
  cylinder,
  unwrap,
  translate,
  fillet,
  intersect,
  cut,
  rotate,
  edgeFinder,
  getBounds,
  isOk,
  curveLength,
  clone,
  withScope,
  composeTransforms,
  transformCopy,
  setShapeOrigin,
  getFaceOrigins,
  fuse,
  isValid,
  getSolids,
} from 'brepjs';
import type { TransformOp, Bounds3D } from 'brepjs';
import type { Shape3D, ValidSolid, Edge, Dimension, DisposalScope, Drawing, Sketch } from 'brepjs';
import type {
  BinParams,
  Cutout,
  CutoutArrayConfig,
  CutoutEntryProfile,
  PathPoint,
  GroupOp,
  TextMode,
} from '@/shared/types/bin';
import { DEFAULT_KNIFE_SPEC } from '@/shared/types/bin';
import {
  effectiveOpenSides,
  openSideChannelOutline,
  openSideChannelRun,
  openSideChannels,
} from '@/shared/utils/cutoutOpenSides';
import type { OpenSideChannel } from '@/shared/utils/cutoutOpenSides';
import { buildCradlePrism, buildCradleRun } from './cutoutCradleTool';
import { buildLeanedEntryTool } from './cutoutLeanedEntry';
import type { LeanedEntrySections } from './cutoutLeanedEntry';
import { polylineContour, roundedRectContour, trapezoidContour } from './cutoutEntryContour';
import type { OutlinePiece } from '@/shared/utils/sweptOutline';
import { LIP_HEIGHT, CUT_RIM_CLEARANCE, COPLANAR_MARGIN } from './generatorConstants';
import { isCutoutEngraveMode } from '@/shared/utils/cutoutLabelSocketPlan';
import {
  DEFAULT_GROUP_OP,
  DEFAULT_POLYGON_SIDES,
  isCradle,
  resolveCutoutLeanDeg,
} from '@/shared/types/bin';
import {
  regularPolygonPoints,
  slotCornerRadius,
  clampPolygonSides,
} from '@/shared/utils/cutoutPolygon';
import { trapezoidBox, trapezoidCorners, trapezoidOutline } from '@/shared/utils/cutoutTrapezoid';
import type { TrapezoidCorner, TrapezoidSource } from '@/shared/utils/cutoutTrapezoid';
import { expandCutoutArray, labelledInstances } from '@/shared/utils/cutoutArray';
import {
  cutToolDepth,
  groupCopyOffsets,
  hasCutSize,
  planCutoutCuts,
} from '@/shared/utils/cutoutCutPlan';
import { pointInPolyline } from '@/shared/utils/drawerOutlineGeometry';
import {
  cutoutLabelPlacement,
  expandBandToInterior,
  fitLabelRoom,
  hasExplicitLabelSize,
  withCenteredTextPlacement,
} from '@/shared/utils/cutoutLabel';
import { combineGroupSolids } from './cutoutGroupOps';
import {
  resolveScoop,
  maxOwnerAxisRadius,
  classifyAxisRadius,
  type ResolvedScoop,
} from '@/shared/utils/cutoutScoopHelpers';
import { sketch } from './meshUtils';
import { buildTextSolid, flatTextPrismDepth } from './textBuilder';
import { resolveTextStyle, ZERO_TEXT_OFFSET } from '@/shared/types/bin';
import {
  pathCutoutCut,
  pathCutoutOutline,
  pathCutoutSections,
  pathHoleCuts,
} from '@/shared/utils/pathCutoutOutline';
import type { PathCutoutSections } from '@/shared/utils/pathCutoutOutline';
import type { Pt } from '@/shared/utils/polygonOffset';
import {
  clearedProfile,
  cutoutEntryProfile,
  entryChamferWidth,
  entryEdgeStations,
  MIN_LOFTED_CHAMFER,
} from '@/shared/utils/cutoutFit';
import { planNestedOpenings } from '@/shared/utils/nestedCutoutOpenings';
import {
  cutoutDepthFrame,
  cutterDepth,
  isThroughCut,
  pocketFloorMm,
} from '@/shared/utils/cutoutDepth';
import { effectiveSplit, onSideB, shallowerDepth } from '@/shared/utils/cutoutSplit';
import { buildSplitTool, splitSidePrism } from './cutoutSplitTool';
import type { FloorTrim, NestedOpening, SunkMouth } from '@/shared/utils/nestedCutoutOpenings';
import { buildTaperedInnerEnvelope } from './taperedOuter';
import type { ResolvedTaper } from './overhang';
import { FeatureTag } from './featureTags';
import {
  enumerateCutoutColorUnits,
  cutoutUnitKey,
  cutoutColorTag,
} from '@/shared/generation/cutoutColorUnits';
/** Axis-aligned bounding box in XY. */
export interface AABB {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}
/**
 * Build a rotation-safe AABB for a positioned cutout member.
 * Uses the member's diagonal as a safe half-extent to account for any rotation.
 */
function computeRotationSafeAABB(cx: number, cy: number, width: number, depth: number): AABB {
  const diag = Math.sqrt(width ** 2 + depth ** 2) / 2;
  return { minX: cx - diag, minY: cy - diag, maxX: cx + diag, maxY: cy + diag };
}

/**
 * Vertex count for the polygonal circle/ellipse approximation.
 *
 * brepjs's `drawEllipse` yields a single periodic edge with no vertices. That
 * breaks two kernel ops: extruding it produces an invalid (non-solid) prism,
 * and `loftWith({ ruled: true })` has nothing to rule between. In both cases the
 * resulting shape is dropped by the downstream boolean, so the cut silently
 * no-ops while the bin stays valid. A fine polygon gives explicit vertices the
 * extrude and ruled loft both need (the same reason polygon/slot/rectangle cut
 * fine); 64 sides is visually smooth at print scale.
 */
const ELLIPSE_SEGMENTS = 64;

function ellipsePoints(rx: number, ry: number): { x: number; y: number }[] {
  return Array.from({ length: ELLIPSE_SEGMENTS }, (_, i) => {
    const a = (i / ELLIPSE_SEGMENTS) * Math.PI * 2;
    return { x: rx * Math.cos(a), y: ry * Math.sin(a) };
  });
}

/** Closed fine-polygon approximation of an ellipse (semi-axes rx, ry), centered at origin. */
function ellipsePolygonDrawing(rx: number, ry: number): Drawing {
  return pathWire(ellipsePoints(rx, ry));
}

/**
 * 2D outline for a parametric cutout shape, centered at origin. Used by the
 * chamfer loft. Paths are not parametric and are handled separately.
 */
function cutoutProfileDrawing(p: {
  readonly shape: string;
  readonly w: number;
  readonly d: number;
  readonly cornerRadius: number;
  readonly sides?: number;
}): Drawing {
  switch (p.shape) {
    case 'circle':
      return ellipsePolygonDrawing(p.w / 2, p.d / 2);
    case 'polygon': {
      const pts = regularPolygonPoints(
        clampPolygonSides(p.sides ?? DEFAULT_POLYGON_SIDES),
        p.w,
        p.d
      );
      // Mirror the straight-extrude path's guard: a degenerate vertex set
      // (zero-size box) falls back to a bounding-box rect rather than crashing
      // the kernel on an empty wire.
      if (pts.length < 3) return drawRoundedRectangle(p.w, p.d, 0.01);
      let pen = draw([pts[0].x, pts[0].y]);
      for (let i = 1; i < pts.length; i++) pen = pen.lineTo([pts[i].x, pts[i].y]);
      return pen.close();
    }
    case 'slot':
    case 'knifeSlot':
    case 'rectangle':
    default: {
      const radius = profileCornerRadius(p);
      if (radius > 0) return drawRoundedRectangle(p.w, p.d, radius);
      const hw = p.w / 2;
      const hd = p.d / 2;
      return draw([-hw, -hd]).lineTo([hw, -hd]).lineTo([hw, hd]).lineTo([-hw, hd]).close();
    }
  }
}

/**
 * The corner radius a rectangle or slot profile is drawn with, kept 0.01 mm
 * short of half its shorter side so a straight side always remains.
 */
function profileCornerRadius(p: {
  readonly shape: string;
  readonly w: number;
  readonly d: number;
  readonly cornerRadius: number;
}): number {
  if (p.shape === 'slot' || p.shape === 'knifeSlot') {
    return Math.max(0.01, slotCornerRadius(p.w, p.d) - 0.01);
  }
  // Sharp corners when no radius is requested. A 0.01mm "rounded" corner is
  // a near-degenerate arc; lofting it leaves a pinched corner seam that a
  // later scoop fillet corrupts into open sliver faces at the flared rim
  // (GH). A true four-line rectangle gives the loft clean corner edges
  // the fillet blends cleanly, exactly like the non-chamfered box path.
  if (p.cornerRadius <= 0) return 0;
  return Math.min(p.cornerRadius, Math.min(p.w, p.d) / 2 - 0.01);
}

/** {@link cutoutProfileDrawing}'s outline as pieces, for a tool that sweeps it. */
function cutoutProfileContour(p: {
  readonly shape: string;
  readonly w: number;
  readonly d: number;
  readonly cornerRadius: number;
  readonly sides?: number;
}): OutlinePiece[] {
  switch (p.shape) {
    case 'circle':
      return polylineContour(ellipsePoints(p.w / 2, p.d / 2));
    case 'polygon': {
      const pts = regularPolygonPoints(
        clampPolygonSides(p.sides ?? DEFAULT_POLYGON_SIDES),
        p.w,
        p.d
      );
      return pts.length < 3 ? roundedRectContour(p.w, p.d, 0.01) : polylineContour(pts);
    }
    default:
      return roundedRectContour(p.w, p.d, profileCornerRadius(p));
  }
}

/**
 * Extra tool length past the mouth (z = cutDepth), along the axis, that a
 * leaned tool needs so its tilted top still covers the whole drawn footprint
 * at the mouth plane — otherwise the down-tilted side leaves a material hood
 * overhanging the opening. The interior clip trims whatever ends up above the
 * fill surface, so the margin only has to be sufficient, not exact.
 */
function leanTopExtension(leanDeg: number, localDepth: number): number {
  if (leanDeg === 0) return 0;
  return (localDepth / 2) * Math.abs(Math.tan((leanDeg * Math.PI) / 180)) + 1;
}

/**
 * How far a tool's rim reaches along local Y from its centre: the cleared
 * outline grown by the entry edge. A path is measured from the rim its cut
 * builds, because its offsets grow each side by the full clearance and can
 * reach past its box at a sharp corner.
 */
function rimReach(
  cutout: Parameters<typeof pathCutoutCut>[0] & { readonly shape: string },
  clearance: number,
  chamfer: number,
  clearedDepth: number
): number {
  const flare = chamfer > MIN_LOFTED_CHAMFER ? chamfer : 0;
  if (cutout.shape === 'path') {
    const rim = pathCutoutCut(cutout, clearance, flare)?.rim;
    if (rim && rim.length > 0) return Math.max(...rim.map((p) => Math.abs(p.y)));
  }
  return clearedDepth / 2 + flare;
}

/**
 * Tilt a finished tool about its own mouth: rotate about the local X axis
 * through (0, 0, mouthZ), so the opening stays put and the floor travels along
 * local +Y for positive angles. Applied after the scoop fillet (the scooped
 * floor tilts with the pocket) and before the plan rotation (which carries the
 * tilt to any direction). Consumes `shape`.
 */
function applyCutoutLean(shape: Shape3D, leanDeg: number, mouthZ: number): Shape3D {
  if (leanDeg === 0) return shape;
  const leaned = rotate(shape, leanDeg, { at: [0, 0, mouthZ], axis: [1, 0, 0] });
  shape.delete();
  return leaned;
}

/**
 * An entry edge's outlines in the cutout's local frame: the straight wall's
 * grown outward by `fraction` of the flare, at height `z` (0 is the wall, 1 the
 * rim). `rimReach` is how far the rim reaches along local Y, the axis a lean
 * tips it about.
 */
interface EntrySections extends LeanedEntrySections {
  readonly at: (fraction: number, z: number) => Sketch;
}

/**
 * A parametric shape's chamfer outlines. The rim grows each bounding dimension
 * by `2·flare` (and the corner radius by `flare`), matching the vertical drop
 * for a true 45° bevel.
 */
function profileSections(
  p: {
    readonly shape: string;
    readonly w: number;
    readonly d: number;
    readonly cornerRadius: number;
    readonly sides?: number;
  },
  flare: number
): EntrySections {
  const grown = (fraction: number, yScale: number) => {
    const grow = fraction * flare;
    return {
      shape: p.shape,
      w: p.w + 2 * grow,
      d: p.d + 2 * grow * yScale,
      cornerRadius: p.cornerRadius + grow,
      sides: p.sides,
    };
  };
  return {
    contour: (fraction, yScale) => cutoutProfileContour(grown(fraction, yScale)),
    at: (fraction, z) => cutoutProfileDrawing(grown(fraction, 1)).sketchOnPlane('XY', z) as Sketch,
    rimReach: p.d / 2 + flare,
    rimHalfWidth: p.w / 2 + flare,
  };
}

/** A trapezoid's outline: straight edges, with a true arc at each rounded corner. */
function trapezoidDrawing(corners: readonly TrapezoidCorner[]): Drawing {
  if (corners.every((c) => c.radius <= 0)) return pathWire(corners.map((c) => c.from));
  // Starting where the last fillet ends makes every arc follow a straight edge,
  // which gives `tangentArcTo` its tangent.
  const start = corners[corners.length - 1].to;
  let pen = draw([start.x, start.y]);
  for (const { from, to } of corners) {
    pen = pen.lineTo([from.x, from.y]).tangentArcTo([to.x, to.y]);
  }
  return pen.close();
}

function trapezoidCornersOrThrow(cutout: TrapezoidSource, grow: number): TrapezoidCorner[] {
  const corners = trapezoidCorners(cutout, grow);
  if (!corners) throw new Error('trapezoid: no size');
  return corners;
}

function scaleCornerGrowth(
  wall: readonly TrapezoidCorner[],
  grown: readonly TrapezoidCorner[],
  yScale: number
): TrapezoidCorner[] {
  const move = (from: { x: number; y: number }, to: { x: number; y: number }) => ({
    x: to.x,
    y: from.y + (to.y - from.y) * yScale,
  });
  return grown.map((corner, i) => ({
    ...corner,
    centre: move(wall[i].centre, corner.centre),
    from: move(wall[i].from, corner.from),
    to: move(wall[i].to, corner.to),
  }));
}

/**
 * A trapezoid's entry-edge outlines. Its clearance is across, like a
 * circle's, so the wall's edges sit half of it out; the rim's sit `flare`
 * further, and a sharp corner stays sharp at every height.
 */
function trapezoidSections(
  cutout: TrapezoidSource,
  clearance: number,
  flare: number
): EntrySections {
  const wall = clearance / 2;
  const corners = (fraction: number, yScale: number): TrapezoidCorner[] => {
    const grown = trapezoidCornersOrThrow(cutout, wall + fraction * flare);
    return yScale === 1
      ? grown
      : scaleCornerGrowth(trapezoidCornersOrThrow(cutout, wall), grown, yScale);
  };
  return {
    contour: (fraction, yScale) => trapezoidContour(corners(fraction, yScale)),
    at: (fraction, z) => trapezoidDrawing(corners(fraction, 1)).sketchOnPlane('XY', z) as Sketch,
    rimReach: cutout.depth / 2 + wall + flare,
    rimHalfWidth: trapezoidBox(cutout, wall + flare).width / 2,
  };
}

/**
 * An entry edge as a ruled loft: the wall outline from `bottomZ`, then the
 * edge's stations (see `entryEdgeStations`) flaring outward over `flare` mm
 * into the mouth, a ~45° countersink that centres bits or a quarter round. The
 * mouth is the top unless a pocket around this one has already cut the top
 * away; there it sits on that pocket's floor and the rim carries on straight
 * up. Without `bottomZ` the loft starts at the edge's foot, for a flare built
 * on its own.
 *
 * A `topZ` past the mouth (a sunk mouth, or a leaned tool's extension) carries
 * the rim straight on up as a last section, so the edge stays at the mouth
 * while the rest stays clear.
 */
function loftEntry(
  sections: EntrySections,
  mouthZ: number,
  flare: number,
  topZ: number,
  profile: CutoutEntryProfile,
  bottomZ?: number
): Shape3D {
  const footZ = mouthZ - flare;
  const edge = entryEdgeStations(profile).map(({ grow, rise }) =>
    sections.at(grow, footZ + rise * flare)
  );
  const [first, ...rest] = bottomZ === undefined ? edge : [sections.at(0, bottomZ), ...edge];
  if (topZ > mouthZ) rest.push(sections.at(1, topZ));
  return first.loftWith(rest, { ruled: true });
}

function buildChamferedCutoutShape(p: {
  readonly shape: string;
  readonly w: number;
  readonly d: number;
  readonly cornerRadius: number;
  readonly sides?: number;
  readonly cutDepth: number;
  readonly chamfer: number;
  readonly topExtension: number;
  readonly profile: CutoutEntryProfile;
  readonly sunk?: SunkMouth;
}): Shape3D {
  const flare = p.sunk?.flare ?? p.chamfer;
  return loftEntry(
    profileSections(p, flare),
    p.cutDepth - (p.sunk?.depth ?? 0),
    flare,
    p.cutDepth + p.topExtension,
    p.profile,
    0
  );
}

/**
 * A leaned pocket's tool with its entry edge on the surface (see
 * {@link buildLeanedEntryTool}), in the tool frame, before it leans. Null when
 * the pocket does not lean, has islands (their own edge is still cut square to
 * the axis), or the loft cannot be built: the caller then cuts the edge square
 * to the axis.
 */
function buildLeanedChamferedShape(
  cutout: Parameters<typeof buildUnrotatedCutoutShape>[0],
  fit: {
    readonly clearance: number;
    readonly w: number;
    readonly d: number;
    readonly chamfer: number;
  }
): Shape3D | null {
  const leanDeg = resolveCutoutLeanDeg(cutout);
  if (leanDeg === 0) return null;
  const { clearance, w, d, chamfer } = fit;
  try {
    let sections: LeanedEntrySections | null;
    if (cutout.shape === 'path') {
      if (pathHoleCuts(cutout, clearance, chamfer).length > 0) return null;
      sections = pathSections(cutout, chamfer, clearance, chamfer);
    } else if (cutout.shape === 'trapezoid') {
      sections = trapezoidSections(cutout, clearance, chamfer);
    } else {
      sections = profileSections(
        {
          shape: cutout.shape,
          w,
          d,
          cornerRadius: cutout.cornerRadius,
          sides: cutout.sides,
        },
        chamfer
      );
    }
    if (!sections) return null;
    return buildLeanedEntryTool({
      sections,
      leanDeg,
      cutDepth: cutout.cutDepth,
      flare: chamfer,
      profile: cutoutEntryProfile(cutout),
    });
  } catch {
    return null;
  }
}

/** Create an extruded cutout shape centered at origin, **without rotation**.
 *  Splitting out rotation lets callers apply axis-aware fillets in the
 *  cutout's canonical local frame (W along X, D along Y) before rotating.
 *  `sunk` moves the entry chamfer down to the floor of a pocket around this
 *  one (see {@link planNestedOpenings}).
 *  Returns null if dimensions are degenerate (would crash WASM).
 */
function buildUnrotatedCutoutShape(
  cutout: {
    readonly shape: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly depth: number;
    readonly cutDepth: number;
    readonly cornerRadius: number;
    readonly sides?: number;
    readonly taper?: number;
    readonly clearance?: number;
    readonly chamferWidth?: number;
    readonly entryProfile?: CutoutEntryProfile;
    readonly leanDeg?: number;
    readonly path?: readonly PathPoint[];
    readonly cradle?: boolean;
  },
  sunk?: SunkMouth
): Shape3D | null {
  if (!hasCutSize(cutout)) return null;

  const { clearance, w, d } = clearedProfile(cutout);
  const chamfer = entryChamferWidth(cutout);

  // Leaned tools carry extra length past the mouth so the tilted top still
  // clears the whole opening; the interior clip trims the excess. Above the
  // mouth the tool is its rim, so the tilt sweeps the rim's local extent.
  const topExt = leanTopExtension(
    resolveCutoutLeanDeg(cutout),
    2 * rimReach(cutout, clearance, chamfer, d)
  );
  const fullDepth = cutout.cutDepth + topExt;

  if (chamfer > MIN_LOFTED_CHAMFER && !sunk) {
    const leaned = buildLeanedChamferedShape(cutout, { clearance, w, d, chamfer });
    if (leaned) return leaned;
  }

  if (chamfer > MIN_LOFTED_CHAMFER) {
    if (cutout.shape === 'path') {
      // Paths can't use the parametric profile loft; flatten + offset the outline
      // for the flared rim. On any failure, fall through to a straight extrude.
      try {
        const flare = sunk?.flare ?? chamfer;
        return withIslands(
          buildChamferedPathShape(
            cutout,
            chamfer,
            clearance,
            topExt,
            cutoutEntryProfile(cutout),
            sunk
          ),
          pathHoleCuts(cutout, clearance, chamfer),
          {
            chamfer,
            flare,
            mouthZ: cutout.cutDepth - (sunk?.depth ?? 0),
            topZ: fullDepth,
            profile: cutoutEntryProfile(cutout),
          }
        );
      } catch {
        /* fall through to the straight `case 'path'` below */
      }
    } else if (cutout.shape === 'trapezoid') {
      const flare = sunk?.flare ?? chamfer;
      return loftEntry(
        trapezoidSections(cutout, clearance, flare),
        cutout.cutDepth - (sunk?.depth ?? 0),
        flare,
        fullDepth,
        cutoutEntryProfile(cutout),
        0
      );
    } else {
      return buildChamferedCutoutShape({
        shape: cutout.shape,
        w,
        d,
        cornerRadius: cutout.cornerRadius,
        sides: cutout.sides,
        cutDepth: cutout.cutDepth,
        chamfer,
        topExtension: topExt,
        profile: cutoutEntryProfile(cutout),
        sunk,
      });
    }
  }

  switch (cutout.shape) {
    case 'circle': {
      const rx = w / 2;
      const ry = d / 2;
      // True circle → smooth cylinder. Ellipse (rx≠ry) → polygon prism: a
      // `drawEllipse` extrude produces an invalid solid that the boolean drops,
      // so the cut silently no-ops (see ELLIPSE_SEGMENTS).
      return Math.abs(rx - ry) < 0.01
        ? cylinder(rx, fullDepth)
        : sketch(ellipsePolygonDrawing(rx, ry), 'XY').extrude(fullDepth);
    }
    case 'polygon': {
      const pts = regularPolygonPoints(
        clampPolygonSides(cutout.sides ?? DEFAULT_POLYGON_SIDES),
        w,
        d
      );
      if (pts.length < 3) {
        return box(w, d, fullDepth, { at: [0, 0, fullDepth / 2] });
      }
      let pen = draw([pts[0].x, pts[0].y]);
      for (let i = 1; i < pts.length; i++) pen = pen.lineTo([pts[i].x, pts[i].y]);
      return sketch(pen.close(), 'XY').extrude(fullDepth);
    }
    case 'trapezoid':
      return sketch(trapezoidDrawing(trapezoidCornersOrThrow(cutout, clearance / 2)), 'XY').extrude(
        fullDepth
      );
    case 'slot':
    case 'knifeSlot': {
      // Back the radius off the exact half-short-side by a hair: an exact
      // half-height radius makes drawRoundedRectangle emit a degenerate
      // zero-length straight segment on the short edges, which OCCT rejects.
      const r = Math.max(0.01, slotCornerRadius(w, d) - 0.01);
      return sketch(drawRoundedRectangle(w, d, r), 'XY').extrude(fullDepth);
    }
    case 'path': {
      try {
        return withIslands(
          buildPathCutoutShape({ ...cutout, cutDepth: fullDepth }, clearance),
          pathHoleCuts(cutout, clearance, 0),
          { chamfer: 0, flare: 0, mouthZ: fullDepth, topZ: fullDepth, profile: 'chamfer' }
        );
      } catch {
        // Self-intersecting or degenerate path — fall back to bounding box rectangle
        return box(cutout.width, cutout.depth, fullDepth, {
          at: [0, 0, fullDepth / 2],
        });
      }
    }
    case 'rectangle':
    default: {
      // Its square corners are kept by the store, so the arc runs end to end.
      if (isCradle(cutout)) return buildCradlePrism(cutout.width, cutout.depth, fullDepth);
      if (cutout.cornerRadius > 0) {
        const maxCR = Math.min(cutout.width, cutout.depth) / 2 - 0.01;
        return sketch(
          drawRoundedRectangle(cutout.width, cutout.depth, Math.min(cutout.cornerRadius, maxCR)),
          'XY'
        ).extrude(fullDepth);
      }
      return box(cutout.width, cutout.depth, fullDepth, {
        at: [0, 0, fullDepth / 2],
      });
    }
  }
}

/** Create an extruded + rotated cutout shape centered at origin (no translation).
 *  Returns null if dimensions are degenerate (would crash WASM).
 */
function buildCutoutShape(
  cutout: {
    readonly shape: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly depth: number;
    readonly cutDepth: number;
    readonly rotation: number;
    readonly cornerRadius: number;
    readonly sides?: number;
    readonly taper?: number;
    readonly clearance?: number;
    readonly chamferWidth?: number;
    readonly leanDeg?: number;
    readonly path?: readonly PathPoint[];
    readonly cradle?: boolean;
  },
  sunk?: SunkMouth
): Shape3D | null {
  let shape = buildUnrotatedCutoutShape(cutout, sunk);
  if (!shape) return null;

  shape = applyCutoutLean(shape, resolveCutoutLeanDeg(cutout), cutout.cutDepth);

  if (cutout.rotation !== 0) {
    const rotated = rotate(shape, -cutout.rotation, { axis: [0, 0, 1] });
    shape.delete();
    shape = rotated;
  }

  return shape;
}
export function pathWire(pts: readonly { x: number; y: number }[]): Drawing {
  let pen = draw([pts[0].x, pts[0].y]);
  for (let i = 1; i < pts.length; i++) pen = pen.lineTo([pts[i].x, pts[i].y]);
  return pen.close();
}

/**
 * Build an extruded path cutout from bezier path points. Flattens curves to a
 * polyline, applies the insertion `clearance` (outward offset), and extrudes the
 * closed wire ({@link pathCutoutCut}). An outline that cannot be offset is cut
 * bare; a degenerate one falls back to a bbox rect.
 */
function buildPathCutoutShape(
  cutout: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly depth: number;
    readonly cutDepth: number;
    readonly path?: readonly PathPoint[];
  },
  clearance: number
): Shape3D {
  const cut = pathCutoutCut(cutout, clearance, 0);
  if (!cut) {
    return box(cutout.width, cutout.depth, cutout.cutDepth, { at: [0, 0, cutout.cutDepth / 2] });
  }
  return sketch(pathWire(cut.base), 'XY').extrude(cutout.cutDepth);
}

/**
 * Entry-chamfered path cutout: the parametric shapes' ~45° self-centering
 * countersink or round (see {@link loftEntry}) on a freeform outline, its sections
 * from {@link pathCutoutSections}. Throws when those cannot be built so the
 * caller can fall back to a straight (clearance-only) extrude.
 */
function buildChamferedPathShape(
  cutout: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly depth: number;
    readonly cutDepth: number;
    readonly path?: readonly PathPoint[];
  },
  chamfer: number,
  clearance: number,
  topExtension: number,
  profile: CutoutEntryProfile,
  sunk?: SunkMouth
): Shape3D {
  const flare = sunk?.flare ?? chamfer;
  const sections = pathSections(cutout, chamfer, clearance, flare);
  if (!sections) throw new Error('path: degenerate');
  return loftEntry(
    sections,
    cutout.cutDepth - (sunk?.depth ?? 0),
    flare,
    cutout.cutDepth + topExtension,
    profile,
    0
  );
}

/** Height (mm) an island runs past the tool at either end, so neither cut face is shared. */
const ISLAND_OVERRUN = 1;

/**
 * `tool` with each island left standing in it: a solid from below the floor
 * to above the top, cut away so the bin keeps that material to its full
 * height. A chamfered island goes through the pocket's own entry loft, so its
 * top edge gets the same chamfer or round, shrinking where the pocket grows.
 * An island whose loft cannot be built is kept straight; one that cannot be
 * built at all is left out, and its pocket cuts through.
 */
function withIslands(
  tool: Shape3D,
  islands: readonly PathCutoutSections[],
  edge: {
    readonly chamfer: number;
    readonly flare: number;
    readonly mouthZ: number;
    readonly topZ: number;
    readonly profile: CutoutEntryProfile;
  }
): Shape3D {
  let out = tool;
  for (const island of islands) {
    const solid = islandSolid(island, edge);
    if (!solid) continue;
    try {
      const kept = unwrap(cut(out, solid));
      out.delete();
      out = kept;
    } catch {
      /* the island is left out and its pocket cuts through */
    } finally {
      solid.delete();
    }
  }
  return out;
}

function islandSolid(
  island: PathCutoutSections,
  edge: Parameters<typeof withIslands>[2]
): Shape3D | null {
  const bottomZ = -ISLAND_OVERRUN;
  const topZ = edge.topZ + ISLAND_OVERRUN;
  if (edge.chamfer > MIN_LOFTED_CHAMFER) {
    try {
      return loftEntry(
        entrySections(island, edge.chamfer, edge.flare),
        edge.mouthZ,
        edge.flare,
        topZ,
        edge.profile,
        bottomZ
      );
    } catch {
      /* kept straight below */
    }
  }
  try {
    return sketch(pathWire(island.base), 'XY', bottomZ).extrude(topZ - bottomZ);
  } catch {
    return null;
  }
}

/**
 * A chamfered path's outlines from {@link pathCutoutSections}, the same ones
 * the surface chamfer lofts between. A narrower `flare` takes its rim that much
 * of the way up the same 45° band, so it stays vertex for vertex outside the
 * wall. Null when the sections cannot be built.
 */
function pathSections(
  cutout: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly depth: number;
    readonly path?: readonly PathPoint[];
  },
  chamfer: number,
  clearance: number,
  flare: number
): EntrySections | null {
  const outline = pathCutoutOutline(cutout);
  const cut = outline ? pathCutoutSections(outline, clearance, chamfer) : null;
  return cut ? entrySections(cut, chamfer, flare) : null;
}

/** Lofting sections between `cut`'s base and rim, its rim `flare / chamfer` of the way up. */
function entrySections(cut: PathCutoutSections, chamfer: number, flare: number): EntrySections {
  const { base } = cut;
  const t = flare / chamfer;
  const rim: Pt[] =
    t === 1
      ? cut.rim
      : base.map((p, i) => ({
          x: p.x + (cut.rim[i].x - p.x) * t,
          y: p.y + (cut.rim[i].y - p.y) * t,
        }));
  let rimReach = 0;
  let rimHalfWidth = 0;
  for (const q of rim) {
    rimReach = Math.max(rimReach, Math.abs(q.y));
    rimHalfWidth = Math.max(rimHalfWidth, Math.abs(q.x));
  }
  const between = (fraction: number, yScale = 1): readonly Pt[] =>
    fraction <= 0
      ? base
      : fraction >= 1 && yScale === 1
        ? rim
        : base.map((p, i) => ({
            x: p.x + (rim[i].x - p.x) * fraction,
            y: p.y + (rim[i].y - p.y) * fraction * yScale,
          }));
  return {
    contour: (fraction, yScale) => polylineContour(between(fraction, yScale)),
    at: (fraction, z) => pathWire(between(fraction)).sketchOnPlane('XY', z) as Sketch,
    rimReach,
    rimHalfWidth,
  };
}

/**
 * Find the bottom-plane edges within XY bounds — the edges a scoop fillet should
 * round.
 *
 * Selects edges that lie *flat* in the z≈zTarget plane (the cutout floor), not
 * merely edges that touch it. A box's four vertical corner edges have
 * `zMin = zTarget` but span the full cut depth; the older "z range overlaps
 * zTarget" test picked them up, so the scoop fillet rounded the corners all the
 * way to the top rim. That left a degenerate sliver face where the rounded
 * vertical surface met the sharp top edges — an open (single-face) edge that
 * survives as a non-manifold edge in the exported STL (GH). Requiring the
 * whole edge to sit in the bottom plane keeps verticals sharp and scoops only
 * the floor ring, as intended.
 */
export function findBottomEdges(
  shape: Shape3D,
  zTarget: number,
  xyBounds: AABB,
  margin: number = 1
): readonly Edge[] {
  return edgeFinder()
    .when((e) => {
      const bounds = getBounds(e);
      const inBottomPlane = bounds.zMin >= zTarget - 0.1 && bounds.zMax <= zTarget + 0.1;
      const xOverlaps =
        bounds.xMax >= xyBounds.minX - margin && bounds.xMin <= xyBounds.maxX + margin;
      const yOverlaps =
        bounds.yMax >= xyBounds.minY - margin && bounds.yMin <= xyBounds.maxY + margin;
      return inBottomPlane && xOverlaps && yOverlaps;
    })
    .findAll(shape);
}

/** Minimum fillet radius in mm — below this OCCT cannot produce valid geometry. */
const MIN_FILLET_RADIUS = 0.1;

/** Edges shorter than this (mm) are degenerate seam artifacts; skip them entirely. */
const MIN_EDGE_LENGTH = 0.2;

/**
 * Safety margin when fitting a fillet to a short edge.
 * Radius is set to `(edgeLength / 2) * SHORT_EDGE_MARGIN` so the fillet
 * doesn't consume the full edge span and fail.
 */
const SHORT_EDGE_MARGIN = 0.9;

/**
 * Fraction of the target radius applied to junction edges (where two merged
 * shapes meet after boolean union). 30% is empirically the sweet spot:
 * high enough to keep the scoop visible, low enough to avoid the curvature
 * discontinuity that causes pinching. Validated across circle+rect, rect+rect,
 * and rotated shape combinations at radii from 1–6 mm.
 */
const JUNCTION_RADIUS_FACTOR = 0.3;

/** Progressive fallback multipliers when a fillet attempt fails. */
const FALLBACK_FACTORS = [1.0, 0.75, 0.5, 0.25] as const;
/**
 * Apply a fillet with progressive radius fallback for ungrouped cutouts.
 * Tries 100%, 75%, 50%, 25% of the target radius. Returns original shape on total failure.
 *
 * `requireValid` also treats a fillet that comes back geometrically invalid as
 * a failure. The kernel's own check is topology-only, so a blend can pass it
 * and still break every boolean that consumes it.
 */
export function applyFilletWithFallback(
  shape: Shape3D,
  edges: readonly Edge[],
  radius: number,
  { requireValid = false }: { requireValid?: boolean } = {}
): Shape3D {
  for (const factor of FALLBACK_FACTORS) {
    const r = radius * factor;
    if (r < MIN_FILLET_RADIUS) break;
    try {
      const result = fillet(shape as ValidSolid, edges as Edge[], r);
      if (!isOk(result)) continue;
      const filleted = unwrap(result);
      if (!requireValid || isValid(filleted)) return filleted;
      filleted.delete();
    } catch {
      // Try next reduction
    }
  }
  return shape;
}

/**
 * Apply an adaptive scoop fillet to a fused group of cutout shapes.
 *
 * Uses brepjs's per-edge radius callback to classify each bottom edge:
 * - Short edges (length < 2× radius) get proportionally reduced radius
 * - Junction edges (center falls inside 2+ member AABBs) get reduced radius
 *   computed from the max axis radius across owning members
 * - Perimeter edges owned by exactly one member get that member's axis-specific
 *   radius, classified by rotating the edge direction back to the member's local frame
 *
 * Per-edge toggles (`scoopEdges`) are not honored for grouped cutouts — edges
 * may be shared between members, making per-edge semantics ambiguous.
 */
function applyAdaptiveScoop(
  shape: Shape3D,
  edges: readonly Edge[],
  targetRadius: number,
  memberBounds: readonly AABB[],
  members: readonly Cutout[],
  memberScoops: readonly ResolvedScoop[]
): Shape3D {
  // Pick the desired radius for one edge. Returns 0 when the edge should
  // stay sharp (disabled gate, zero axis); `applyCallbackFilletWithFallback`
  // honors that across every fallback step.
  const pickRadius = (edge: Edge<Dimension>): number => {
    const b = getBounds(edge);
    const midX = (b.xMin + b.xMax) / 2;
    const midY = (b.yMin + b.yMax) / 2;

    const owners: number[] = [];
    for (let i = 0; i < memberBounds.length; i++) {
      const mb = memberBounds[i];
      if (midX >= mb.minX && midX <= mb.maxX && midY >= mb.minY && midY <= mb.maxY) {
        owners.push(i);
      }
    }

    if (owners.length >= 2) {
      return maxOwnerAxisRadius(owners, memberScoops) * JUNCTION_RADIUS_FACTOR;
    }
    if (owners.length === 1) {
      const idx = owners[0];
      const aabb = memberBounds[idx];
      return classifyAxisRadius(b, members[idx], memberScoops[idx], {
        x: (aabb.minX + aabb.maxX) / 2,
        y: (aabb.minY + aabb.maxY) / 2,
      });
    }
    return targetRadius;
  };

  return applyCallbackFilletWithFallback(shape, edges, pickRadius);
}

/**
 * Build and position an ungrouped cutout with axis-aware scoop fillet.
 *
 * The fillet is applied in the cutout's local (unrotated) frame so edges
 * can be classified by canonical orientation: Y-aligned bottom edges (left/right
 * walls) get `scoopRadiusW`; X-aligned bottom edges (front/back walls) get
 * `scoopRadiusD`. Rotation is applied **after** the fillet so the curve
 * follows the cutout's local axes. Per-edge toggles (`scoopEdges`) gate
 * individual walls — disabled edges return a null radius from the callback,
 * which OCCT treats as "skip this edge."
 *
 * Exported alongside {@link buildGroupedCutouts} and
 * {@link buildArrayUngroupedCutouts} because the lid's plate reuses all three.
 * What makes that safe is that the frame is entirely in the arguments: the tool
 * is built spanning `[solidSurfaceZ - cutToolDepth, solidSurfaceZ]`
 * with `x`/`y` measured from (`originX`, `originY`). Nothing here reads a bin
 * dimension, so a caller with a different host face supplies its own plane and
 * origin and gets a tool in that frame — see `lidCutoutBuilder`.
 */
export function buildUngroupedCutout(
  cutout: BinParams['cutouts'][number],
  solidSurfaceZ: number,
  originX: number,
  originY: number,
  sunk?: SunkMouth
): Shape3D | null {
  const effectiveDepth = cutToolDepth(cutout, solidSurfaceZ);
  if (effectiveDepth <= 0) return null;

  let shape = buildLocalTool(cutout, solidSurfaceZ, sunk);
  if (!shape) return null;

  if (cutout.rotation !== 0) {
    const rotated = rotate(shape, -cutout.rotation, { axis: [0, 0, 1] });
    shape.delete();
    shape = rotated;
  }

  const positioned = translate(shape, [
    originX + cutout.x + cutout.width / 2,
    originY + cutout.y + cutout.depth / 2,
    solidSurfaceZ - effectiveDepth,
  ]);
  shape.delete();
  return positioned;
}

/**
 * A cutout's tool in its own frame before it is turned, scooped and leaned,
 * spanning z = 0 to {@link cutToolDepth}.
 */
function buildLocalTool(
  cutout: Cutout,
  solidSurfaceZ: number,
  sunk: SunkMouth | undefined
): Shape3D | null {
  const atDepth =
    (c: Cutout) =>
    (cutDepth: number): Shape3D | null => {
      let shape = buildUnrotatedCutoutShape({ ...c, cutDepth }, sunk);
      if (!shape) return null;
      const scoop = resolveScoop(c, cutDepth);
      if (scoop.w > 0 || scoop.d > 0) {
        const filleted = applyAxisAwareScoop(shape, c, scoop);
        if (filleted !== shape) {
          shape.delete();
          shape = filleted;
        }
      }
      return applyCutoutLean(shape, resolveCutoutLeanDeg(c), cutDepth);
    };
  const depthA = cutterDepth(cutout, cutout.cutDepth, solidSurfaceZ);
  const split = effectiveSplit(cutout);
  if (!split) return depthA > 0 ? atDepth(cutout)(depthA) : null;
  const depthB = Math.min(split.cutDepth, solidSurfaceZ);
  // Both halves take the entry edge the shallower side has wall for, or the
  // rims differ where the line meets the mouth and leave a notch.
  const chamferWidth = entryChamferWidth({ ...cutout, cutDepth: Math.min(depthA, depthB) });
  const shared = { ...cutout, chamferWidth };
  return buildSplitTool(shared, split, depthA, depthB, atDepth(shared));
}

/**
 * Apply an axis-aware fillet to a cutout's bottom edges in its local frame.
 *
 * Classification rules (edges are in canonical local frame since rotation hasn't run yet):
 *   - |dy| > |dx|  →  Y-aligned (left/right wall)   →  radiusW, gated by edges.left/right
 *   - |dx| > |dy|  →  X-aligned (front/back wall)   →  radiusD, gated by edges.front/back
 *   - dx ≈ dy      →  corner arc (rounded rect)     →  max(W, D), gated by BOTH adjacent edges
 *
 * Disabled edges and zero-radius axes return null, which OCCT skips via the
 * per-edge callback API. Progressive fallback preserves the callback's per-edge
 * decisions by scaling the returned radii, never falling back to a uniform
 * radius that would re-enable disabled edges.
 */
function applyAxisAwareScoop(shape: Shape3D, cutout: Cutout, scoop: ResolvedScoop): Shape3D {
  const halfW = cutout.width / 2;
  const halfD = cutout.depth / 2;
  const edges = findBottomEdges(shape, 0, {
    minX: -halfW,
    minY: -halfD,
    maxX: halfW,
    maxY: halfD,
  });
  if (edges.length === 0) return shape;

  // Freeform paths have many short, varied bottom edges; the uniform all-edges
  // fillet fails wholesale on them (one bad edge aborts the whole call), so the
  // scoop silently no-ops. The per-edge callback filleter skips degenerate edges
  // and shrinks the radius on short ones, so the scoop actually lands. Paths
  // can't classify walls as W/D, so every edge gets the uniform radius.
  if (cutout.shape === 'path') {
    return applyCallbackFilletWithFallback(shape, edges, () => scoop.w);
  }

  // Uniform path: both axes equal AND all edges on → preserve historical
  // progressive-uniform fallback so existing geometry is unchanged.
  const allEdgesOn = scoop.edges.left && scoop.edges.right && scoop.edges.front && scoop.edges.back;
  if (scoop.w === scoop.d && allEdgesOn) {
    return applyFilletWithFallback(shape, edges, scoop.w);
  }

  // Pick the radius for one edge in local frame. Edge gates apply per-wall;
  // corner arcs require BOTH adjacent walls enabled to round.
  const pickRadius = (edge: Edge<Dimension>): number => {
    const b = getBounds(edge);
    const dx = b.xMax - b.xMin;
    const dy = b.yMax - b.yMin;
    const midX = (b.xMin + b.xMax) / 2;
    const midY = (b.yMin + b.yMax) / 2;
    // Tolerance: a sharp 90° corner vertex has dx ≈ dy ≈ 0; an arc has dx ≈ dy ≈ cornerRadius.
    // Distinguish from a long axis-aligned edge by requiring one dim to clearly dominate.
    const isYAligned = dy > dx + 0.01;
    const isXAligned = dx > dy + 0.01;
    if (isYAligned) {
      return (midX < 0 ? scoop.edges.left : scoop.edges.right) ? scoop.w : 0;
    }
    if (isXAligned) {
      return (midY < 0 ? scoop.edges.front : scoop.edges.back) ? scoop.d : 0;
    }
    // Corner arc: needs both adjacent walls enabled.
    const wAllowed = midX < 0 ? scoop.edges.left : scoop.edges.right;
    const dAllowed = midY < 0 ? scoop.edges.front : scoop.edges.back;
    return wAllowed && dAllowed ? Math.max(scoop.w, scoop.d) : 0;
  };

  return applyCallbackFilletWithFallback(shape, edges, pickRadius);
}

/**
 * Run a per-edge fillet callback, progressively scaling all radii on failure.
 *
 * Unlike `applyFilletWithFallback`, this preserves the caller's per-edge intent
 * — null/zero returns stay null/zero through every fallback attempt, so edges
 * the caller wanted left sharp (disabled walls, zero-axis radii) never gain a
 * scoop just because the full-radius attempt failed.
 */
function applyCallbackFilletWithFallback(
  shape: Shape3D,
  edges: readonly Edge[],
  pickRadius: (edge: Edge<Dimension>) => number
): Shape3D {
  for (const factor of FALLBACK_FACTORS) {
    if (factor < MIN_FILLET_RADIUS) break;
    const callback = (edge: Edge<Dimension>): number | null => {
      const len = curveLength(edge);
      if (len < MIN_EDGE_LENGTH) return null;
      const r = pickRadius(edge) * factor;
      if (r < MIN_FILLET_RADIUS) return null;
      if (len < 2 * r) {
        const short = (len / 2) * SHORT_EDGE_MARGIN;
        return short < MIN_FILLET_RADIUS ? null : short;
      }
      return r;
    };
    try {
      const result = fillet(shape as ValidSolid, edges as Edge[], callback);
      if (isOk(result)) return unwrap(result);
    } catch {
      // Try next reduction
    }
  }
  return shape;
}

/** A member with its shared Repeat stripped, so one group solid is built. */
function withoutArray(cutout: Cutout): Cutout {
  if (cutout.array === undefined) return cutout;
  const { array: _drop, ...rest } = cutout;
  return rest;
}

/**
 * Build a grouped cutout, repeated across its members' shared Repeat.
 *
 * The boolean runs ONCE, on the group as the user drew it, and each further
 * copy is a transform of that result. Expanding the members first and running
 * one boolean over the whole flattened pile would be a different shape
 * entirely: Intersect across copies that do not touch is empty, Subtract lets
 * the frontmost copy carve every other one, and Exclude (union minus the
 * intersection of ALL members) degrades to a plain union. It is also N times
 * the boolean work for a result that has to come out identical at every copy.
 *
 * A grouped repeat always leaves `drot` at 0 (`groupArrayConfig` refuses
 * rotate-to-center for a group), so a copy is a pure translation.
 *
 * `sunkOf` gives a member's sunk chamfer by its id, which holds for every copy.
 */
export function buildGroupedCutouts(
  groupMembers: BinParams['cutouts'],
  solidSurfaceZ: number,
  originX: number,
  originY: number,
  sunkOf: (memberId: string) => SunkMouth | undefined = () => undefined
): Shape3D[] {
  const base = buildGroupSolid(groupMembers, solidSurfaceZ, originX, originY, sunkOf);
  if (!base) return [];

  // Only when every member agrees on the placement. A stored design can carry a
  // group where they do not, and the editor declines to repeat that through the
  // same gate, so honouring one member's repeat here would cut copies the
  // preview never showed.
  const shapes: Shape3D[] = [];
  for (const inst of groupCopyOffsets(groupMembers)) {
    if (inst.isMaster) {
      shapes.push(base);
      continue;
    }
    try {
      shapes.push(translate(base, [inst.dx, inst.dy, 0]));
    } catch {
      // One copy failing is not a reason to drop the pattern; the rest still cut.
    }
  }
  return shapes;
}

/** Build and fuse ONE grouped cutout with a shared adaptive scoop fillet. */
function buildGroupSolid(
  groupMembers: BinParams['cutouts'],
  solidSurfaceZ: number,
  originX: number,
  originY: number,
  sunkOf: (memberId: string) => SunkMouth | undefined
): Shape3D | null {
  // Create and translate each member shape (no individual scoop).
  // Track which members actually produced shapes so scoop aggregates
  // use clamped depths and exclude filtered-out zero-dimension members.
  const memberShapes: Shape3D[] = [];
  const builtMembers: Cutout[] = [];
  const builtDepths: number[] = [];
  // The members' own Repeat is applied to the group RESULT by the caller, so
  // it is stripped here: expanding a member into its instances would put every
  // copy inside one boolean, which is what this split exists to avoid.
  for (const cutout of groupMembers.map(withoutArray)) {
    const effectiveDepth = cutterDepth(cutout, cutout.cutDepth, solidSurfaceZ);
    if (effectiveDepth <= 0) continue;

    const shape = buildCutoutShape({ ...cutout, cutDepth: effectiveDepth }, sunkOf(cutout.id));
    if (!shape) continue;

    builtMembers.push(cutout);
    builtDepths.push(effectiveDepth);
    const positioned = translate(shape, [
      originX + cutout.x + cutout.width / 2,
      originY + cutout.y + cutout.depth / 2,
      solidSurfaceZ - effectiveDepth,
    ]);
    shape.delete();
    memberShapes.push(positioned);
  }
  if (memberShapes.length === 0) return null;

  const op: GroupOp = groupMembers[0].groupOp ?? DEFAULT_GROUP_OP;

  const combined = combineGroupSolids(memberShapes, builtMembers, op);
  for (const s of memberShapes) s.delete();
  if (!combined) return null;

  // Scoop fillets only apply to union groups — Subtract/Intersect/Exclude can
  // produce holes or disjoint topologies where "bottom edge" is ambiguous.
  if (op !== 'union') return combined;

  let fused: Shape3D = combined;

  // Per-member axis radii, clamped to each member's geometric limits.
  // Group-level max is used only as an envelope (skip fillet entirely if all are zero).
  const groupCutDepth = Math.min(...builtDepths);
  const memberScoops: ResolvedScoop[] = builtMembers.map((m, i) => resolveScoop(m, builtDepths[i]));
  const groupMaxR = Math.max(0, ...memberScoops.flatMap((s) => [s.w, s.d]));

  if (groupMaxR > 0) {
    // Build rotation-safe AABBs for each member (used for edge selection + junction detection)
    const memberAABBs = builtMembers.map((cutout) =>
      computeRotationSafeAABB(
        originX + cutout.x + cutout.width / 2,
        originY + cutout.y + cutout.depth / 2,
        cutout.width,
        cutout.depth
      )
    );

    // Compute group bounding box from individual AABBs
    const groupBounds: AABB = {
      minX: Math.min(...memberAABBs.map((b) => b.minX)),
      minY: Math.min(...memberAABBs.map((b) => b.minY)),
      maxX: Math.max(...memberAABBs.map((b) => b.maxX)),
      maxY: Math.max(...memberAABBs.map((b) => b.maxY)),
    };

    const zBottom = solidSurfaceZ - groupCutDepth;
    const groupScoopEdges = findBottomEdges(fused, zBottom, groupBounds);
    if (groupScoopEdges.length > 0) {
      const filleted = applyAdaptiveScoop(
        fused,
        groupScoopEdges,
        groupMaxR,
        memberAABBs,
        builtMembers,
        memberScoops
      );
      if (filleted !== fused) {
        fused.delete();
        fused = filleted;
      }
    }
  }

  return fused;
}
/**
 * Build all positioned instances of an array cutout using transformCopy.
 *
 * Builds the master shape (extrude + scoop fillet) once per chamfer placement,
 * then clones and positions each instance with a single OCCT matrix
 * operation. For a grid with N instances this reduces scoop fillet calls from
 * N to 1, or to one more for the instances `sunkOf` sinks (by instance id).
 *
 * Radial arrays with rotateToCenter get per-instance rotation composed with
 * the translate; all other modes bake the master rotation in up front.
 */
export function buildArrayUngroupedCutouts(
  cutout: BinParams['cutouts'][number],
  solidSurfaceZ: number,
  originX: number,
  originY: number,
  sunkOf: (instanceId: string) => SunkMouth | undefined = () => undefined
): Shape3D[] {
  const effectiveDepth = cutToolDepth(cutout, solidSurfaceZ);
  if (effectiveDepth <= 0 || !cutout.array) return [];

  const instances = expandCutoutArray(cutout);
  if (instances.length === 0) return [];

  // Radial + rotateToCenter: each instance has a unique rotation angle.
  // All other modes (grid, staggered, radial without rotateToCenter): uniform.
  const nonUniformRotation = cutout.array.mode === 'radial' && cutout.array.rotateToCenter;

  const buildMaster = (sunk: SunkMouth | undefined): Shape3D | null => {
    let master = buildLocalTool(cutout, solidSurfaceZ, sunk);
    if (!master) return null;

    // Bake the uniform rotation into master so instances only need a translate.
    if (!nonUniformRotation && cutout.rotation !== 0) {
      const rotated = rotate(master, -cutout.rotation, { axis: [0, 0, 1] });
      master.delete();
      master = rotated;
    }
    return master;
  };

  const zOffset = solidSurfaceZ - effectiveDepth;
  const results: Shape3D[] = [];
  const masters = new Map<string, Shape3D | null>();

  try {
    for (const instance of instances) {
      const sunk = sunkOf(instance.id);
      const key = sunk ? `${sunk.depth}:${sunk.flare}` : '';
      if (!masters.has(key)) masters.set(key, buildMaster(sunk));
      const master = masters.get(key);
      if (!master) continue;

      const tx = originX + instance.x + instance.width / 2;
      const ty = originY + instance.y + instance.depth / 2;

      const ops: TransformOp[] = [];
      if (nonUniformRotation && instance.rotation !== 0) {
        ops.push({ type: 'rotate', angle: -instance.rotation, axis: [0, 0, 1] });
      }
      ops.push({ type: 'translate', v: [tx, ty, zOffset] });

      const trsf = composeTransforms(ops);
      try {
        results.push(transformCopy(master, trsf));
      } finally {
        trsf.cleanup();
      }
    }
  } finally {
    for (const master of masters.values()) master?.delete();
  }

  return results;
}

/**
 * A pocket's entry chamfer on its own, at a mouth `floorDepth` below the fill
 * surface: the tool's wall outline `flare` under the mouth, its rim `flare`
 * further out at the mouth, carried on until all of it is `rise` above the
 * floor. Built in the tool's frame from the same sections and leaned, turned
 * and placed the same way, so the flare's foot lies on the tool's wall. Null
 * when the pocket has no outline to flare or the loft fails.
 */
function buildNestedEntryFlare(
  opening: NestedOpening,
  solidSurfaceZ: number,
  originX: number,
  originY: number
): Shape3D | null {
  const { floorDepth, flare, rise } = opening;
  const pocket = {
    ...opening.pocket,
    cutDepth: cutterDepth(opening.pocket, shallowerDepth(opening.pocket), solidSurfaceZ),
  };
  const lean = resolveCutoutLeanDeg(pocket);
  const { clearance, w, d } = clearedProfile(pocket);
  const chamfer = entryChamferWidth(pocket);
  if (chamfer <= MIN_LOFTED_CHAMFER || flare > chamfer) return null;
  const sections =
    pocket.shape === 'path'
      ? pathSections(pocket, chamfer, clearance, flare)
      : pocket.shape === 'trapezoid'
        ? trapezoidSections(pocket, clearance, flare)
        : profileSections({ ...pocket, w, d }, flare);
  if (!sections) return null;

  const islands = pocket.shape === 'path' ? pathHoleCuts(pocket, clearance, chamfer) : [];
  let shape: Shape3D | null = null;
  if (lean !== 0 && islands.length === 0) {
    try {
      shape = buildLeanedEntryTool({
        sections,
        leanDeg: lean,
        cutDepth: pocket.cutDepth,
        flare,
        openingDepth: floorDepth,
        carry: rise,
        bandOnly: true,
        profile: cutoutEntryProfile(pocket),
      });
    } catch {
      shape = null;
    }
  }
  if (!shape) {
    // A leaned rim is square to the axis, so its low side dips below the mouth
    // and the rim has to carry on further for all of it to clear `rise`.
    const tilt = (lean * Math.PI) / 180;
    const mouthZ = pocket.cutDepth - floorDepth / Math.cos(tilt);
    const carry = (rise + sections.rimReach * Math.abs(Math.sin(tilt))) / Math.cos(tilt);
    const topZ = Math.min(
      mouthZ + carry,
      pocket.cutDepth + leanTopExtension(lean, 2 * sections.rimReach)
    );
    try {
      shape = loftEntry(sections, mouthZ, flare, topZ, cutoutEntryProfile(pocket));
    } catch {
      return null;
    }
    // This flare cuts on its own, so it has to leave the pocket's islands standing too.
    if (pocket.shape === 'path') {
      shape = withIslands(shape, islands, {
        chamfer,
        flare,
        mouthZ,
        topZ,
        profile: cutoutEntryProfile(pocket),
      });
    }
  }
  shape = applyCutoutLean(shape, lean, pocket.cutDepth);
  if (pocket.rotation !== 0) {
    const rotated = rotate(shape, -pocket.rotation, { axis: [0, 0, 1] });
    shape.delete();
    shape = rotated;
  }
  const positioned = translate(shape, [
    originX + pocket.x + pocket.width / 2,
    originY + pocket.y + pocket.depth / 2,
    solidSurfaceZ - pocket.cutDepth,
  ]);
  shape.delete();
  return positioned;
}

/** How far below z=0 a floor prism reaches, so it spans every flare's foot. */
const FLOOR_PRISM_UNDERSHOOT = 1;

/**
 * The outline a floor was cut with, as a prism from below the bin up to the
 * fill surface: that pocket's own tool, unscooped and carried down, so a flare
 * trimmed to it stops on the wall the pocket really has.
 */
function buildFloorPrism(
  floor: Cutout,
  solidSurfaceZ: number,
  originX: number,
  originY: number
): Shape3D | null {
  const chamferWidth = entryChamferWidth({
    ...floor,
    cutDepth: Math.min(shallowerDepth(floor), solidSurfaceZ),
  });
  const span = solidSurfaceZ + FLOOR_PRISM_UNDERSHOOT;
  let shape = buildUnrotatedCutoutShape({ ...floor, cutDepth: span, chamferWidth, leanDeg: 0 });
  if (!shape) return null;
  if (floor.rotation !== 0) {
    const rotated = rotate(shape, -floor.rotation, { axis: [0, 0, 1] });
    shape.delete();
    shape = rotated;
  }
  const positioned = translate(shape, [
    originX + floor.x + floor.width / 2,
    originY + floor.y + floor.depth / 2,
    -FLOOR_PRISM_UNDERSHOOT,
  ]);
  shape.delete();
  return positioned;
}

/**
 * The flares a pocket gets as tools of their own (see
 * {@link planNestedOpenings}), each trimmed to its floor's outline unless it
 * lies wholly inside it. One tool per opening, so a flare that fails costs
 * only itself, and the pocket keeps its chamfer at the surface there.
 */
function buildNestedEntryFlares(
  openings: readonly NestedOpening[],
  solidSurfaceZ: number,
  originX: number,
  originY: number
): Array<{ readonly opening: NestedOpening; readonly shape: Shape3D }> {
  if (openings.length === 0) return [];
  const prisms = new Map<string, Shape3D | null>();
  const prismFor = (trim: FloorTrim): Shape3D | null => {
    if (!prisms.has(trim.key)) {
      prisms.set(trim.key, buildFloorPrism(trim.cutout, solidSurfaceZ, originX, originY));
    }
    return prisms.get(trim.key) ?? null;
  };

  const flares: Array<{ readonly opening: NestedOpening; readonly shape: Shape3D }> = [];
  try {
    for (const opening of openings) {
      const flare = buildNestedEntryFlare(opening, solidSurfaceZ, originX, originY);
      if (!flare) continue;
      if (!opening.trimTo) {
        flares.push({ opening, shape: flare });
        continue;
      }
      try {
        const prism = prismFor(opening.trimTo);
        if (!prism) continue;
        const trimmed = unwrap(intersect(flare, prism));
        if (getSolids(trimmed).length > 0) flares.push({ opening, shape: trimmed });
        else trimmed.delete();
      } catch {
        // This flare is dropped; the pocket keeps its chamfer at the surface.
      } finally {
        flare.delete();
      }
    }
  } finally {
    for (const prism of prisms.values()) prism?.delete();
  }
  return flares;
}

/**
 * Cut and fuse tool sets for a solid bin's cutouts.
 *
 * `cutTools` are subtractive (cavities + engraved label text); `fuseTools` are
 * additive (embossed label text raised above the bin top). They go to separate
 * boolean passes — booleanStage fuses first, then cuts.
 */
export interface CutoutTools {
  readonly cutTools: Shape3D[];
  readonly fuseTools: Shape3D[];
  /**
   * Through cuts, running from below the body's underside to the fill top.
   * Separate from `cutTools` because they also have to carve whatever is built
   * under the body. Absent when there are none.
   */
  readonly throughTools?: Shape3D[];
}

/**
 * Everything the interior clip needs to follow a tapered outer wall.
 *
 * Passed only when a taper actually applies; absent, the clip stays the plain
 * rim-sized prism it has always been.
 */
export interface InteriorTaper {
  /** Overhang-expanded outer footprint at the rim, in mm. */
  readonly outerW: number;
  readonly outerD: number;
  /** Wall height the band is clamped against — must match the box builder's. */
  readonly wallHeight: number;
  readonly wallThickness: number;
  readonly taper: ResolvedTaper;
}

/** Lift the emboss clip ceiling a hair above the raised text so it isn't grazed. */
const CUTOUT_BOOLEAN_EPSILON = 0.1;

/**
 * Build the cut and fuse tool sets for a solid bin's cutouts.
 * Each cut entry is one logical cutout (an ungrouped cutout, a fused-and-scooped
 * group, an entry chamfer where a pocket opens onto a shallower pocket's floor,
 * or an engraved label) clipped to the bin interior. The pipeline
 * subtracts them from the shell via the booleanStage's cutAllBisect, which
 * recovers individual tool failures instead of dropping the whole set. Embossed
 * labels are returned as fuse tools instead, raised above the bin top.
 *
 * @param params - Bin configuration (reads cutouts array and cutoutConfig.topOffset)
 * @param innerW - Interior width in mm (outer - 2*wall)
 * @param innerD - Interior depth in mm (outer - 2*wall)
 * @param wallHeight - Wall height in mm (Z extent from floor to wall top)
 * @param interiorTaper - Present when the outer wall tapers, so the interior
 *   clip follows the narrowing wall instead of a rim-sized prism
 * @param belowMm - How far below the body's underside a through cut must reach
 *   to clear everything under it; 0 builds through cuts as full-depth pockets
 */
export function buildCutoutCuts(
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  interiorTaper?: InteriorTaper,
  belowMm = 0
): CutoutTools {
  // Color ordinals MUST come from the full cutout list — the paint layer
  // enumerates ALL cutouts (incl. mesh imprints), so filtering first would
  // shift every subsequent unit's tag and recolor the wrong cavities.
  const colorOrdinal = new Map(enumerateCutoutColorUnits(params.cutouts).map((u, i) => [u.key, i]));

  // Two reasons a cutout never becomes a tool, both narrowing the list AFTER the
  // ordinals above. Mesh imprints are not profile-extrudable: they subtract
  // post-tessellation in the mesh domain (meshImprint stage), never through the
  // BREP cut path. `hidden` means absent — the same reading the imprint path
  // (`meshAsset.ts`), the lid cutout builder and `checkLidCompatibility` already
  // apply, and the one the store's epoch bump has always assumed. Group MEMBERS
  // are dropped too, so a hidden subtract-member stops subtracting and a group
  // whose members are all hidden builds nothing.
  // Mesh imprints stay in `labelable` for the LABEL loop below (their text
  // engraves on the bin top like any other cutout's), but are dropped from
  // `buildable` because their cavity is not profile-extrudable: it subtracts
  // post-tessellation in the mesh domain (meshImprint stage), never here.
  const labelable = params.cutouts.filter((c) => c.hidden !== true);
  const buildable = labelable.filter((c) => c.shape !== 'mesh');
  // Emit nothing only when there is neither a buildable cavity nor a labelled
  // mesh imprint (whose label this function still owns). Check per-instance
  // labels, not just the master's, so a repeated mesh cutout labelled only
  // through `array.labels` still counts.
  const hasMeshLabel = labelable.some(
    (c) =>
      c.shape === 'mesh' &&
      isCutoutEngraveMode(c) &&
      labelledInstances(c).some((i) => i.label.trim() !== '')
  );
  if (buildable.length === 0 && !hasMeshLabel) return { cutTools: [], fuseTools: [] };
  params = {
    ...params,
    cutouts: buildable.map((c) => withThroughScoopsOff(withOpenSideScoopsOff(c, params), params)),
  };

  // Cutout x,y are relative to interior bottom-left corner (0,0).
  // The bin body is centered at model origin, so interior left/front is at -innerW/2, -innerD/2.
  const originX = -innerW / 2;
  const originY = -innerD / 2;

  // Global top offset: the solid fill surface is at wallHeight - topOffset
  const topOffset = params.cutoutConfig.topOffset;
  const solidSurfaceZ = wallHeight - topOffset;

  // Guard: if solidSurfaceZ is non-positive, there's no valid cutting surface
  // (the solid fill is at or below floor level). Skip all cutouts.
  if (solidSurfaceZ <= 0) return { cutTools: [], fuseTools: [] };
  const pocketFloorZ = pocketFloorMm(cutoutDepthFrame(params));

  const rawShapes: Shape3D[] = [];
  // A through cut is one tool from the fill top to below the underside, built
  // on a surface raised by `belowMm` and lowered after its clip: a second
  // prism under an ordinary pocket would share its side walls, and coplanar
  // faces between tools are where booleans go non-manifold.
  const throughSurfaceZ = solidSurfaceZ + belowMm;
  const throughRaw: Shape3D[] = [];
  const throughTags: number[] = [];
  // Per-cutout color face tag, aligned 1:1 with rawShapes. Applied AFTER the
  // interior clip (its intersect boolean regenerates faces and drops any origin
  // set beforehand), so it's carried alongside rather than stamped here. Every
  // cutout is tagged (colored or not), so recoloring stays a pure read-side
  // change that never regenerates geometry.
  const rawTags: number[] = [];
  // Cavity tool indices per cutout id — floor-embossed labels are carved OUT
  // of their owning cavity tool rather than fused (see carveLabelFromCavities).
  const cavityIndices = new Map<string, number[]>();
  const cavityTag = (cutout: Cutout): number =>
    cutoutColorTag(colorOrdinal.get(cutoutUnitKey(cutout)) ?? 0);
  const pushRaw = (shape: Shape3D, tag: number, ownerId?: string): void => {
    if (ownerId !== undefined) {
      const list = cavityIndices.get(ownerId);
      if (list) list.push(rawShapes.length);
      else cavityIndices.set(ownerId, [rawShapes.length]);
    }
    rawShapes.push(shape);
    rawTags.push(tag);
  };

  // Where pockets open onto the floor of a shallower pocket around them, so
  // each tool below is built with its chamfer where the pocket really opens.
  const nested = planNestedOpenings(params.cutouts, solidSurfaceZ);
  const sunkOf = (id: string): SunkMouth | undefined => nested.sunk.get(id);

  // Array masters expand into one cut per instance first — the grouped path
  // expands its own members inside `buildGroupedCutouts`. A text element is
  // caption only: it stays in the label loop below but contributes no cavity
  // tool, which is what keeps grouping text with shapes purely spatial.
  const plan = planCutoutCuts(params.cutouts, params, { through: belowMm > 0 });
  for (const unit of plan) {
    if (unit.kind === 'group') continue;
    const { cutout } = unit;
    if (unit.through) {
      const spec = { ...cutout, cutDepth: throughSurfaceZ };
      const shapes = cutout.array
        ? buildArrayUngroupedCutouts(spec, throughSurfaceZ, originX, originY, sunkOf)
        : [buildUngroupedCutout(spec, throughSurfaceZ, originX, originY, sunkOf(cutout.id))];
      for (const shape of shapes) {
        if (!shape) continue;
        throughRaw.push(shape);
        throughTags.push(cavityTag(cutout));
      }
      continue;
    }
    if (cutout.array) {
      for (const s of buildArrayUngroupedCutouts(cutout, solidSurfaceZ, originX, originY, sunkOf)) {
        pushRaw(s, cavityTag(cutout), cutout.id);
      }
    } else {
      const shape = buildUngroupedCutout(
        cutout,
        solidSurfaceZ,
        originX,
        originY,
        sunkOf(cutout.id)
      );
      if (shape) pushRaw(shape, cavityTag(cutout), cutout.id);
    }
  }

  // Groups whose boolean built nothing: their open sides must not cut a
  // channel out of a cavity that does not exist.
  const emptyGroupOwners = new Set<string>();
  for (const unit of plan) {
    if (unit.kind !== 'group') continue;
    const groupMembers = unit.members;
    // One entry per copy of a repeated group; a plain group yields one.
    const indices: number[] = [];
    for (const shape of buildGroupedCutouts(
      groupMembers,
      solidSurfaceZ,
      originX,
      originY,
      sunkOf
    )) {
      indices.push(rawShapes.length);
      // All members share a groupId -> one unit, one color for the merged cavity.
      pushRaw(shape, cavityTag(groupMembers[0]));
    }
    // Every member points at every copy, so a floor-embossed label carves out
    // of whichever copy it sits over (`carveLabelFromCavities` filters by
    // bounds), exactly as an ungrouped repeat's instances already do.
    if (indices.length > 0) {
      for (const m of groupMembers) cavityIndices.set(m.id, indices);
    } else {
      for (const m of groupMembers) emptyGroupOwners.add(m.id);
    }
  }

  // Registered under the pocket like its own tool, so a floor label carves the
  // flare too rather than having its glyphs cut away by it.
  for (const { opening, shape } of buildNestedEntryFlares(
    nested.flares,
    solidSurfaceZ,
    originX,
    originY
  )) {
    pushRaw(shape, cavityTag(opening.colorOwner), opening.ownerId);
  }

  // Per-cutout label text, placed by the 9-point anchor: the outer anchors
  // land on the bin top beside the cutout, `center` lands on the recess floor
  // inside it. The design-level mode picks engrave (cut into the surface),
  // emboss (raised above it) or flat (level with it); `cutoutLabelMode` says
  // where each degrades. Engraved text joins the cut pile; top-surface embossed
  // and flat text is collected separately for fusing; floor embossed text is
  // carved out of its cavity tool.
  // Group op per groupId, keyed off the first member in cutouts order — the
  // same member buildGroupedCutouts reads it from.
  const groupOps = new Map<string, GroupOp>();
  for (const c of labelable) {
    if (c.groupId !== null && !groupOps.has(c.groupId)) {
      groupOps.set(c.groupId, c.groupOp ?? DEFAULT_GROUP_OP);
    }
  }

  const rawFuseShapes: Shape3D[] = [];
  for (const master of labelable) {
    if (!isCutoutEngraveMode(master)) continue;
    // A repeat with a label list engraves once per instance, each with its own
    // word; without one it engraves once beside the master, which is what every
    // design stored before the list existed already prints.
    for (const cutout of labelledInstances(master)) {
      const label = cutout.label.trim();
      if (label === '') continue;
      // Non-union groups (subtract/intersect/exclude) can hollow a member's
      // footprint out of the final cavity, so a member-footprint floor guess may
      // point at solid material. Only union cavities keep member floors intact.
      // A leaned pocket's floor is tilted and laterally shifted, and a
      // cradle's is an arc, so the flat recess-floor Z guess is wrong for both:
      // their labels stay on the top.
      const floor: LabelFloor = isThroughCut(cutout, params)
        ? 'open'
        : (cutout.groupId === null || groupOps.get(cutout.groupId) === 'union') &&
            resolveCutoutLeanDeg(cutout) === 0 &&
            !isCradle(cutout)
          ? 'recess'
          : 'top';
      const textShape = buildCutoutLabel(
        cutout,
        label,
        params.textDefaults,
        solidSurfaceZ,
        originX,
        originY,
        innerW,
        innerD,
        floor,
        master.array,
        pocketFloorZ
      );
      if (!textShape) continue;
      // Label text is its own color zone — tag it TEXT so an engraved label
      // sharing the cut pile doesn't inherit its cutout's cavity color.
      // Cavity lookup stays on the MASTER id: every instance's tool registers
      // under it, and `carveLabelFromCavities` filters the list by bounds so
      // these glyphs only carve the cavity they actually sit over.
      if (textShape.op === 'fuse') rawFuseShapes.push(textShape.solid);
      else if (textShape.op === 'carve')
        carveLabelFromCavities(textShape.solid, cavityIndices.get(master.id), rawShapes, cut);
      else if (textShape.op === 'imprint') {
        setShapeOrigin(textShape.solid, FeatureTag.TEXT);
        carveLabelFromCavities(textShape.solid, cavityIndices.get(master.id), rawShapes, fuse);
      } else pushRaw(textShape.solid, FeatureTag.TEXT);
    }
  }

  if (rawShapes.length === 0 && rawFuseShapes.length === 0 && throughRaw.length === 0) {
    return { cutTools: [], fuseTools: [] };
  }

  // Clip each tool individually to the bin interior so cutouts extending past
  // the walls don't punch through them. Shapes that fail to clip are skipped
  // rather than poisoning the whole set. Cut tools live at or below the bin top,
  // so a box spanning the fill height contains them. Embossed text rises ABOVE
  // the top, so its clip box must be tall enough to keep the raised geometry —
  // an interior-height box would shear it off.
  const cutTools = clipToInterior(
    rawShapes,
    innerW,
    innerD,
    solidSurfaceZ,
    rawTags,
    interiorTaper,
    pocketFloorZ
  );
  if (!interiorTaper) {
    const frame = { innerW, innerD, solidSurfaceZ, pocketFloorZ, wallHeight, originX, originY };
    cutTools.push(...buildKnifeBreachChannels(params, frame, cavityTag));
    cutTools.push(...buildOpenSideChannels(params, frame, cavityTag, emptyGroupOwners));
  }
  const fuseTools =
    rawFuseShapes.length > 0
      ? clipToInterior(
          rawFuseShapes,
          innerW,
          innerD,
          solidSurfaceZ + params.textDefaults.depth + CUTOUT_BOOLEAN_EPSILON,
          rawFuseShapes.map(() => FeatureTag.TEXT),
          interiorTaper
        )
      : [];
  if (throughRaw.length === 0) return { cutTools, fuseTools };
  const throughTools = clipToInterior(throughRaw, innerW, innerD, throughSurfaceZ, throughTags).map(
    (tool) => {
      const lowered = translate(tool, [0, 0, -belowMm]);
      tool.delete();
      return lowered;
    }
  );
  return { cutTools, fuseTools, throughTools };
}

/** Extra reach past any wall so a breach channel always exits the body (mm). */
const KNIFE_BREACH_REACH_MARGIN = 50;

/** The body frame every breach channel is positioned in. */
interface BreachFrame {
  readonly innerW: number;
  readonly innerD: number;
  readonly solidSurfaceZ: number;
  /** Where the pocket the channel leaves stops: see {@link pocketFloorMm}. */
  readonly pocketFloorZ: number;
  readonly wallHeight: number;
  readonly originX: number;
  readonly originY: number;
}

/**
 * A breach runs floor to rim: the pocket's own depth, the fill-to-top offset,
 * the collar and the stacking lip, plus the rim clearance so the cut clears the
 * lip's top face rather than grazing it.
 */
function breachHeight(params: BinParams, frame: BreachFrame, effectiveDepth: number): number {
  const collar = params.extraWallHeightMm ?? 0;
  return (
    effectiveDepth +
    (frame.wallHeight - frame.solidSurfaceZ) +
    collar +
    LIP_HEIGHT +
    CUT_RIM_CLEARANCE
  );
}

/**
 * A through cut has no floor, so a fillet at its bottom edge would leave a
 * rounded lip around the opening where it leaves the body.
 */
function withThroughScoopsOff(cutout: Cutout, params: BinParams): Cutout {
  if (!isThroughCut(cutout, params)) return cutout;
  const { scoopRadiusW: _w, scoopRadiusD: _d, scoopEdges: _e, finger: _f, ...rest } = cutout;
  return rest;
}

/**
 * A pocket that opens a wall loses its scoop: the channel carries the floor
 * out flat from the shape's centre, so a fillet on any edge would leave a hump
 * where the flat floor meets the curve. Every member of an open group loses
 * it too, since the group's cavity is one fused solid.
 */
function withOpenSideScoopsOff(cutout: Cutout, params: BinParams): Cutout {
  const open =
    cutout.groupId === null
      ? effectiveOpenSides(cutout, params).length > 0
      : params.cutouts.some(
          (c) => c.groupId === cutout.groupId && effectiveOpenSides(c, params).length > 0
        );
  if (!open) return cutout;
  const { scoopRadiusW: _w, scoopRadiusD: _d, scoopEdges: _e, finger: _f, ...rest } = cutout;
  return rest;
}

/**
 * Open-side channels: each opening pocket's cross-section at the wall it
 * names, continued straight out through that wall. Open to the top, the
 * channel runs from the pocket floor up through the rim, collar and stacking
 * lip so a part drops in and slides out; as a tunnel it stops at the fill
 * surface, so the wall above holds the part captive and the lip stays whole.
 *
 * Deliberately NOT passed through `clipToInterior`, since breaching the wall
 * is the point. Planned by `openSideChannels`, which the lip-gap plan and the
 * overlay read too, so a rail never yields to a notch that was not cut. The
 * tapered host is refused at the call site, where the knife breach is refused
 * for the same reason.
 */
function buildOpenSideChannels(
  params: BinParams,
  frame: BreachFrame,
  cavityTag: (cutout: Cutout) => number,
  emptyOwners: ReadonlySet<string> = new Set(),
  onlyThroughTop = false
): Shape3D[] {
  const channels: Shape3D[] = [];
  const byId = new Map(params.cutouts.map((c) => [c.id, c]));
  for (const ch of openSideChannels(params, emptyOwners)) {
    if (onlyThroughTop && ch.tunnel) continue;
    const owner = byId.get(ch.ownerId);
    // A mesh imprint's channel is cut with the imprint, in the mesh domain.
    if (!owner || owner.shape === 'mesh') continue;
    const effectiveDepth = Math.min(ch.cutDepth, frame.solidSurfaceZ - frame.pocketFloorZ);
    if (effectiveDepth <= 0) continue;
    const height = ch.tunnel ? effectiveDepth : breachHeight(params, frame, effectiveDepth);
    if (ch.cradle) {
      for (const tool of cradleChannels(ch, frame, params.wallThickness, effectiveDepth, height)) {
        setShapeOrigin(tool, cavityTag(owner));
        channels.push(tool);
      }
      continue;
    }
    const outline = openSideChannelOutline(ch, {
      innerW: frame.innerW,
      innerD: frame.innerD,
      wallThickness: params.wallThickness,
    }).map(([x, y]): [number, number] => [frame.originX + x, frame.originY + y]);
    let pen = draw(outline[0]);
    for (let i = 1; i < outline.length; i++) pen = pen.lineTo(outline[i]);
    const prism = sketch(pen.close(), 'XY').extrude(height);
    const positioned = translate(prism, [0, 0, frame.solidSurfaceZ - effectiveDepth]);
    prism.delete();
    setShapeOrigin(positioned, cavityTag(owner));
    channels.push(positioned);
  }
  return channels;
}

/**
 * A cradle's channel tools: its arc carried from where the pocket's clipped
 * tool ends out past the wall. Starting at the pocket's end rather than its
 * centre keeps the two tools from sharing the arc, since coincident curved
 * faces are what leave a boolean non-manifold.
 *
 * Only the rectangular interior clips the pocket, so on a custom shape it can
 * run on under the wall it opens. There it already cuts the arc below the
 * fill, and a flat-sided block takes the wall above.
 */
function cradleChannels(
  ch: OpenSideChannel,
  frame: BreachFrame,
  wallThickness: number,
  depth: number,
  height: number
): Shape3D[] {
  const alongX = ch.side === 'left' || ch.side === 'right';
  const inner = alongX ? frame.innerW : frame.innerD;
  const { dir, face, far } = openSideChannelRun(ch, {
    innerW: frame.innerW,
    innerD: frame.innerD,
    wallThickness,
  });
  const end = Math.min(Math.max(ch.edge, 0), inner);
  const wallInner = face - dir * wallThickness;
  const along = alongX ? frame.originX : frame.originY;
  const across = (alongX ? frame.originY : frame.originX) + (ch.lo + ch.hi) / 2;
  const width = ch.hi - ch.lo;
  const tools: Shape3D[] = [];
  if (dir * (far - end) > 0) {
    const run = buildCradleRun({
      alongX,
      from: along + Math.min(end, far),
      to: along + Math.max(end, far),
      across,
      width,
      depth,
      topZ: height,
      baseZ: frame.solidSurfaceZ - depth,
    });
    if (run) tools.push(run);
  }
  const above = height - depth;
  if (dir * (end - wallInner) > 0 && above > 0) {
    const from = wallInner - dir * COPLANAR_MARGIN;
    const to = dir * (end - far) > 0 ? far : end;
    const length = Math.abs(to - from);
    const mid = along + (from + to) / 2;
    tools.push(
      box(alongX ? length : width, alongX ? width : length, above, {
        at: [alongX ? mid : across, alongX ? across : mid, frame.solidSurfaceZ + above / 2],
      })
    );
  }
  return tools;
}

/**
 * The breach channels a split bin's freshly built lip has to be cut with: the
 * body already carries its half from the pipeline, and a lip fused on
 * afterwards would seal every open-top channel and knife exit back up. Same
 * tools, same body-local frame, so `splitBinBuilder` shifts them exactly as it
 * shifts the wall-cutout tools. Tunnels stop below the lip and are left out.
 */
export function buildLipBreachChannels(
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number
): Shape3D[] {
  if (!params.base.solid) return [];
  const solidSurfaceZ = wallHeight - params.cutoutConfig.topOffset;
  if (solidSurfaceZ <= 0) return [];
  const frame: BreachFrame = {
    innerW,
    innerD,
    solidSurfaceZ,
    pocketFloorZ: pocketFloorMm(cutoutDepthFrame(params)),
    wallHeight,
    originX: -innerW / 2,
    originY: -innerD / 2,
  };
  const tag = (): number => 0;
  const visible = {
    ...params,
    cutouts: params.cutouts.filter((c) => c.hidden !== true && c.shape !== 'mesh'),
  };
  // The body learned which groups' booleans built nothing while cutting its
  // cavities; the lip has to find out the same way, or it would breach over a
  // cavity that is not there. Only groups that open a wall are rebuilt.
  const emptyOwners = new Set<string>();
  const seen = new Set<string>();
  for (const c of visible.cutouts) {
    if (c.groupId === null || seen.has(c.groupId)) continue;
    seen.add(c.groupId);
    const members = visible.cutouts.filter((m) => m.groupId === c.groupId);
    if (!members.some((m) => effectiveOpenSides(m, visible).length > 0)) continue;
    const built = buildGroupedCutouts(members, solidSurfaceZ, frame.originX, frame.originY);
    if (built.length === 0) for (const m of members) emptyOwners.add(m.id);
    for (const shape of built) shape.delete();
  }
  return [
    ...buildKnifeBreachChannels(visible, frame, tag),
    ...buildOpenSideChannels(visible, frame, tag, emptyOwners, true),
  ];
}

/**
 * Open-end channels for `knifeSlot` cutouts: a straight continuation of the
 * slot from its open end out through the perimeter wall, floor-level up
 * through the rim, collar and stacking lip, so the bolster stops at the block
 * face and the handle lies level past it.
 *
 * Deliberately NOT passed through `clipToInterior` — breaching the wall is the
 * point. Restricted to ungrouped, axis-aligned, untapered hosts: a boolean
 * group makes the final cavity unknowable here, a rotated exit would need an
 * angled lip-gap plan the lid machinery doesn't model (gotcha #19), and the
 * tapered envelope has no straight wall to exit square through.
 */
function buildKnifeBreachChannels(
  params: BinParams,
  frame: BreachFrame,
  cavityTag: (cutout: Cutout) => number
): Shape3D[] {
  const { innerW, innerD, solidSurfaceZ, originX, originY } = frame;
  const channels: Shape3D[] = [];
  for (const master of params.cutouts) {
    if (master.shape !== 'knifeSlot' || master.groupId !== null) continue;
    const openEnd = (master.knife ?? DEFAULT_KNIFE_SPEC).openEnd;
    if (openEnd === undefined) continue;
    const instances = master.array ? expandCutoutArray(master) : [master];
    for (const cutout of instances) {
      if (cutout.rotation % 90 !== 0) continue;
      const effectiveDepth = Math.min(cutout.cutDepth, solidSurfaceZ - frame.pocketFloorZ);
      if (effectiveDepth <= 0) continue;
      const r = slotCornerRadius(cutout.width, cutout.depth);
      const reach = innerW + innerD + KNIFE_BREACH_REACH_MARGIN;
      // Overlap the stadium's end cap (start at width/2 - r) so the union has
      // no seam; the cap's semicircle lies inside the channel's square end.
      const nearEdge = cutout.width / 2 - r;
      const centerX = (nearEdge + reach / 2) * (openEnd === 'end' ? 1 : -1);
      const height = breachHeight(params, frame, effectiveDepth);
      let shape: Shape3D = box(reach, cutout.depth, height, { at: [centerX, 0, height / 2] });
      if (cutout.rotation !== 0) {
        const rotated = rotate(shape, -cutout.rotation, { axis: [0, 0, 1] });
        shape.delete();
        shape = rotated;
      }
      const positioned = translate(shape, [
        originX + cutout.x + cutout.width / 2,
        originY + cutout.y + cutout.depth / 2,
        solidSurfaceZ - effectiveDepth,
      ]);
      shape.delete();
      setShapeOrigin(positioned, cavityTag(master));
      channels.push(positioned);
    }
  }
  return channels;
}

/** Stamps `tag` on every face except the glyph faces a flat label imprinted. */
function tagKeepingText(shape: Shape3D, tag: number): void {
  const before = getFaceOrigins(shape);
  const text = before ? [...before].filter(([, o]) => o === FeatureTag.TEXT).map(([h]) => h) : [];
  setShapeOrigin(shape, tag);
  const after = getFaceOrigins(shape);
  if (!after) return;
  for (const hash of text) if (after.has(hash)) after.set(hash, FeatureTag.TEXT);
}

/**
 * Intersect each shape with an interior box from `floorZ` up to `boxHeight`,
 * consuming the inputs. Tools that fail to clip are dropped rather than
 * poisoning the whole set.
 *
 * `tags` (aligned 1:1 with `shapes`) is stamped onto each clipped result via
 * `setShapeOrigin`. It MUST be applied here, after the intersect — the boolean
 * regenerates the tool's faces, so an origin set on the input shape is lost.
 */
function clipToInterior(
  shapes: Shape3D[],
  innerW: number,
  innerD: number,
  boxHeight: number,
  tags?: readonly number[],
  taper?: InteriorTaper,
  floorZ = 0
): Shape3D[] {
  if (shapes.length === 0) return [];
  // A fill thinner than the floor every pocket keeps has no room for one.
  if (boxHeight - floorZ <= 1e-6) {
    for (const s of shapes) s.delete();
    return [];
  }
  let clipBoundary: Shape3D;
  try {
    // A tapered bin's wall narrows toward the floor, so the prism below is the
    // wrong boundary: `innerW`/`innerD` are rim-anchored, leaving a pocket
    // flush with the interior edge only `wallThickness - flare` of material at
    // the base — negative for any flare wider than the wall. The lofted
    // envelope holds `wallThickness` at EVERY height instead, and is identical
    // to the prism above the band, so untapered bins are unaffected.
    //
    // Built at the origin because featuresStage translates the finished tools
    // by the asymmetric-overhang offset afterwards — baking the offset in here
    // too would shift the clip twice.
    clipBoundary = taper
      ? buildTaperedInnerEnvelope(
          taper.outerW,
          taper.outerD,
          taper.wallHeight,
          taper.wallThickness,
          taper.taper,
          boxHeight,
          0,
          0
        )
      : box(innerW, innerD, boxHeight - floorZ, { at: [0, 0, (boxHeight + floorZ) / 2] });
    if (taper && floorZ > 0) {
      const span = Math.max(taper.outerW, taper.outerD) * 2;
      const below = box(span, span, floorZ + 1, { at: [0, 0, (floorZ - 1) / 2] });
      const trimmed = unwrap(cut(clipBoundary, below));
      clipBoundary.delete();
      below.delete();
      clipBoundary = trimmed;
    }
  } catch (e) {
    for (const s of shapes) s.delete();
    throw e;
  }

  const clipped: Shape3D[] = [];
  try {
    for (let i = 0; i < shapes.length; i++) {
      const shape = shapes[i];
      try {
        const result = unwrap(intersect(shape, clipBoundary));
        const tag = tags?.[i];
        if (tag !== undefined) tagKeepingText(result, tag);
        clipped.push(result);
      } catch {
        // Individual clip failure: drop this tool but keep the rest.
      } finally {
        shape.delete();
      }
    }
  } finally {
    clipBoundary.delete();
  }
  return clipped;
}

/** How far above the fill a split caption's clip reaches, past any raised glyph (mm). */
const LABEL_CLIP_HEADROOM_MM = 20;

/** A cutout label solid plus how it must be applied to the bin. */
interface CutoutLabelShape {
  readonly solid: Shape3D;
  /**
   * `cut` engraves (bin top or recess floor), `fuse` embosses or lays flat
   * text on the bin top,
   * `carve` embosses on a recess floor: the solid must be subtracted from the
   * owning cavity tool instead of fused (see {@link carveLabelFromCavities}).
   * `imprint` lays flat text on a recess floor: the solid is fused into the
   * owning cavity tool, splitting the floor the tool leaves behind.
   */
  readonly op: 'cut' | 'fuse' | 'carve' | 'imprint';
}

/** Point-in-rounded-rect for a `2·hw × 2·hd` rect with corner radius `r`,
 *  centered at the origin. */
function roundedRectContains(lx: number, ly: number, hw: number, hd: number, r: number): boolean {
  const ax = Math.abs(lx);
  const ay = Math.abs(ly);
  if (ax > hw || ay > hd) return false;
  if (r <= 0) return true;
  const ex = ax - (hw - r);
  const ey = ay - (hd - r);
  if (ex <= 0 || ey <= 0) return true;
  return ex * ex + ey * ey <= r * r;
}

/**
 * Whether a point (in the cutout's local, unrotated frame, origin at its
 * center) lies inside the actual cavity footprint. Shape-aware so a label near
 * a bounding-box corner of a circle/polygon/path isn't mistaken for "over the
 * recess" and engraved at floor depth under solid fill. Degenerate polygons and
 * paths extrude as their bounding box (see the shape builders), so their
 * containment tests fall back to the same box.
 */
export function labelCenterInFootprint(cutout: Cutout, lx: number, ly: number): boolean {
  const hw = cutout.width / 2;
  const hd = cutout.depth / 2;
  switch (cutout.shape) {
    case 'circle':
      return hw > 0 && hd > 0 && (lx / hw) ** 2 + (ly / hd) ** 2 <= 1;
    case 'polygon': {
      const pts = regularPolygonPoints(
        clampPolygonSides(cutout.sides ?? DEFAULT_POLYGON_SIDES),
        cutout.width,
        cutout.depth
      );
      if (pts.length < 3) return Math.abs(lx) <= hw && Math.abs(ly) <= hd;
      return pointInPolyline(pts, lx, ly);
    }
    case 'trapezoid': {
      const outline = trapezoidOutline(cutout);
      return outline !== null && pointInPolyline(outline, lx, ly);
    }
    case 'slot':
    case 'knifeSlot':
      return roundedRectContains(lx, ly, hw, hd, slotCornerRadius(cutout.width, cutout.depth));
    case 'path': {
      const outline = pathCutoutOutline(cutout);
      if (!outline) return Math.abs(lx) <= hw && Math.abs(ly) <= hd;
      // A caption over an island lands on the surface the island keeps, measured
      // on the island as cut: the clearance strip round it is pocket floor.
      const islands = pathHoleCuts(cutout, clearedProfile(cutout).clearance, 0);
      return (
        pointInPolyline(outline, lx, ly) &&
        !islands.some((island) => pointInPolyline(island.base, lx, ly))
      );
    }
    case 'mesh':
      // The imported pocket floor is an arbitrary surface with no flat plane to
      // engrave into, so a mesh cutout's label always lands on the bin top.
      return false;
    case 'text':
      // A text element has no cavity, so its caption always lands on the
      // fill top — never on a recess floor.
      return false;
    case 'rectangle':
      return roundedRectContains(lx, ly, hw, hd, Math.min(cutout.cornerRadius, hw, hd));
  }
}

type LabelFloor = 'recess' | 'top' | 'open';

/**
 * True when a label's placed center sits inside the cutout's rotated footprint
 * (the `center` anchor, or an offset drag ending over the cavity). Such a label
 * lands on the recess floor: labels used to engrave at the fill top
 * unconditionally, so a center-anchored label's shallow cut sat entirely inside
 * the volume the cavity removes and vanished from the model.
 */
function labelOverCavity(
  cutout: Cutout,
  centerX: number,
  centerY: number,
  originX: number,
  originY: number
): boolean {
  const [lx, ly] = labelLocal(cutout, centerX, centerY, originX, originY);
  return labelCenterInFootprint(cutout, lx, ly);
}

/** A label centre in its cutout's own frame, the frame the tool is built in. */
function labelLocal(
  cutout: Cutout,
  centerX: number,
  centerY: number,
  originX: number,
  originY: number
): [number, number] {
  const dx = centerX - (originX + cutout.x + cutout.width / 2);
  const dy = centerY - (originY + cutout.y + cutout.depth / 2);
  // Localize with the inverse of the shape's world rotation —
  // buildUngroupedCutout rotates by -cutout.rotation, so invert with +rotation.
  const theta = (cutout.rotation * Math.PI) / 180;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [dx * c - dy * s, dx * s + dy * c];
}

/**
 * Subtract a floor-embossed label from its cutout's cavity tools, leaving the
 * glyphs standing on the recess floor once the cavity is cut from the bin.
 * Raised text inside a recess cannot go through the fuse pile: the boolean
 * stage fuses BEFORE it cuts, so fused glyphs would sit inside still-solid
 * fill and the cavity cut would shear them away. Consumes `text`; a failed
 * carve keeps the uncarved cavity and silently drops the label (matching
 * {@link buildCutoutLabel}'s silent-skip contract). A flat label passes `fuse`
 * instead: its prism stands on the tool's floor and splits it, so the floor the
 * cavity leaves is split along the glyph outlines.
 */
function boundsOverlap(a: Bounds3D, b: Bounds3D): boolean {
  return (
    a.xMin <= b.xMax &&
    a.xMax >= b.xMin &&
    a.yMin <= b.yMax &&
    a.yMax >= b.yMin &&
    a.zMin <= b.zMax &&
    a.zMax >= b.zMin
  );
}

function carveLabelFromCavities(
  text: Shape3D,
  indices: readonly number[] | undefined,
  rawShapes: Shape3D[],
  op: typeof cut | typeof fuse
): void {
  try {
    const textBounds = getBounds(text);
    for (const i of indices ?? []) {
      // Array instances all register under the master's id, but the glyphs
      // occupy a single world location — skip tools the text can't touch so
      // spaced instances don't pay (or risk) a pointless boolean. Every
      // OVERLAPPING tool must be carved, though: an uncarved overlapping
      // cavity would erase the standing text when it is subtracted.
      if (!boundsOverlap(textBounds, getBounds(rawShapes[i]))) continue;
      try {
        // brepjs `cut` never consumes its operands (callers delete inputs
        // themselves — see lightweightBaseBuilder), so reusing `text` across
        // iterations is safe.
        const carved = unwrap(op(rawShapes[i] as ValidSolid, text as ValidSolid));
        if (carved !== rawShapes[i]) {
          rawShapes[i].delete();
          rawShapes[i] = carved;
        }
      } catch {
        // Keep the uncarved cavity; this label is silently skipped.
      }
    }
  } finally {
    text.delete();
  }
}

/** Through-cut would punch the floor, so it engraves. */
function cutoutLabelMode(mode: TextMode): 'engrave' | 'emboss' | 'flat' {
  return mode === 'emboss' || mode === 'flat' ? mode : 'engrave';
}

/**
 * Label text for a cutout: on the bin top beside it (outer anchors) or on the
 * recess floor inside it (`center` anchor, see {@link labelOverCavity}).
 * `floor` decides what a label over the cavity lands on: the recess floor, the
 * fill top (members of non-union groups, whose final cavity may not contain
 * the member's footprint, and leaning pockets), or nothing at all over a
 * through cut, which has neither.
 *
 * The side picker is interpreted in WORLD coordinates (top = +Y, etc.); text
 * reads left-to-right in world XY regardless of cutout rotation. The cutout
 * AABB used for placement IS rotation-aware so labels never overlap a rotated
 * cutout's footprint — `cutoutWorldAabb()` projects the four rotated corners
 * and takes their min/max.
 *
 * The design-level mode selects `engrave` (recessed, returned with `op: 'cut'`),
 * `emboss` (raised, returned with `op: 'fuse'` on the bin top, `op: 'carve'`
 * on a recess floor) or `flat` (`op: 'fuse'`, bin top only). See
 * {@link cutoutLabelMode} for the fallbacks.
 *
 * Placement (side gap + rotation-aware AABB) is delegated to
 * `cutoutLabelPlacement` so the 2D editor preview tracks this engraving.
 * Returns `null` when there's no room or the minimum font size won't fit —
 * better a silent skip than a visually broken engraving.
 */
function buildCutoutLabel(
  cutout: Cutout,
  label: string,
  textDefaults: BinParams['textDefaults'],
  solidSurfaceZ: number,
  originX: number,
  originY: number,
  innerW: number,
  innerD: number,
  floor: LabelFloor,
  repeat: CutoutArrayConfig | undefined,
  pocketFloorZ: number
): CutoutLabelShape | null {
  // A text element's caption centers on its own box regardless of stray
  // anchor/offset fields in a hand-authored file — the editor offers neither.
  const placed = withCenteredTextPlacement(cutout);
  const placement = cutoutLabelPlacement(placed, innerW, innerD, originX, originY);
  if (!placement) return null;
  const { centerX, centerY } = placement;
  // An explicit per-cutout size is a target: the band widens to the interior
  // and skips the repeat pitch cap, so the label prints at the asked-for size
  // (overlapping neighbours if it must — the editor warns) and shrinks only
  // when the bin itself cannot hold it. Auto-fit keeps the anchor band, capped
  // to the room one copy of a repeat owns so captions meet rather than print
  // over each other.
  const { availW, availD } = hasExplicitLabelSize(cutout)
    ? expandBandToInterior(placement, innerW, innerD, originX, originY)
    : fitLabelRoom(placement.availW, placement.availD, repeat);

  // Per-cutout style layers over the design-wide defaults, in step with the
  // label tab's own override handling. A text element is forced onto the fixed
  // path: its size is explicit by nature, and a hand-authored one that dropped
  // its style must not auto-fill the widened band.
  const resolved = resolveTextStyle(textDefaults, cutout.textStyle);
  const style =
    cutout.shape === 'text' && resolved.sizeMode !== 'fixed'
      ? { ...resolved, sizeMode: 'fixed' as const }
      : resolved;

  const overCavity = labelOverCavity(cutout, centerX, centerY, originX, originY);
  if (floor === 'open' && overCavity) return null;
  const mode = cutoutLabelMode(style.mode);
  const labelAt = (surfaceZ: number): CutoutLabelShape | null => {
    const onRecessFloor = surfaceZ < solidSurfaceZ;
    // A recess down to the pocket floor leaves only the plastic that protects
    // the base, which engraved or flat text would cut through: skip the label.
    if ((mode === 'engrave' || mode === 'flat') && surfaceZ <= pocketFloorZ + 1e-6) return null;

    return withScope((scope: DisposalScope): CutoutLabelShape | null => {
      const result = buildTextSolid(scope, {
        text: label,
        // A cutout label's position is decided by `cutoutLabelPlacement`, which
        // already resolved this cutout's own anchor and offset into the band
        // handed over as the host box. Letting the design-wide anchor apply again
        // would push the caption into a corner of that band and double-count the
        // nudge. The typographic fields (face, tracking, case, cut profile) DO
        // apply: a design's type reads the same everywhere, only the placement
        // mechanism differs.
        style: { ...style, mode, anchor: 'center', offset: ZERO_TEXT_OFFSET },
        availW,
        availD,
        centerX,
        centerY,
        // A flat label on a recess floor rides the cavity tool rather than the
        // body, so its prism stands on the floor inside the tool: lifted by its
        // own depth, its bottom face is the one that meets the floor.
        topZ: mode === 'flat' && onRecessFloor ? surfaceZ + flatTextPrismDepth(surfaceZ) : surfaceZ,
        depth: style.depth,
        hostThickness: surfaceZ,
        // A text element IS its text, so the element's rotation turns the
        // glyphs; other shapes rotate their cavity and carry a separate angle.
        angleDeg: cutout.shape === 'text' ? cutout.rotation : (cutout.textAngle ?? 0),
      });
      if (!result) return null;
      // Emboss below the fill top means "inside a recess" — reroute from the
      // fuse pile to the cavity carve so the raised text survives the cut pass.
      // Flat there imprints the cavity instead: fuses run before the cut that
      // opens the floor, so in the fuse pile the prism would sit inside solid
      // material and leave no outline.
      const op =
        result.op !== 'fuse' || !onRecessFloor ? result.op : mode === 'flat' ? 'imprint' : 'carve';
      return { solid: unwrap(clone(result.solid)), op };
    });
  };

  const floorZ = (depth: number): number =>
    solidSurfaceZ - Math.min(depth, Math.max(0, solidSurfaceZ - pocketFloorZ));
  const recess = floor === 'recess' && overCavity;
  const split = recess ? effectiveSplit(cutout) : null;
  if (!split) return labelAt(recess ? floorZ(cutout.cutDepth) : solidSurfaceZ);

  // On a split floor the caption sits on the floor under its centre, and where
  // it crosses the line each side's glyphs move to that side's floor: one plane
  // would bury them under the shallow floor or leave them hanging over the deep
  // one.
  const local = (x: number, y: number) => {
    const [px, py] = labelLocal(cutout, x, y, originX, originY);
    return { x: px, y: py };
  };
  const centreOnB = onSideB(split, local(centerX, centerY));
  const depthOn = (sideB: boolean): number => (sideB ? split.cutDepth : cutout.cutDepth);
  const clipToSide = (solid: Shape3D, sideB: boolean): Shape3D | null => {
    const prism = splitSidePrism(cutout, split, sideB, -1, solidSurfaceZ + LABEL_CLIP_HEADROOM_MM);
    const turned = rotate(prism, -cutout.rotation, { axis: [0, 0, 1] });
    prism.delete();
    const placed = translate(turned, [
      originX + cutout.x + cutout.width / 2,
      originY + cutout.y + cutout.depth / 2,
      0,
    ]);
    turned.delete();
    try {
      const clipped = intersect(solid, placed);
      if (!isOk(clipped)) return null;
      if (getSolids(clipped.value).length > 0) return clipped.value;
      clipped.value.delete();
      return null;
    } finally {
      solid.delete();
      placed.delete();
    }
  };
  const first = labelAt(floorZ(depthOn(centreOnB)));
  if (!first) {
    // The centre's side has no floor to carry text; the glyphs over the other
    // side's floor still print there.
    const other = labelAt(floorZ(depthOn(!centreOnB)));
    const kept = other ? clipToSide(other.solid, !centreOnB) : null;
    return kept && other ? { solid: kept, op: other.op } : null;
  }
  const box = getBounds(first.solid);
  const corners = [
    local(box.xMin, box.yMin),
    local(box.xMax, box.yMin),
    local(box.xMax, box.yMax),
    local(box.xMin, box.yMax),
  ];
  if (corners.every((p) => onSideB(split, p) === centreOnB)) return first;

  const second = labelAt(floorZ(depthOn(!centreOnB)));
  const near = clipToSide(first.solid, centreOnB);
  const far = second ? clipToSide(second.solid, !centreOnB) : null;
  if (!near || !far) {
    const only = near ?? far;
    return only ? { solid: only, op: first.op } : null;
  }
  const joined = fuse(near, far);
  near.delete();
  far.delete();
  return isOk(joined) ? { solid: joined.value, op: first.op } : null;
}
