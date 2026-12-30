/**
 * Whether a bin design carries any text the typography settings would govern.
 *
 * Text reaches the type system from more places than the type specimen tracks:
 * wall, lid and floor text (`surfaceText`), per-compartment tab captions
 * (`compartmentTexts`), spanning-tab captions (`label.rowTexts`), and engraved
 * cutout labels on both the bin and the lid. A cutout's label only counts when
 * the cutout actually engraves it (a `text` cutout, or one with `engraveLabel`);
 * a plain cavity's label is editor metadata, not geometry. Used to hide the
 * Typography section when there is nothing for it to style.
 */

import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import { isCutoutSocketMode } from '@/shared/utils/cutoutLabelSocketPlan';
import { blankCaptionSlot, placementCaption, takesPlacedLabel } from '@/shared/utils/placedCaption';
import type { BinParams, Cutout } from '../types';

const filled = (text: string | undefined): boolean => (text?.trim() ?? '') !== '';

export function cutoutEngravesText(cutout: Cutout): boolean {
  if (cutout.shape !== 'text' && !cutout.engraveLabel) return false;
  return filled(cutout.label) || (cutout.array?.labels?.some(filled) ?? false);
}

export function engravedCutoutLabelCount(params: BinParams): number {
  const cutouts = [...params.cutouts, ...(params.lid.cutouts ?? [])];
  return cutouts.filter(
    (cutout) => cutout.hidden !== true && !isCutoutSocketMode(cutout) && cutoutEngravesText(cutout)
  ).length;
}

export function binHasText(params: BinParams): boolean {
  const surface = params.surfaceText;
  if (surface) {
    if (filled(surface.lidText) || filled(surface.floorText)) return true;
    if (surface.walls && Object.values(surface.walls).some(filled)) return true;
  }
  if (params.compartments.compartmentTexts?.some(filled)) return true;
  if (params.label.rowTexts?.some(filled)) return true;
  if (planLowFrontLabel(params).plates.some(({ text }) => filled(text))) return true;
  if (params.cutouts.some(cutoutEngravesText)) return true;
  if (params.lid.cutouts?.some(cutoutEngravesText)) return true;
  return false;
}

/**
 * {@link binHasText}, plus the caption a blank single tab, or a floor that
 * follows the bin, takes from a linked placed bin's layout label. That caption
 * lives on the layout, not the design, yet it is printed in the design's
 * typography.
 */
export function designHasText(
  params: BinParams,
  linkedBinLabels: readonly string[],
  nozzleSizeMm: number | undefined
): boolean {
  if (binHasText(params)) return true;
  if (!linkedBinLabels.some((name) => placementCaption(name) !== null)) return false;
  return blankCaptionSlot(params, nozzleSizeMm) !== null || takesPlacedLabel(params);
}
