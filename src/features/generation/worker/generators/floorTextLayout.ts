/**
 * Placement of the floor caption (`surfaceText.floorText`).
 *
 * The caption takes the clear stretch of floor that holds it at the largest
 * size, then the anchor places it inside that stretch. Everything that stands
 * on or sinks into the floor is an obstacle: dividers, scoops and the interior
 * fillet (the same footprints the floor pattern keeps clear of), inserts, and
 * raised compartment floors. A cut caption also keeps off detachable-feet pin
 * recesses, because only a thin membrane covers each one.
 *
 * Frame: cavity-centred mm, X right and Y back, the frame every feature builder
 * uses before the runner applies the overhang offset. `topZ` is the floor top.
 */

import type { BinParams, TextMode, TextQuarterTurn } from '@/shared/types/bin';
import { resolveFloorTextStyle } from '@/shared/types/bin';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import { floorTextHostBlock } from '@/shared/utils/floorTextHost';
import { maximalClearRects, type WallRect } from '@/shared/utils/maximalClearRects';
import { planTypeBlock, type TypeBlockPlan } from '@/shared/utils/typePlan';
import { settleInside, type ResolvedTextStyle } from '@/shared/utils/wallTextPlan';
import { resolveDetachableFeet } from '@/shared/utils/detachableFeetPlan';
import { planLabelTabLayout } from '@/shared/utils/labelTabPlan';
import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import { resolveWallLabelSlots } from '@/shared/utils/wallLabelSlotPlan';
import type { WallLabelSlot } from '@/shared/utils/wallLabelSlotPlan';
import type { WorldKeepOut } from './dividerPatterns';
import { pinKeepOuts, standingFeatureKeepOuts } from './floorPatterns';
import { resolveFloorRaises } from '@/shared/utils/floorRaisePlan';
import { insertFootprint } from '@/shared/utils/insertPlacement';
import { BOX_CORNER_RADIUS } from './generatorConstants';
import { hasOverhang, overhangExpansion, taperInsetAt } from './overhang';
import {
  retentionBossRadius,
  retentionMagnetInset,
  retentionMagnetPlacementsFor,
  retentionMagnetPositions,
  retentionMagnetSide,
  usesRetentionMagnets,
} from './retentionMagnetGeometry';
import type { BinDimensions } from './pipeline/types';
import { flatTextPrismDepth, getTypeMeasurer, textOpForMode } from './textBuilder';
import type { TextHostOptions } from './textBuilder';
import { planForContext as planWallLabelSlotsFor } from './wallLabelSlotBuilder';

/** Solid floor kept under an engraved floor glyph (mm). */
export const FLOOR_TEXT_ENGRAVE_FLOOR = 0.4;

const MIN_ENGRAVE_DEPTH = 0.05;

export interface FloorTextLayout {
  readonly text: string;
  readonly mode: TextMode;
  /** Engrave depth or emboss height after the floor clamp. */
  readonly depth: number;
  readonly style: ResolvedTextStyle;
  readonly rotation: TextQuarterTurn;
  /** Placement relative to the host centre, in the turned reading frame. */
  readonly plan: TypeBlockPlan;
  /** Host size in the reading frame, so swapped for a quarter turn. */
  readonly availW: number;
  readonly availD: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly topZ: number;
  readonly hostThickness: number;
  /** Ink box of the placed glyphs, unturned, in the cavity frame. */
  readonly ink: {
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
  };
}

/** Whether the bin has a closed, flat floor of its own for the caption to sit on. */
export function floorTextApplies(params: BinParams, dim: BinDimensions): boolean {
  if ((params.surfaceText?.floorText?.trim() ?? '') === '') return false;
  if (floorTextHostBlock(params) !== null || dim.liteFloorOpen) return false;
  return dim.innerW > 0 && dim.innerD > 0;
}

export function toRect(k: WorldKeepOut, dim: BinDimensions): WallRect {
  return {
    minU: k.xMin - dim.innerOffsetX,
    maxU: k.xMax - dim.innerOffsetX,
    minZ: k.yMin - dim.innerOffsetY,
    maxZ: k.yMax - dim.innerOffsetY,
  };
}

/**
 * Detachable-feet screw bores. Unlike the blind pin recesses they run through
 * the floor, so an engraving loses strokes there and an emboss bridges the
 * opening, whatever the finish.
 */
function screwBoreRects(params: BinParams, dim: BinDimensions): WallRect[] {
  if (!dim.detachableFeet) return [];
  const screw = resolveDetachableFeet(params).screw;
  if (!screw) return [];
  const r = screw.diameterMm / 2;
  return screw.positions.map(([x, y]) => ({
    minU: x - r - dim.innerOffsetX,
    maxU: x + r - dim.innerOffsetX,
    minZ: y - r - dim.innerOffsetY,
    maxZ: y + r - dim.innerOffsetY,
  }));
}

/**
 * Footprints of the lid-magnet pads `lidRetentionStage` welds into the walls:
 * from the wall in to the inboard edge of the boss. On a short bin the pad's
 * taper reaches the floor, and on a tall one it overhangs the caption, so the
 * caption keeps out from under it at any height.
 */
function lidPadRects(params: BinParams, dim: BinDimensions): WallRect[] {
  if (!usesRetentionMagnets(params) || !shouldGenerateLid(params)) return [];
  const { diameter, clearance, edgeMagnets } = params.lid.retentionMagnet;
  const boss = retentionBossRadius(diameter);
  const expansion = hasOverhang(dim.overhang) ? overhangExpansion(dim.overhang) : null;
  const positions = retentionMagnetPlacementsFor(
    retentionMagnetSide(params),
    retentionMagnetPositions(
      params.width,
      params.depth,
      dim.gridUnitMmX,
      dim.gridUnitMmY,
      retentionMagnetInset(diameter, clearance),
      edgeMagnets,
      boss,
      expansion
    ),
    expansion?.offsetX ?? 0,
    expansion?.offsetY ?? 0
  );
  const halfW = dim.innerW / 2;
  const halfD = dim.innerD / 2;
  return positions.map(({ x, y, anchor }) => {
    const u = x - dim.innerOffsetX;
    const v = y - dim.innerOffsetY;
    const su = Math.sign(u);
    const sv = Math.sign(v);
    const span = (centre: number, sign: number, wall: number): [number, number] =>
      sign > 0 ? [centre - boss, wall] : [-wall, centre + boss];
    const [minU, maxU] = anchor === 'y' ? [u - boss, u + boss] : span(u, su, halfW);
    const [minZ, maxZ] = anchor === 'x' ? [v - boss, v + boss] : span(v, sv, halfD);
    return { minU, maxU, minZ, maxZ };
  });
}

/**
 * Label tab shelves and their gussets. A lowered tab brings the supports down
 * toward the floor, and at any height the shelf hides what lies under it.
 */
function labelTabRects(params: BinParams, dim: BinDimensions): WallRect[] {
  if (!params.label.enabled || dim.isSlotted) return [];
  const layout = planLabelTabLayout(
    params,
    dim.innerW,
    dim.innerD,
    dim.interiorHeight,
    params.wallThickness
  );
  if (!layout) return [];
  return layout.plannedRows.flatMap(({ anchor, dims, slots }) => {
    const reach = anchor === 'back' ? -dims.tabDepth : dims.tabDepth;
    return slots.map((slot) => ({
      minU: slot.tabXStart,
      maxU: slot.tabXStart + slot.tabWidth,
      minZ: Math.min(slot.positionY, slot.positionY + reach),
      maxZ: Math.max(slot.positionY, slot.positionY + reach),
    }));
  });
}

/**
 * Wall-label-slot bosses, which stand inward of the wall face and slope down
 * toward the floor on a short bin.
 */
function labelSlotBossRects(params: BinParams, dim: BinDimensions): WallRect[] {
  if (!resolveWallLabelSlots(params).enabled) return [];
  const plan = planWallLabelSlotsFor(params, dim);
  if (plan.bossDepthMm <= 0) return [];
  const halfW = dim.innerW / 2;
  const halfD = dim.innerD / 2;
  const along = plan.bossWidthMm / 2;
  return plan.slots.map((slot) => bossRect(slot, along, plan.bossDepthMm, halfW, halfD));
}

/** The low front's label block, which runs from side wall to side wall. */
function lowFrontLabelRects(params: BinParams, dim: BinDimensions): WallRect[] {
  const { joint, block } = planLowFrontLabel(params);
  if (!joint || !block) return [];
  const halfW = dim.innerW / 2;
  const halfD = dim.innerD / 2;
  const { side } = joint.slots[0];
  const along = side === 'front' || side === 'back' ? halfW : halfD;
  return [bossRect({ side, offset: 0 }, along, block.depthMm, halfW, halfD)];
}

function bossRect(
  { side, offset }: WallLabelSlot,
  along: number,
  deep: number,
  halfW: number,
  halfD: number
): WallRect {
  switch (side) {
    case 'front':
      return { minU: offset - along, maxU: offset + along, minZ: -halfD, maxZ: -halfD + deep };
    case 'back':
      return { minU: offset - along, maxU: offset + along, minZ: halfD - deep, maxZ: halfD };
    case 'left':
      return { minU: -halfW, maxU: -halfW + deep, minZ: offset - along, maxZ: offset + along };
    case 'right':
      return { minU: halfW - deep, maxU: halfW, minZ: offset - along, maxZ: offset + along };
  }
}

function insertRects(params: BinParams, dim: BinDimensions): WallRect[] {
  return params.inserts
    .filter((insert) => insert.cutDepth > 0 && insert.width > 0 && insert.depth > 0)
    .map((insert) => {
      const { x, y, width, depth } = insertFootprint(insert, dim.innerW, dim.innerD);
      return { minU: x, maxU: x + width, minZ: y, maxZ: y + depth };
    });
}

/** Everything that opens the floor or comes down to it, except the dividers and the ramps. */
export function floorFixtureRects(params: BinParams, dim: BinDimensions): WallRect[] {
  return [
    ...screwBoreRects(params, dim),
    ...lidPadRects(params, dim),
    ...labelSlotBossRects(params, dim),
    ...lowFrontLabelRects(params, dim),
    ...insertRects(params, dim),
  ];
}

function raisedFloorRects(params: BinParams, dim: BinDimensions): WallRect[] {
  const raises = resolveFloorRaises(params, dim.floorThickness, dim.interiorHeight);
  if (raises.size === 0) return [];
  const { cols, rows, cells } = params.compartments;
  const cellW = dim.innerW / cols;
  const cellD = dim.innerD / rows;
  const out: WallRect[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (!raises.has(cells[row * cols + col])) continue;
      out.push({
        minU: -dim.innerW / 2 + col * cellW,
        maxU: -dim.innerW / 2 + (col + 1) * cellW,
        minZ: -dim.innerD / 2 + row * cellD,
        maxZ: -dim.innerD / 2 + (row + 1) * cellD,
      });
    }
  }
  return out;
}

/** Body Z the placed glyphs occupy: above the floor top, or sunk into it. */
function glyphSpan(
  mode: TextMode,
  depth: number,
  floorTop: number
): { readonly z0: number; readonly z1: number } {
  if (mode === 'emboss') return { z0: floorTop, z1: floorTop + depth };
  const sunk = mode === 'flat' ? flatTextPrismDepth(floorTop) : depth;
  return { z0: floorTop - sunk, z1: floorTop };
}

/** Engrave/emboss depth after the floor clamp, or null when nothing would print. */
function clampDepth(style: ResolvedTextStyle, floorThickness: number): number | null {
  if (style.mode !== 'engrave') return style.depth;
  const depth = Math.min(style.depth, floorThickness - FLOOR_TEXT_ENGRAVE_FLOOR);
  return depth < MIN_ENGRAVE_DEPTH ? null : depth;
}

/** The plan's ink box turned clockwise (seen from above) by a quarter turn. */
function turnInk(
  plan: TypeBlockPlan,
  rotation: TextQuarterTurn
): { minX: number; maxX: number; minY: number; maxY: number } {
  const { minX, maxX, minY, maxY } = plan;
  switch (rotation) {
    case 0:
      return { minX, maxX, minY, maxY };
    case 90:
      return { minX: minY, maxX: maxY, minY: -maxX, maxY: -minX };
    case 180:
      return { minX: -maxX, maxX: -minX, minY: -maxY, maxY: -minY };
    case 270:
      return { minX: -maxY, maxX: -minY, minY: minX, maxY: maxX };
  }
}

interface FloorTextStretches {
  readonly text: string;
  readonly style: ResolvedTextStyle;
  readonly depth: number;
  readonly rotation: TextQuarterTurn;
  readonly sideways: boolean;
  readonly rects: readonly WallRect[];
}

function floorTextStretches(params: BinParams, dim: BinDimensions): FloorTextStretches | null {
  if (!floorTextApplies(params, dim)) return null;
  const text = params.surfaceText?.floorText?.trim() ?? '';
  const style = resolveFloorTextStyle(params.textDefaults, params.surfaceText);
  const depth = clampDepth(style, dim.floorThickness);
  if (depth === null) return null;

  // A uniform inset of r(1 - 1/√2) keeps the corner of the box inside the
  // rounded cavity corner of radius r.
  const cornerR = Math.max(BOX_CORNER_RADIUS - params.wallThickness, 0);
  const inset = cornerR * (1 - Math.SQRT1_2);
  const glyphs = glyphSpan(style.mode, depth, dim.floorThickness);
  // A tapered outer wall leans inboard toward the base, most at the glyphs'
  // lowest point, and the cavity follows it on each tapered side. The shell
  // builds the taper over the wall plus any collar, which clamps its band.
  const taper = dim.overhang.taper;
  const lean = (side: number): number =>
    taper ? taperInsetAt(taper, side, glyphs.z0, dim.wallHeight + dim.collarHeight) : 0;
  const bounds: WallRect = {
    minU: -dim.innerW / 2 + inset + lean(taper?.left ?? 0),
    maxU: dim.innerW / 2 - inset - lean(taper?.right ?? 0),
    minZ: -dim.innerD / 2 + inset + lean(taper?.front ?? 0),
    maxZ: dim.innerD / 2 - inset - lean(taper?.back ?? 0),
  };
  const keepOuts = [
    ...standingFeatureKeepOuts(params, dim, glyphs),
    ...(textOpForMode(style.mode) === 'cut' ? pinKeepOuts(params, dim) : []),
  ];
  const obstacles = [
    ...keepOuts.map((k) => toRect(k, dim)),
    ...floorFixtureRects(params, dim),
    ...labelTabRects(params, dim),
    ...raisedFloorRects(params, dim),
  ];

  const rotation = params.surfaceText?.floorTextRotation ?? 0;
  const sideways = rotation === 90 || rotation === 270;
  return { text, style, depth, rotation, sideways, rects: maximalClearRects(bounds, obstacles) };
}

export function floorTextHosts(params: BinParams, dim: BinDimensions): TextHostOptions[] {
  const found = floorTextStretches(params, dim);
  if (!found) return [];
  const { text, style, sideways } = found;
  return found.rects.map((rect) => {
    const w = rect.maxU - rect.minU;
    const d = rect.maxZ - rect.minZ;
    return { text, style, availW: sideways ? d : w, availD: sideways ? w : d };
  });
}

/**
 * The floor caption's placement, or null when the bin cannot carry one or no
 * clear stretch of floor holds it at `minFontSize`.
 */
export function computeFloorTextLayout(
  params: BinParams,
  dim: BinDimensions
): FloorTextLayout | null {
  const found = floorTextStretches(params, dim);
  if (!found) return null;
  const { text, style, depth, rotation, sideways } = found;
  const measurer = getTypeMeasurer();
  let best: { rect: WallRect; plan: TypeBlockPlan; area: number } | null = null;
  for (const rect of found.rects) {
    const w = rect.maxU - rect.minU;
    const d = rect.maxZ - rect.minZ;
    const fitted = planTypeBlock(
      { text, style, host: sideways ? { width: d, depth: w } : { width: w, depth: d } },
      measurer
    );
    // An offset or an optically overhung letter can carry the ink past the
    // stretch it was fitted to, onto an obstacle bounding it.
    const plan = fitted && (sideways ? settleInside(fitted, d, w) : settleInside(fitted, w, d));
    if (!plan) continue;
    const area = w * d;
    if (
      best === null ||
      plan.fontSize > best.plan.fontSize + 1e-6 ||
      (Math.abs(plan.fontSize - best.plan.fontSize) <= 1e-6 && area > best.area)
    ) {
      best = { rect, plan, area };
    }
  }
  if (!best) return null;

  const { rect, plan } = best;
  const w = rect.maxU - rect.minU;
  const d = rect.maxZ - rect.minZ;
  const centerX = (rect.minU + rect.maxU) / 2;
  const centerY = (rect.minZ + rect.maxZ) / 2;
  const turned = turnInk(plan, rotation);
  return {
    text,
    mode: style.mode,
    depth,
    style,
    rotation,
    plan,
    availW: sideways ? d : w,
    availD: sideways ? w : d,
    centerX,
    centerY,
    topZ: dim.floorThickness,
    hostThickness: dim.floorThickness,
    ink: {
      minX: centerX + turned.minX,
      maxX: centerX + turned.maxX,
      minY: centerY + turned.minY,
      maxY: centerY + turned.maxY,
    },
  };
}
