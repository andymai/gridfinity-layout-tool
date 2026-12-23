/**
 * The tag on a drawer fit check strip: a small plate on the side of the strip
 * that faces into the drawer. It carries the piece's mark, and its pointed end
 * shows which way the strip runs, even where the font is missing.
 *
 * The strip itself has no flat face wide enough for a printable letter: the
 * pockets leave a rail under 3 mm wide, and a low-profile plate is too short
 * for one on its side.
 */

import type { FitCheckTag } from '@/shared/types/bin';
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

/**
 * The tag for a strip piece, or undefined where it would touch a drawer wall or
 * run past the ends of the piece.
 */
export function planFitCheckTag(
  tag: FitCheckTag,
  room: { readonly alongMm: number; readonly intoDrawerMm: number },
  nozzleSizeMm: number | undefined
): FitCheckTag | undefined {
  const size = fitCheckTagSize(tag.text, nozzleSizeMm);
  const fits =
    size.bodyMm + size.pointMm <= room.alongMm - 2 * MARGIN_MM &&
    size.reachMm <= room.intoDrawerMm - MARGIN_MM;
  return fits ? tag : undefined;
}
