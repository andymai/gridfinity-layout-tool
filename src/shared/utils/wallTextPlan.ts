/**
 * Wall-text placement solver.
 *
 * Chooses which clear region of each wall face carries that wall's caption,
 * on the outer face or, per `surfaceText.wallFaces`, the inner one (whose
 * regions come from `insideWallTextPlan`), then hands the region to the shared
 * type plan
 * (`@/shared/utils/typePlan`) to resolve size, tracking, line breaking and the
 * anchored position inside it. Shared by `wallTextBuilder` (which builds the
 * glyph solids) and `wallPatternBuilder` (which clears the hex pattern behind
 * the same ink box) so geometry and pattern clipping can never drift.
 *
 * Coordinate convention: "clip frame", matching the handle/pattern clip boxes.
 * `u` runs along +X for front/back walls and +Y for left/right walls, centred
 * on the cavity axis; `z` is wall height above the box bottom (socket excluded,
 * same frame the feature builders use). Reading-direction conversion for glyph
 * placement happens in `wallTextBuilder` via {@link wallTextReadingSign}.
 *
 * Skipped entirely for polygon (cellMask) bins, and per-wall for
 * slot-occupied walls, mirrored in the WallsSection UI gating.
 */

import type {
  BinParams,
  TextAnchor,
  TextMode,
  TextStyleDefaults,
  WallTextFace,
  WallTextSide,
} from '@/shared/types/bin';
import {
  WALL_TEXT_SIDES,
  resolveWallTextStyle,
  wallTextFace,
  plateThicknessMm,
} from '@/shared/types/bin';
import { isPartialMask } from '@/shared/utils/cellMask';
import {
  insideWallBounds,
  insideWallSegments,
  insideWallTextBlock,
  taperBandTop,
} from '@/shared/utils/insideWallTextPlan';
import { planPullTabs, pullTabWallInset } from '@/shared/utils/pullTabPlan';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';
import { maximalClearRects, type WallRect } from '@/shared/utils/maximalClearRects';
import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import { lowFrontWallBox, resolveLowFront } from '@/shared/utils/lowFrontPlan';
import { insideWallObstacles } from '@/shared/utils/insideWallObstacles';
import {
  computeCutoutCenter,
  resolveCutoutDrop,
  resolveCutoutSpan,
} from '@/shared/utils/wallCutoutPosition';
import {
  computeHandleHoleGeometry,
  computeWallHandleSegments,
} from '@/shared/utils/handleCutoutClip';
import { computeMultiHandleOffsets } from '@/shared/utils/handleLayout';
import type { TypeBlockPlan } from '@/shared/utils/typePlan';
import { GRIDFINITY } from '@/shared/constants/bin';
import { getSlotFreeWalls } from '@/shared/utils/slotFreeWalls';
import {
  TOP_KEEP_OUT,
  BOTTOM_SOLID_SKIRT,
  CUTOUT_BORDER_WIDTH,
} from '@/shared/constants/wallBands';
import { planTypeBlock, type TypeMeasurer } from '@/shared/utils/typePlan';

const BOX_CORNER_RADIUS = GRIDFINITY.BOX_CORNER_RADIUS;

/** A style with every field resolved, plus the legacy shrink-only size cap. */
export type ResolvedTextStyle = TextStyleDefaults & { readonly fontSizeOverride?: number };

/** Solid material kept behind an engraved wall glyph (mm). */
export const WALL_TEXT_ENGRAVE_FLOOR = 0.4;

/**
 * Cap on embossed wall-text relief (mm). Adjacent bins sit ~0.5mm apart on
 * the grid, so an unbounded emboss would ram the neighbor; a shallow relief
 * keeps the label printable and grid-safe.
 */
export const WALL_TEXT_MAX_EMBOSS = 1.5;

/** Effective engrave depth below which the cut is skipped as unprintable. */
const MIN_ENGRAVE_DEPTH = 0.05;

/** Reading-direction sign: converts a clip-frame `u` into the glyph-run
 *  coordinate `buildTextSolid` sees before the per-wall yaw. A viewer outside
 *  each wall reads left-to-right along +X (front), −X (back), −Y (left),
 *  +Y (right); a viewer inside faces the other way. */
export function wallTextReadingSign(side: WallTextSide, face: WallTextFace = 'outside'): 1 | -1 {
  const outside = side === 'back' || side === 'left' ? -1 : 1;
  return face === 'inside' ? (-outside as 1 | -1) : outside;
}

type Rect = WallRect;

export interface WallTextLayout {
  readonly side: WallTextSide;
  readonly face: WallTextFace;
  readonly text: string;
  readonly mode: TextMode;
  /** Effective depth after the per-mode clamp (unused for through-cut). */
  readonly depth: number;
  readonly hostThickness: number;
  readonly style: ResolvedTextStyle;
  /** The resolved glyph placement, relative to the chosen rect's centre. */
  readonly plan: TypeBlockPlan;
  /** Chosen clear-rect dims and centre in the clip frame. */
  readonly availW: number;
  readonly availD: number;
  readonly rectCenterU: number;
  readonly rectCenterZ: number;
  /**
   * Ink box of the PLACED glyphs in the clip frame, which is what the wall
   * pattern has to clear. Not the rect: an anchored caption occupies a corner
   * of its rect, and clearing the whole rect would erase pattern the glyphs
   * never reach.
   */
  readonly centerU: number;
  readonly centerZ: number;
  readonly textW: number;
  readonly textH: number;
  readonly recessMm: number;
  readonly meetsRecess: boolean;
}

/** Dimensions subset the solver needs (from `PipelineContext.dimensions`). */
export interface WallTextDims {
  readonly innerW: number;
  readonly innerD: number;
  readonly wallHeight: number;
  readonly interiorHeight: number;
  readonly solid: boolean;
  readonly isSlotted: boolean;
}

function obstacleRects(
  params: BinParams,
  side: WallTextSide,
  wallSpan: number,
  wallHeight: number,
  isSlotted: boolean,
  solid: boolean
): Rect[] {
  const rects: Rect[] = [];

  // A solid body generates neither of the obstacles below — the style disables
  // wall cutouts and handles outright. Reading them anyway would shrink the
  // band around a hole nothing cuts, which an imported design can still ask for
  // by carrying the flags the constraint engine clears on the way in.
  if (solid) return rects;

  const lowFront = resolveLowFront(params);
  const lowBox = lowFront && lowFrontWallBox(lowFront, side);
  if (lowBox) rects.push({ ...lowBox, maxZ: wallHeight });
  const { joint } = planLowFrontLabel(params);
  if (joint?.slots[0].side === side) {
    rects.push({ minU: -wallSpan / 2, maxU: wallSpan / 2, minZ: joint.floorZ, maxZ: wallHeight });
  }

  const cutout = params.walls.enabled ? params.walls[side] : undefined;
  if (cutout?.enabled) {
    const cutWidth = resolveCutoutSpan(cutout, wallSpan);
    const cutHeight = resolveCutoutDrop(
      cutout,
      wallHeight - plateThicknessMm(params.wallThickness)
    );
    if (cutWidth >= 0.1 && cutHeight >= 0.1) {
      const centerU = computeCutoutCenter(
        wallSpan,
        cutWidth,
        params.wallThickness,
        cutout.alignment,
        cutout.offset
      );
      // Wall cutouts are U-notches opening at the wall top.
      rects.push({
        minU: centerU - cutWidth / 2,
        maxU: centerU + cutWidth / 2,
        minZ: wallHeight - cutHeight,
        maxZ: wallHeight,
      });
    }
  }

  const handleSide = params.handles[side];
  if (
    params.handles.enabled &&
    !(isSlotted && !getSlotFreeWalls(params)[side]) &&
    handleSide.enabled &&
    !(side === 'back' && params.label.enabled)
  ) {
    const sideWidth = handleSide.width ?? params.handles.width;
    const sideHeight = handleSide.height ?? params.handles.height;
    // interiorHeight ≈ wallHeight; the handle Z math anchors on the interior.
    const { centerZ, effectiveHeight } = computeHandleHoleGeometry(
      wallHeight,
      sideHeight,
      params.handles.verticalPosition
    );
    if (effectiveHeight >= 1) {
      const segments = computeWallHandleSegments(wallSpan, sideWidth, params.wallThickness, cutout);
      if (segments) {
        const handleWidthMm = wallSpan * (sideWidth / 100);
        const offsets = computeMultiHandleOffsets(params.handles.count, wallSpan, handleWidthMm);
        for (const handleOffset of offsets) {
          for (const seg of segments) {
            rects.push({
              minU: seg.offset + handleOffset - seg.width / 2,
              maxU: seg.offset + handleOffset + seg.width / 2,
              minZ: centerZ - effectiveHeight / 2,
              maxZ: centerZ + effectiveHeight / 2,
            });
          }
        }
      }
    }
  }

  return rects;
}

/**
 * Candidate clear rects: the full band when unobstructed, otherwise the four
 * bands around the border-expanded union of every obstacle. Bands (not a
 * general largest-empty-rectangle search) match how the obstacles actually
 * occur — a centered U-notch or a handle row — and keep placement stable.
 */
function candidateRects(bounds: Rect, obstacles: readonly Rect[]): Rect[] {
  if (obstacles.length === 0) return [bounds];
  const border = CUTOUT_BORDER_WIDTH;
  let minU = Infinity;
  let maxU = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const o of obstacles) {
    minU = Math.min(minU, o.minU - border);
    maxU = Math.max(maxU, o.maxU + border);
    minZ = Math.min(minZ, o.minZ - border);
    maxZ = Math.max(maxZ, o.maxZ + border);
  }
  const candidates: Rect[] = [
    { minU: bounds.minU, maxU: bounds.maxU, minZ: bounds.minZ, maxZ: Math.min(minZ, bounds.maxZ) },
    { minU: bounds.minU, maxU: bounds.maxU, minZ: Math.max(maxZ, bounds.minZ), maxZ: bounds.maxZ },
    { minU: bounds.minU, maxU: Math.min(minU, bounds.maxU), minZ: bounds.minZ, maxZ: bounds.maxZ },
    { minU: Math.max(maxU, bounds.minU), maxU: bounds.maxU, minZ: bounds.minZ, maxZ: bounds.maxZ },
  ];
  return candidates.filter((r) => r.maxU - r.minU > 0 && r.maxZ - r.minZ > 0);
}

/** Effective engrave/emboss depth, or null when the cut would be unprintable. */
function clampDepth(style: ResolvedTextStyle, wallThickness: number): number | null {
  // Engraving must leave solid wall behind the glyphs; emboss is capped so the
  // relief can't ram an adjacent bin.
  if (style.mode === 'engrave') {
    const depth = Math.min(style.depth, wallThickness - WALL_TEXT_ENGRAVE_FLOOR);
    return depth < MIN_ENGRAVE_DEPTH ? null : depth;
  }
  if (style.mode === 'emboss') return Math.min(style.depth, WALL_TEXT_MAX_EMBOSS);
  return style.depth;
}

interface Candidate {
  readonly rect: Rect;
  /** Index of the stretch of wall between dividers the rect lies in. */
  readonly segment: number;
  readonly availW: number;
  readonly availD: number;
  readonly plan: TypeBlockPlan;
}

/**
 * The placed glyphs moved wholly inside their region, or null when they are
 * wider or taller than it.
 *
 * An inside region is bounded by real features (a divider, a shelf, the lid's
 * parts) rather than by a margin, so nothing may cross it. Two things carry
 * glyphs past it after the fit: optical alignment, which hangs a round or
 * pointed end letter past the margin on purpose, and an offset. Sliding the
 * block back keeps the caption flush against the edge it was reaching for.
 */
export function settleInside(
  plan: TypeBlockPlan,
  availW: number,
  availD: number
): TypeBlockPlan | null {
  const eps = 1e-6;
  if (plan.maxX - plan.minX > availW + eps || plan.maxY - plan.minY > availD + eps) return null;
  const dx = Math.max(0, -availW / 2 - plan.minX) - Math.max(0, plan.maxX - availW / 2);
  const dy = Math.max(0, -availD / 2 - plan.minY) - Math.max(0, plan.maxY - availD / 2);
  if (dx === 0 && dy === 0) return plan;
  return {
    ...plan,
    minX: plan.minX + dx,
    maxX: plan.maxX + dx,
    minY: plan.minY + dy,
    maxY: plan.maxY + dy,
    lines: plan.lines.map((line) => ({
      ...line,
      x: line.x + dx,
      baselineY: line.baselineY + dy,
      inkMinX: line.inkMinX + dx,
      inkMaxX: line.inkMaxX + dx,
    })),
  };
}

/** Fit a caption into one region; inside, wholly within it. */
function fitRegion(
  input: SideInput,
  availW: number,
  availD: number,
  sharedSizeMm: number | undefined,
  measurer: TypeMeasurer
): TypeBlockPlan | null {
  const plan = planTypeBlock(
    {
      text: input.text,
      style: input.style,
      host: { width: availW, depth: availD },
      ...(sharedSizeMm !== undefined ? { sharedSizeMm } : {}),
    },
    measurer
  );
  if (!plan || input.face === 'outside') return plan;
  return settleInside(plan, availW, availD);
}

/**
 * Fit into each candidate rect, then pick by the anchor. A left or right
 * anchor first narrows to the leftmost or rightmost stretch between dividers
 * that holds the caption, as read from the caption's face. Then the vertical
 * zone: a caption anchored to the top wants the highest region that holds it,
 * one anchored to the bottom the lowest, and a centred one the largest.
 * Choosing the region and then anchoring INSIDE it is what lets a bottom-left
 * caption still find its way around a handle row.
 */
function chooseCandidate(
  input: SideInput,
  sharedSizeMm: number | undefined,
  measurer: TypeMeasurer
): Candidate | null {
  const { style } = input;
  const fitted: Candidate[] = [];
  input.segments.forEach((rects, segment) => {
    for (const rect of rects) {
      const availW = rect.maxU - rect.minU;
      const availD = rect.maxZ - rect.minZ;
      const plan = fitRegion(input, availW, availD, sharedSizeMm, measurer);
      if (plan) fitted.push({ rect, segment, availW, availD, plan });
    }
  });
  if (fitted.length === 0) return null;

  const wantsLeft = style.anchor === 'left' || style.anchor.endsWith('-left');
  const wantsRight = style.anchor === 'right' || style.anchor.endsWith('-right');
  let pool = fitted;
  if (input.segments.length > 1 && (wantsLeft || wantsRight)) {
    const sign = wallTextReadingSign(input.side, input.face);
    const readingOrder = (c: Candidate): number => sign * c.segment;
    const orders = pool.map(readingOrder);
    const target = wantsLeft ? Math.min(...orders) : Math.max(...orders);
    pool = pool.filter((c) => readingOrder(c) === target);
  }

  return pickByVerticalAnchor(pool, style.anchor, input.face);
}

/**
 * The region a caption anchored at `anchor` sits in: the highest for a top
 * anchor, the lowest for a bottom one, and otherwise the largest.
 *
 * Inside regions overlap, so a tall region and a short gap near its top share a
 * top edge; ranking them by centre would pick the gap. They rank by reach
 * instead. Outside regions are disjoint bands and keep ranking by centre.
 */
export function pickByVerticalAnchor<
  T extends { readonly rect: Rect; readonly availW: number; readonly availD: number },
>(pool: readonly T[], anchor: TextAnchor, face: WallTextFace): T {
  const area = (c: T): number => c.availW * c.availD;
  const centerOf = (c: T): number => (c.rect.minZ + c.rect.maxZ) / 2;
  const inside = face === 'inside';
  const topOf = (c: T): number => (inside ? c.rect.maxZ : centerOf(c));
  const bottomOf = (c: T): number => (inside ? c.rect.minZ : centerOf(c));
  const wantsTop = anchor.startsWith('top');
  const wantsBottom = anchor.startsWith('bottom');
  return pool.reduce((best, c) => {
    if (wantsTop && topOf(c) !== topOf(best)) return topOf(c) > topOf(best) ? c : best;
    if (wantsBottom && bottomOf(c) !== bottomOf(best))
      return bottomOf(c) < bottomOf(best) ? c : best;
    return area(c) > area(best) ? c : best;
  });
}

/** The band a wall's text may occupy, before obstacles. */
function wallBounds(
  params: BinParams,
  dim: WallTextDims,
  wallSpan: number,
  floorZ: number,
  minEnd: number,
  maxEnd: number
): Rect | null {
  // Horizontal limit: the flat face ends where the outer corner rounding
  // begins, so the text bbox must stay inside span/2 + wt − cornerR.
  const uLimit = wallSpan / 2 + params.wallThickness - BOX_CORNER_RADIUS;
  // Vertical band mirrors the wall pattern's keep-outs: solid skirt above the
  // floor slab, and clear of the stacking-lip taper at the top.
  const bounds: Rect = {
    minU: -uLimit - minEnd,
    maxU: uLimit + maxEnd,
    minZ: Math.max(plateThicknessMm(params.wallThickness) + BOTTOM_SOLID_SKIRT, floorZ),
    maxZ: dim.wallHeight - TOP_KEEP_OUT,
  };
  return bounds.maxU > bounds.minU && bounds.maxZ > bounds.minZ ? bounds : null;
}

interface SideInput {
  readonly side: WallTextSide;
  readonly face: WallTextFace;
  readonly text: string;
  readonly style: ResolvedTextStyle;
  readonly depth: number;
  readonly hostThickness: number;
  /** Candidate rects per stretch of wall between dividers, ordered by u. */
  readonly segments: readonly (readonly Rect[])[];
}

/** Walls carrying text, with their styles, depths and candidate regions. */
function collectSides(params: BinParams, dim: WallTextDims): SideInput[] {
  const walls = params.surfaceText?.walls;
  if (!walls) return [];
  const slotFree = getSlotFreeWalls(params);
  const inset = pullTabWallInset(params);
  const out: SideInput[] = [];

  for (const side of WALL_TEXT_SIDES) {
    const text = walls[side]?.trim() ?? '';
    if (text === '') continue;
    if (!slotFree[side]) continue;

    const face = wallTextFace(params.surfaceText, side);
    const style = resolveWallTextStyle(params.textDefaults, params.surfaceText, side);
    const hostThickness = params.wallThickness + inset[side];
    const depth = clampDepth(style, hostThickness);
    if (depth === null) continue;

    const alongX = side === 'front' || side === 'back';
    const wallSpan = alongX ? dim.innerW : dim.innerD;
    const throughWall = obstacleRects(
      params,
      side,
      wallSpan,
      dim.wallHeight,
      dim.isSlotted,
      dim.solid
    );

    if (face === 'inside') {
      if (dim.solid || insideWallTextBlock(params, side) !== null) continue;
      const bounds = insideWallBounds(params, dim, side);
      if (!bounds) continue;
      // An embossed caption stands into the cavity, so features set just off
      // the wall are in its way too.
      const reach = style.mode === 'emboss' ? depth : 0;
      const obstacles = [...throughWall, ...insideWallObstacles(params, dim, side, reach)].map(
        (o): Rect => ({
          minU: o.minU - CUTOUT_BORDER_WIDTH,
          maxU: o.maxU + CUTOUT_BORDER_WIDTH,
          minZ: o.minZ - CUTOUT_BORDER_WIDTH,
          maxZ: o.maxZ + CUTOUT_BORDER_WIDTH,
        })
      );
      const segments = insideWallSegments(params, dim, side, bounds, reach).map((segment) =>
        maximalClearRects(segment, obstacles)
      );
      out.push({ side, face, text, style, depth, hostThickness, segments });
      continue;
    }

    const floorZ = style.mode === 'flat' ? taperBandTop(params, side, dim.wallHeight) : 0;
    const minEnd = alongX ? inset.left : inset.front;
    const maxEnd = alongX ? inset.right : inset.back;
    const bounds = wallBounds(params, dim, wallSpan, floorZ, minEnd, maxEnd);
    if (!bounds) continue;
    out.push({
      side,
      face,
      text,
      style,
      depth,
      hostThickness,
      segments: [candidateRects(bounds, throughWall)],
    });
  }
  return out;
}

function toLayout(input: SideInput, candidate: Candidate): WallTextLayout {
  const { plan } = candidate;
  const rectCenterU = (candidate.rect.minU + candidate.rect.maxU) / 2;
  const rectCenterZ = (candidate.rect.minZ + candidate.rect.maxZ) / 2;
  // The plan's X is in the READING frame, so it converts into the clip frame
  // through the same sign the builder applies. Getting this wrong mirrors the
  // pattern clip to the opposite side of a left-anchored caption on the back
  // and left walls, where nothing would clear the glyphs.
  const sign = wallTextReadingSign(input.side, input.face);
  return {
    side: input.side,
    face: input.face,
    text: input.text,
    mode: input.style.mode,
    depth: input.depth,
    hostThickness: input.hostThickness,
    style: input.style,
    plan,
    availW: candidate.availW,
    availD: candidate.availD,
    rectCenterU,
    rectCenterZ,
    centerU: rectCenterU + (sign * (plan.minX + plan.maxX)) / 2,
    centerZ: rectCenterZ + (plan.minY + plan.maxY) / 2,
    textW: plan.maxX - plan.minX,
    textH: plan.maxY - plan.minY,
    recessMm: 0,
    meetsRecess: false,
  };
}

function withPullTabRecess(
  params: BinParams,
  dim: WallTextDims,
  text: WallTextLayout
): WallTextLayout {
  const rimZ = dim.wallHeight + Math.max(0, params.extraWallHeightMm ?? 0);
  const tab = planPullTabs(params, rimZ, resolveBinFloorMm(params)).find(
    (plan) => plan.side === text.side
  );
  if (!tab || tab.recessDepth <= 0) return text;
  const inset = pullTabWallInset(params);
  const shift = tab.axis === 'width' ? inset.left - inset.right : inset.front - inset.back;
  const recessZ = tab.recessTop - tab.recessHeight / 2;
  const apart =
    Math.abs(text.centerU + shift / 2) >= (text.textW + tab.recessWidth) / 2 ||
    Math.abs(text.centerZ - recessZ) >= (text.textH + tab.recessHeight) / 2;
  if (apart) return text;
  const recessMm = text.face === 'inside' || tab.backRecess ? tab.recessDepth : 0;
  const behindMm = text.face === 'outside' || tab.backRecess ? tab.recessDepth : 0;
  const deepest = text.hostThickness - recessMm - behindMm - WALL_TEXT_ENGRAVE_FLOOR;
  return {
    ...text,
    depth: text.mode === 'engrave' ? Math.min(text.depth, deepest) : text.depth,
    recessMm,
    meetsRecess: recessMm > 0 || text.mode === 'through-cut',
  };
}

/**
 * Compute the placement for every wall carrying text. Returns [] when the
 * feature doesn't apply (no strings, or a polygon bin) and silently skips
 * walls whose clear regions can't hold the text at `minFontSize`, the
 * established convention for undersized features.
 */
export function computeWallTextLayouts(
  params: BinParams,
  dim: WallTextDims,
  measurer: TypeMeasurer
): WallTextLayout[] {
  if (isPartialMask(params.cellMask)) return [];

  const sides = collectSides(params, dim);
  if (sides.length === 0) return [];

  const first = sides
    .map((input) => ({
      input,
      candidate: chooseCandidate(input, undefined, measurer),
    }))
    .filter(
      (entry): entry is { input: SideInput; candidate: Candidate } => entry.candidate !== null
    );
  if (first.length === 0) return [];

  // One size across the walls that carry text, so a bin does not read 12mm on
  // the front and 7mm on the left. The smallest fit is the only size every wall
  // is known to hold; re-planning at it can still change which region each wall
  // picks, which is why the second pass is a full re-plan and not a rescale.
  const unify = first.some(
    (e) => e.input.style.uniformAcrossWalls && e.input.style.sizeMode === 'auto'
  );
  const place = (input: SideInput, candidate: Candidate): WallTextLayout =>
    withPullTabRecess(params, dim, toLayout(input, candidate));
  if (!unify || first.length < 2) return first.map((e) => place(e.input, e.candidate));

  const shared = Math.min(...first.map((e) => e.candidate.plan.fontSize));
  const layouts: WallTextLayout[] = [];
  for (const { input, candidate } of first) {
    const unified = input.style.uniformAcrossWalls
      ? chooseCandidate(input, shared, measurer)
      : null;
    layouts.push(place(input, unified ?? candidate));
  }
  return layouts;
}
