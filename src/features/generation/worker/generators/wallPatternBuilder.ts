/**
 * Wall pattern geometry builder for Gridfinity bins.
 *
 * Builds per-wall hex pattern compounds with individual caching and
 * optional cutout clipping. NOT a FeatureBuilder — wall patterns have
 * per-wall caching, a separate pattern template cache, and cutout
 * clipping logic that don't fit the single cacheKey/build interface.
 *
 * Called as a special case after the generic feature runner in featuresStage.
 *
 * Sub-modules:
 *   - `wallPatternTypes`     — shared interfaces + cache name constants
 *   - `wallPatternCompound`  — per-wall hex compound construction + caching
 *   - `wallPatternClips`     — cutout/handle/ramp clipping passes
 *
 * The clip-set assembly (`computeWallClipContext` / `computeWallClips`) is
 * shared with `kumikoWrapBuilder` so wrapped-lattice patterns compose with
 * cutouts/handles/text/divider junctions through the exact same border rules.
 */

import { drawPolysides, drawRoundedRectangle, rotate, unwrap, clone, translate } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { PipelineContext } from './pipeline/types';
import { shapeDescriptorKey } from './patterns';
import type { ShapeDescriptor } from './patterns';
import { LIP_HEIGHT, LIP_TAPER_WIDTH, CUT_RIM_CLEARANCE } from './generatorConstants';
import { sketch } from './meshUtils';
import { buildCacheKey, quantize, compactKey } from './cacheKeyUtils';
import { checkCancelled } from './utils/abort';
import {
  getFeatureCache,
  setFeatureCache,
  getPatternTemplateCache,
  setPatternTemplateCache,
} from './shapeCache';
import {
  getPatternDescriptors,
  CUTOUT_BORDER_WIDTH,
  getExpandedCutoutDimensions,
} from './wallPatterns';
import {
  computeRampZones,
  computeDividerJunctionZones,
  computeWallPatternInputs,
} from './dividerBlendBuilder';
import type { WallPatternInputs } from './dividerBlendBuilder';
import { cutoutFrame } from './wallCutoutPaths';
import { FeatureTag } from './featureTags';
import { collectOrigins } from './pipeline/collectOrigins';
import {
  buildHandleWallDefs,
  computeHandleHoleGeometry,
  computeWallHandleSegments,
} from '@/shared/utils/handleCutoutClip';
import type { HandleSegment, HandleWallDef } from '@/shared/utils/handleCutoutClip';
import { computeMultiHandleOffsets } from '@/shared/utils/handleLayout';
import { getSlotFreeWalls } from '@/shared/utils/slotFreeWalls';
import type { SlotFreeWalls } from '@/shared/utils/slotFreeWalls';
import { isPartialMask } from '@/shared/utils/cellMask';
import {
  resolveCutoutCornerRadii,
  resolveCutoutDrop,
  resolveCutoutSpan,
} from '@/shared/utils/wallCutoutPosition';
import { resolvePolygonSideGeometry } from './maskPolygonEdges';
import { pitchFromParams } from './gridPitch';
import {
  WALL_PATTERN_CLIPPED_CACHE,
  type CutoutClipParams,
  type HandleClipParams,
  type RampZoneClipParams,
  type WallPatternClips,
} from './wallPatternTypes';
import type { WallPatternDescriptor } from './wallPatterns';
import { buildClippedWallPattern } from './wallPatternCompound';
import { lowFrontKey } from './lowFrontBuilder';
import { lowFrontWallBox, resolveLowFront } from '@/shared/utils/lowFrontPlan';
import type { LowFrontPlan } from '@/shared/utils/lowFrontPlan';
import { planForContext } from './wallLabelSlotBuilder';
import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import { resolveWallLabelSlots } from '@/shared/utils/wallLabelSlotPlan';
import { computeWallTextLayouts } from './wallTextLayout';
import type { WallTextLayout } from './wallTextLayout';
import type { BinParams } from '@/shared/types/bin';
import { plateThicknessMm } from '@/shared/types/bin';
import type { BinDimensions } from './pipeline/types';
import {
  resolveSlideGeometry,
  slideInputFromDims,
  slidePatternKeepOut,
} from '@/shared/utils/slideGeometry';

/**
 * How far a pattern's prisms run each way from the wall's inner face. The inward
 * part stops growing with a thick wall, or it would reach the divider behind it.
 */
function stampReachMm(wallThickness: number): {
  readonly outward: number;
  readonly inward: number;
} {
  const plate = plateThicknessMm(wallThickness);
  return { outward: wallThickness + plate, inward: 2 * plate };
}

/** The turn of a side wall points its prisms into the bin; the front and the back point out. */
const reachBehindWall = (
  { side }: WallPatternDescriptor,
  { outward, inward }: ReturnType<typeof stampReachMm>
): number => (side === 'left' || side === 'right' ? outward : inward);

/**
 * Build the extruded 2D element stamped at each pattern center.
 *   polygon → regular prism (optionally z-rotated, e.g. diamond at 45°)
 *   rect    → rounded-rectangle prism (vertical slots)
 */
export function buildShapeTemplate(descriptor: ShapeDescriptor, cutDepth: number): Shape3D {
  if (descriptor.kind === 'rect') {
    return sketch(
      drawRoundedRectangle(descriptor.width, descriptor.height, descriptor.cornerRadius),
      'XY'
    ).extrude(cutDepth);
  }
  const solid = sketch(drawPolysides(descriptor.radius, descriptor.sides), 'XY').extrude(cutDepth);
  if (!descriptor.rotation) return solid;
  const rotated = rotate(solid, descriptor.rotation, { axis: [0, 0, 1] });
  solid.delete();
  return rotated;
}

/** Wall identity + clip anchoring info shared by stamp and kumiko callers. */
export interface WallClipTarget {
  readonly side: 'front' | 'back' | 'left' | 'right';
  readonly wallSpan: number;
  readonly allowClip: boolean;
}

/** Hoisted, wall-agnostic inputs for per-wall clip assembly. */
export interface WallClipContext {
  readonly clipExtrudeDepth: number;
  readonly clipOvershoot: number;
  readonly isPolygon: boolean;
  readonly wallPatternInputs: WallPatternInputs | undefined;
  readonly handleWallDefForSide: ReadonlyMap<string, HandleWallDef>;
  readonly slotFreeWalls: SlotFreeWalls;
  readonly wallTextBySide: ReadonlyMap<string, WallTextLayout>;
  readonly textWallDefForSide: ReadonlyMap<string, HandleWallDef>;
  readonly lowFront: LowFrontPlan | null;
}

/** Per-wall clip payload + its contribution to the clipped cache key. */
export interface WallClipSet extends WallPatternClips {
  /** True when the expanded cutout consumes the whole wall — emit no pattern. */
  readonly skipWall: boolean;
  /** Combined cutout/handle/ramp/text cache-key fragment for this wall. */
  readonly keyPart: string;
}

/**
 * Compute the wall-agnostic clip inputs once per generation: clip box depth,
 * handle/text wall defs, and divider traversals. Shared across all walls
 * (and across the stamp/kumiko builders).
 */
export function computeWallClipContext(
  params: BinParams,
  dim: BinDimensions,
  cutDepth: number
): WallClipContext {
  const { innerW, innerD, hasLip } = dim;
  const lipOverhang = hasLip ? LIP_TAPER_WIDTH : 0;
  const maxThickness = Math.max(params.wallThickness, params.compartments.thickness);
  // Clip boxes must be at least as deep as the hex prism extrusion (cutDepth)
  // so they fully envelop hex prisms at junction/cutout boundaries.
  const clipExtrudeDepth = Math.max((maxThickness + lipOverhang) * 2 + 1, cutDepth + 1);
  const clipOvershoot = dim.collarHeight + (hasLip ? LIP_HEIGHT : 0) + CUT_RIM_CLEARANCE;

  // Build handle wall defs for clip positioning. Polygon bins use the
  // outermost edge per cardinal (matches handleBuilder), so clip boxes land
  // on the actual handle cutout location rather than the AABB wall center.
  const cellMask = params.cellMask;
  const isPolygon = isPartialMask(cellMask);

  // Hoisted: dividers and outer cutouts are wall-agnostic, so computing
  // them once and reusing across all 4 walls saves 6 redundant traversals
  // per generation (ramp + junction × 4 walls − 2 baseline). Skip entirely
  // for polygon bins since ramp/junction zones are unused on that path.
  const wallPatternInputs = isPolygon
    ? undefined
    : computeWallPatternInputs(params, cutoutFrame(params, dim));
  const handleWallDefs: readonly HandleWallDef[] = !params.handles.enabled
    ? []
    : isPolygon
      ? (['front', 'back', 'left', 'right'] as const)
          .map((side) => {
            const geom = resolvePolygonSideGeometry(
              cellMask,
              pitchFromParams(params),
              params.wallThickness,
              side
            );
            return geom
              ? ({
                  side,
                  wallSpan: geom.wallSpan,
                  x: geom.x,
                  y: geom.y,
                  rotateZ: geom.rotateZ,
                } satisfies HandleWallDef)
              : null;
          })
          .filter((w): w is HandleWallDef => w !== null)
      : buildHandleWallDefs(innerW, innerD);
  const handleWallDefForSide = new Map(handleWallDefs.map((d) => [d.side, d]));

  // Wall text: the pattern is cleared behind each wall's fitted text
  // bbox. The solver returns [] for polygon bins, so this composes with the
  // polygon path below without extra guards. Positioning reuses the handle
  // wall-def convention, so rect bins need the defs even with handles off.
  const wallTextLayouts = computeWallTextLayouts(params, dim);
  const wallTextBySide = new Map<string, WallTextLayout>(wallTextLayouts.map((l) => [l.side, l]));
  // Built for wall TEXT originally, and now also for the sliding-tray rail's
  // keep-out. Gating them on text alone left the rail clip silently unbuildable
  // on every bin without text, which is nearly all of them.
  const needsWallDefs =
    wallTextLayouts.length > 0 ||
    params.slide.enabled ||
    resolveWallLabelSlots(params).enabled ||
    params.lowFront?.label !== undefined;
  const textWallDefs = needsWallDefs && !isPolygon ? buildHandleWallDefs(innerW, innerD) : [];
  const textWallDefForSide = new Map(textWallDefs.map((d) => [d.side, d]));

  return {
    clipExtrudeDepth,
    clipOvershoot,
    isPolygon,
    wallPatternInputs,
    handleWallDefForSide,
    slotFreeWalls: getSlotFreeWalls(params),
    wallTextBySide,
    textWallDefForSide,
    lowFront: resolveLowFront(params),
  };
}

/**
 * Assemble the cutout/handle/text/ramp clip set for one wall, plus the
 * combined cache-key fragment. `shapeRadius` is the pattern element's
 * bounding radius — junction clip borders expand to at least it so elements
 * can't bleed into divider walls.
 */
export function computeWallClips(
  params: BinParams,
  dim: BinDimensions,
  clipCtx: WallClipContext,
  wall: WallClipTarget,
  shapeRadius: number
): WallClipSet {
  const { innerW, innerD, interiorHeight, hasLip } = dim;
  const { clipExtrudeDepth, clipOvershoot, isPolygon } = clipCtx;
  const wallSpan = wall.wallSpan;

  // Polygon non-outermost edges: no cutout/handle/ramp lives there, so
  // emit pure pattern without any clip lookup. Prevents a cardinal-side
  // cutout/handle config from being projected onto an inner step wall.
  const cutoutCfg = wall.allowClip && params.walls.enabled ? params.walls[wall.side] : undefined;

  let cutWidth = 0;
  let userCutHeight = 0;
  let expandedWidth = 0;
  let expandedHeight = 0;
  if (cutoutCfg?.enabled) {
    cutWidth = resolveCutoutSpan(cutoutCfg, wallSpan);
    userCutHeight = resolveCutoutDrop(
      cutoutCfg,
      dim.wallHeight - plateThicknessMm(params.wallThickness)
    );

    const expanded = getExpandedCutoutDimensions(cutWidth, userCutHeight, CUTOUT_BORDER_WIDTH);
    expandedWidth = expanded.expandedWidth;
    expandedHeight = expanded.expandedHeight;
  }

  const skipWall = cutoutCfg?.enabled === true && expandedWidth >= wallSpan;

  const clip: CutoutClipParams | null = cutoutCfg?.enabled
    ? {
        cutoutCfg,
        cutWidth,
        userCutHeight,
        expandedWidth,
        expandedHeight,
        clipOvershoot,
        collarHeight: dim.collarHeight,
        clipExtrudeDepth,
        wallHeight: dim.wallHeight,
        wallSpan,
        wallShape: params.walls.shape,
        wallThickness: params.wallThickness,
        radii: resolveCutoutCornerRadii(params.walls, cutoutCfg, cutWidth),
      }
    : null;

  // Handle border clipping
  let handleClip: HandleClipParams | null = null;
  const handleWall = clipCtx.handleWallDefForSide.get(wall.side);
  // Legacy stored configs can lack a side, although the type names all four.
  const handleSides: Partial<typeof params.handles> = params.handles;
  if (
    wall.allowClip &&
    params.handles.enabled &&
    !(dim.isSlotted && !clipCtx.slotFreeWalls[wall.side]) &&
    handleWall &&
    handleSides[wall.side]?.enabled &&
    clipCtx.lowFront?.side !== wall.side &&
    !(wall.side === 'back' && params.label.enabled)
  ) {
    const side = params.handles[wall.side];
    const sideHeight = side.height ?? params.handles.height;
    const sideWidth = side.width ?? params.handles.width;

    const { centerZ: handleCenterZ, effectiveHeight: handleEffHeight } = computeHandleHoleGeometry(
      interiorHeight,
      sideHeight,
      params.handles.verticalPosition
    );

    if (handleEffHeight >= 1) {
      const baseSegments = computeWallHandleSegments(
        wallSpan,
        sideWidth,
        params.wallThickness,
        cutoutCfg
      );
      if (baseSegments && baseSegments.length > 0) {
        // Expand segments with multi-handle offsets
        const handleWidthMm = wallSpan * (sideWidth / 100);
        const offsets = computeMultiHandleOffsets(params.handles.count, wallSpan, handleWidthMm);
        const expandedSegments: HandleSegment[] = [];
        for (const handleOffset of offsets) {
          for (const seg of baseSegments) {
            expandedSegments.push({ offset: seg.offset + handleOffset, width: seg.width });
          }
        }
        if (expandedSegments.length > 0) {
          handleClip = {
            segments: expandedSegments,
            effectiveHeight: handleEffHeight,
            centerZ: handleCenterZ,
            clipExtrudeDepth,
            handleWall,
          };
        }
      }
    }
  }

  // Text border clipping — clear the pattern behind the fitted
  // text bbox (buildHandleClipBoxes adds CUTOUT_BORDER_WIDTH around it).
  let textClip: HandleClipParams | null = null;
  const textLayout = wall.allowClip ? clipCtx.wallTextBySide.get(wall.side) : undefined;
  const textWall = clipCtx.textWallDefForSide.get(wall.side);
  if (textLayout && textWall) {
    textClip = {
      segments: [{ offset: textLayout.centerU, width: textLayout.textW }],
      effectiveHeight: textLayout.textH,
      centerZ: textLayout.centerZ,
      clipExtrudeDepth,
      handleWall: textWall,
    };
  }

  // Sliding-tray rail keep-out. The pipeline fuses the rail and THEN pattern-
  // cuts, so without this the hex pattern carves the rail away entirely.
  let slideClip: HandleClipParams | null = null;
  const slideWall = clipCtx.textWallDefForSide.get(wall.side);
  if (wall.allowClip && params.slide.enabled && slideWall) {
    const keepOut = slidePatternKeepOut(
      resolveSlideGeometry(slideInputFromDims(params, dim, isPolygon)),
      wall.side
    );
    if (keepOut) {
      // `buildHandleClipBoxes` adds CUTOUT_BORDER_WIDTH, which is not enough on
      // its own: a hex prism with a radius larger than the border bleeds past
      // it and back into the rail. Same reason divider junction clips use
      // max(CUTOUT_BORDER_WIDTH, shapeRadius) — inflate by the radius here so
      // the band scales with the pattern.
      const bleed = 2 * Math.max(CUTOUT_BORDER_WIDTH, shapeRadius);
      slideClip = {
        segments: [{ offset: 0, width: keepOut.width + bleed }],
        effectiveHeight: keepOut.height + bleed,
        centerZ: keepOut.centerZ,
        clipExtrudeDepth,
        handleWall: slideWall,
      };
    }
  }

  // Label slots: the boss is fused and the socket cut on their own passes, so
  // the pattern has to stay clear of the whole joint or it perforates the
  // plate's backing and the frame around the window.
  let labelSlotClip: HandleClipParams | null = null;
  const slotWall = clipCtx.textWallDefForSide.get(wall.side);
  const frontLabel = planLowFrontLabel(params);
  if (wall.allowClip && slotWall && frontLabel.joint?.slots[0].side === wall.side) {
    const bleed = 2 * Math.max(CUTOUT_BORDER_WIDTH, shapeRadius);
    const { wallTopZ, bossBottomZ } = frontLabel.joint;
    const bottomZ = Math.min(bossBottomZ, frontLabel.block?.wallZ ?? bossBottomZ);
    const alongX = wall.side === 'front' || wall.side === 'back';
    labelSlotClip = {
      segments: [{ offset: 0, width: (alongX ? dim.innerW : dim.innerD) + bleed }],
      effectiveHeight: wallTopZ - bottomZ + bleed,
      centerZ: (wallTopZ + bottomZ) / 2,
      clipExtrudeDepth,
      handleWall: slotWall,
    };
  } else if (wall.allowClip && slotWall && resolveWallLabelSlots(params).enabled) {
    const plan = planForContext(params, dim);
    const onWall = plan.slots.filter((s) => s.side === wall.side);
    if (onWall.length > 0) {
      const bleed = 2 * Math.max(CUTOUT_BORDER_WIDTH, shapeRadius);
      labelSlotClip = {
        segments: onWall.map((s) => ({ offset: s.offset, width: plan.bossWidthMm + bleed })),
        effectiveHeight: plan.wallTopZ - plan.bossBottomZ + bleed,
        centerZ: (plan.wallTopZ + plan.bossBottomZ) / 2,
        clipExtrudeDepth,
        handleWall: slotWall,
      };
    }
  }

  const { lowFront } = clipCtx;
  const lowFrontClip = lowFront && lowFrontWallBox(lowFront, wall.side) ? lowFront : null;

  // The same resolver call the clip solid consumes (line above), so the key
  // and the geometry read one answer — a corner-radius edit reshapes the
  // clip's flared top, and a key without the radii served the square-corner
  // clip and left pattern prisms standing in the flare (README gotcha 5's jagged
  // edges, one slider drag away).
  const clipRadii = clip?.radii;
  const cutoutKeyPart = cutoutCfg?.enabled
    ? buildCacheKey(
        'clip',
        params.walls.shape,
        quantize(cutWidth),
        quantize(userCutHeight),
        cutoutCfg.alignment,
        quantize(cutoutCfg.offset),
        quantize(clipRadii?.top ?? 0),
        quantize(clipRadii?.bottom ?? 0),
        hasLip,
        quantize(dim.collarHeight),
        quantize(params.compartments.thickness),
        quantize(params.wallThickness)
      )
    : 'noclip';

  const handleKeyPart = handleClip
    ? buildCacheKey(
        'hdl',
        params.handles.shape,
        params.handles.count,
        quantize(handleClip.centerZ),
        quantize(handleClip.effectiveHeight),
        handleClip.segments.map((s) => `${quantize(s.offset)}:${quantize(s.width)}`).join(',')
      )
    : 'nohdl';

  // Ramp zone clipping for divider-cutout blends + divider junction blocking.
  // Polygon bins skip both: dividers are filtered out of the feature pipeline
  // on custom shapes so there's nothing to blend against or block.
  const rampZones = isPolygon
    ? []
    : computeRampZones(wall.side, params, cutoutFrame(params, dim), clipCtx.wallPatternInputs);
  const junctionZones = isPolygon
    ? []
    : computeDividerJunctionZones(
        wall.side,
        params,
        innerW,
        innerD,
        dim.wallHeight,
        clipCtx.wallPatternInputs
      );
  // Deduplicate: junction zones (full height) subsume ramp zones at the same offset
  const junctionOffsets = new Set(junctionZones.map((z) => quantize(z.offsetAlongWall)));
  const uniqueRampZones = rampZones.filter(
    (z) => !junctionOffsets.has(quantize(z.offsetAlongWall))
  );
  const combinedZones = [...uniqueRampZones, ...junctionZones];
  // Ensure border is at least shapeRadius so hex prisms can't bleed into divider walls.
  const zoneBorder = Math.max(CUTOUT_BORDER_WIDTH, shapeRadius);
  const rampClip: RampZoneClipParams | null =
    combinedZones.length > 0
      ? {
          zones: combinedZones,
          clipExtrudeDepth,
          wallHeight: dim.wallHeight,
          border: zoneBorder,
        }
      : null;

  const rampKeyPart = rampClip
    ? buildCacheKey(
        'ramp',
        rampClip.zones
          .map((z) => `${quantize(z.offsetAlongWall)}:${quantize(z.width)}:${quantize(z.height)}`)
          .join(',')
      )
    : 'noramp';

  const slideKeyPart = slideClip
    ? buildCacheKey(
        'slide',
        quantize(slideClip.segments[0].width),
        quantize(slideClip.centerZ),
        quantize(slideClip.effectiveHeight)
      )
    : 'noslide';

  const labelSlotKeyPart = labelSlotClip
    ? buildCacheKey(
        'wls',
        labelSlotClip.segments.map((s) => `${quantize(s.offset)}:${quantize(s.width)}`).join(','),
        quantize(labelSlotClip.centerZ),
        quantize(labelSlotClip.effectiveHeight)
      )
    : 'nowls';

  const textKeyPart = textClip
    ? buildCacheKey(
        'txt',
        quantize(textClip.segments[0].offset),
        quantize(textClip.segments[0].width),
        quantize(textClip.centerZ),
        quantize(textClip.effectiveHeight)
      )
    : 'notxt';

  return {
    clip,
    handleClip,
    textClip,
    slideClip,
    labelSlotClip,
    rampClip,
    lowFrontClip,
    skipWall,
    keyPart: buildCacheKey(
      cutoutKeyPart,
      handleKeyPart,
      rampKeyPart,
      textKeyPart,
      slideKeyPart,
      labelSlotKeyPart,
      lowFrontClip ? lowFrontKey(lowFrontClip) : 'nolow'
    ),
  };
}

/**
 * Wall pattern cut targets plus the geometry identity of each one.
 *
 * `keys[i]` is the identity of `shapes[i]` — the same `clippedKey` the per-wall
 * cache uses to decide two results are interchangeable. The resume cache in
 * `booleanStage` keys on these rather than on a separately-derived digest of
 * the pattern params: a second derivation is a second thing to keep in sync,
 * and the failure mode when it drifts is a stale body, not a crash. Anything
 * incomplete here would already be serving the wrong shape from the wall cache.
 */
export interface WallPatternTargets {
  readonly shapes: Shape3D[];
  readonly keys: string[];
}

/**
 * Build wall pattern shapes for all walls with per-wall caching
 * and optional cutout clipping.
 *
 * Returns shapes to be pushed into patternCutTargets. Each shape
 * is a clone owned by the caller (cache owns the originals).
 */
export function buildWallPatterns(ctx: PipelineContext): WallPatternTargets {
  const { params, dimensions: dim, signal, originToTag, perfCollector } = ctx;
  const { innerW, innerD, interiorHeight, innerOffsetX, innerOffsetY } = dim;
  const patternCutTargets: Shape3D[] = [];
  const patternCutKeys: string[] = [];

  const patternResult = getPatternDescriptors(params, innerW, innerD, interiorHeight, dim.hasLip);
  if (!patternResult) return { shapes: patternCutTargets, keys: patternCutKeys };

  // patternResult.calculator is a StampPatternCalculator: getPatternDescriptors
  // filters wrapped-lattice patterns out (they build via kumikoWrapBuilder).
  const { descriptors: wallDescriptors, calculator, patternHeight } = patternResult;
  const reach = stampReachMm(params.wallThickness);
  const cutDepth = reach.outward + reach.inward;
  const patternType = calculator.getPatternType();
  const shapeRadius = calculator.getShapeRadius();
  // Resolve the stamped shape from the canonical (bin-uniform) fill height so
  // full-height rect slots size correctly; fillW is unused by the descriptor.
  const descriptor = calculator.getShapeDescriptor({ fillW: 0, fillH: patternHeight });
  const descriptorKey = shapeDescriptorKey(descriptor);

  const templateKey = buildCacheKey('v2', patternType, descriptorKey, quantize(cutDepth));
  const templateStart = perfCollector ? performance.now() : 0;
  let shapeTemplate = getPatternTemplateCache(templateKey);
  const templateCacheHit = shapeTemplate !== null;
  if (!shapeTemplate) {
    shapeTemplate = buildShapeTemplate(descriptor, cutDepth);
    setPatternTemplateCache(templateKey, shapeTemplate);
  }
  if (perfCollector) {
    perfCollector.recordWallPatternSubstep(
      templateCacheHit ? 'template_hit' : 'template_build',
      performance.now() - templateStart
    );
  }

  const clipCtx = computeWallClipContext(params, dim, 2 * reach.outward);

  for (const wall of wallDescriptors) {
    checkCancelled(signal);

    const clips = computeWallClips(params, dim, clipCtx, wall, shapeRadius);
    if (clips.skipWall) continue;

    const c0 = wall.centers[0];

    // Base-compound key: wall geometry + pattern template only. Cutout/handle/
    // ramp nudges MUST NOT affect this key so the expensive hex compound is
    // reused across parameter tweaks.
    const baseKey = compactKey(
      buildCacheKey(
        'v2',
        patternType,
        descriptorKey,
        quantize(calculator.getWebThickness()),
        quantize(cutDepth),
        wall.centers.length,
        quantize(c0.x),
        quantize(c0.y),
        quantize(c0.rotation ?? 0),
        quantize(wall.translateX),
        quantize(wall.translateY),
        quantize(wall.translateZ),
        wall.zRotation ?? 0
      )
    );

    // Clipped-result key: derived from baseKey so cache entries for different
    // wall geometries can't collide via matching clip params.
    const clippedKey = compactKey(buildCacheKey('v1', baseKey, clips.keyPart));

    const wallStart = perfCollector ? performance.now() : 0;
    let shape = getFeatureCache(WALL_PATTERN_CLIPPED_CACHE, clippedKey);
    const clippedCacheHit = shape !== null;
    if (!shape) {
      const built = buildClippedWallPattern(
        shapeTemplate,
        wall,
        reachBehindWall(wall, reach),
        baseKey,
        clips
      );
      if (built) {
        setFeatureCache(WALL_PATTERN_CLIPPED_CACHE, clippedKey, built);
        shape = unwrap(clone(built));
      }
    }
    if (perfCollector) {
      perfCollector.recordWallPatternSubstep(
        clippedCacheHit ? `wall_${wall.side}_hit` : `wall_${wall.side}_build`,
        performance.now() - wallStart,
        wall.centers.length
      );
      // Always count hex centers — measures pattern density even when the
      // clipped result was served from cache.
      perfCollector.addHexCenters(wall.centers.length);
    }
    if (shape) {
      if (innerOffsetX !== 0 || innerOffsetY !== 0) {
        const old = shape;
        shape = translate(old, [innerOffsetX, innerOffsetY, 0]);
        old.delete();
      }
      collectOrigins(shape, FeatureTag.WALL_PATTERN, originToTag);
      // Pushed together so the two arrays cannot fall out of alignment; the
      // caller asserts the lengths match before trusting the keys.
      patternCutTargets.push(shape);
      patternCutKeys.push(clippedKey);
    }
  }

  if (perfCollector) perfCollector.setPatternCutToolCount(patternCutTargets.length);

  return { shapes: patternCutTargets, keys: patternCutKeys };
}
