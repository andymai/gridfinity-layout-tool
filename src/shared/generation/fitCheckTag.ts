/**
 * The tag on a drawer fit check strip: a small plate on the side of the strip
 * that faces into the drawer. It carries the piece's mark, and its pointed end
 * shows which way the strip runs, even where the font is missing.
 *
 * The strip itself has no flat face wide enough for a printable letter: the
 * pockets leave a rail under 3 mm wide, and a low-profile plate is too short
 * for one on its side.
 */

import type { FitCheckTag, ResolvedBaseplateParams } from '@/shared/types/bin';
import {
  JBM_ADVANCE_PER_GLYPH,
  JBM_DIGIT_INK_PER_FONT,
  minPrintableLabelFontMm,
} from './printableLabel';

/** Under half of the shortest plate, and under the band that eco relief leaves. */
export const FIT_CHECK_TAG_THICKNESS_MM = 1.4;
export const FIT_CHECK_TAG_TEXT_HEIGHT_MM = 0.6;
/** How far the tag reaches into the strip's outer rail. */
export const FIT_CHECK_TAG_OVERLAP_MM = 1;
const MARGIN_MM = 1.4;

export interface FitCheckTagSize {
  readonly fontMm: number;
  /** Length of the straight part that holds the mark. */
  readonly bodyMm: number;
  /** Length of the pointed end. */
  readonly pointMm: number;
  /** How far the tag stands out from the strip. */
  readonly reachMm: number;
}

export function fitCheckTagSize(text: string, nozzleSizeMm: number | undefined): FitCheckTagSize {
  const fontMm = minPrintableLabelFontMm(nozzleSizeMm);
  const reachMm = JBM_DIGIT_INK_PER_FONT * fontMm + 2 * MARGIN_MM;
  return {
    fontMm,
    bodyMm: text.length * JBM_ADVANCE_PER_GLYPH * fontMm + 2 * MARGIN_MM,
    pointMm: reachMm / 2,
    reachMm,
  };
}

type TaggedPlate = Pick<
  ResolvedBaseplateParams,
  | 'width'
  | 'depth'
  | 'gridUnitMm'
  | 'gridUnitMmY'
  | 'paddingLeft'
  | 'paddingRight'
  | 'paddingFront'
  | 'paddingBack'
  | 'fractionalEdgeX'
  | 'fractionalEdgeY'
  | 'nozzleSizeMm'
>;

/**
 * Where the middle of the tag stands along the strip, from the middle of the
 * grid. That is the middle of a whole cell, because an outer edge can have a
 * connector slot on each cell line, which would cut into the tag.
 */
export function fitCheckTagCenterMm(plate: TaggedPlate, tag: FitCheckTag): number {
  const [cells, pitch, edge, before, after] =
    tag.side === 'back'
      ? [
          plate.width,
          plate.gridUnitMm,
          plate.fractionalEdgeX,
          plate.paddingLeft,
          plate.paddingRight,
        ]
      : [
          plate.depth,
          plate.gridUnitMmY ?? plate.gridUnitMm,
          plate.fractionalEdgeY,
          plate.paddingFront,
          plate.paddingBack,
        ];
  const whole = Math.floor(cells);
  const lead = edge === 'start' ? cells - whole : 0;
  const cell = whole === 0 ? cells / 2 : lead + Math.floor((whole - 1) / 2) + 0.5;
  const { bodyMm, pointMm } = fitCheckTagSize(tag.text, plate.nozzleSizeMm);
  const reach = (bodyMm + pointMm) / 2 + MARGIN_MM;
  const half = (cells * pitch) / 2;
  return Math.min(half + after - reach, Math.max(reach - half - before, cell * pitch - half));
}

export interface FitCheckTagRoom {
  /** Length of the piece, and its size across. */
  readonly alongMm: number;
  readonly crossMm: number;
  /** Free space beside the piece, up to the far wall of the drawer. */
  readonly intoDrawerMm: number;
  readonly bed?: FitCheckBed;
}

export interface FitCheckBed {
  readonly widthMm: number;
  readonly depthMm: number;
}

const BED_EPSILON_MM = 1e-6;

/** As the piece is exported: neither the split planner nor the plate packing turns one. */
function fitsBed(tag: FitCheckTag, { alongMm, bed }: FitCheckTagRoom, crossMm: number): boolean {
  if (bed === undefined) return true;
  const [bedAlong, bedCross] =
    tag.side === 'back' ? [bed.widthMm, bed.depthMm] : [bed.depthMm, bed.widthMm];
  return alongMm <= bedAlong + BED_EPSILON_MM && crossMm <= bedCross + BED_EPSILON_MM;
}

/**
 * The tag for a strip piece, or undefined where it would touch a drawer wall,
 * run past the ends of the piece, or take a piece that fits the bed off it.
 */
export function planFitCheckTag(
  tag: FitCheckTag,
  room: FitCheckTagRoom,
  nozzleSizeMm: number | undefined
): FitCheckTag | undefined {
  const size = fitCheckTagSize(tag.text, nozzleSizeMm);
  const fits =
    size.bodyMm + size.pointMm <= room.alongMm - 2 * MARGIN_MM &&
    size.reachMm <= room.intoDrawerMm - MARGIN_MM &&
    (fitsBed(tag, room, room.crossMm + size.reachMm) || !fitsBed(tag, room, room.crossMm));
  return fits ? tag : undefined;
}
