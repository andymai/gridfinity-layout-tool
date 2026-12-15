/**
 * The box and style of each text element and pocket caption, as the bin and
 * lid builds fit them. The stroke guard measures the same hosts, so the room
 * it reports is the room the build has.
 */

import type { Cutout, CutoutArrayConfig, TextMode, TextStyleDefaults } from '@/shared/types/bin';
import { resolveTextStyle, ZERO_TEXT_OFFSET } from '@/shared/types/bin';
import {
  cutoutLabelPlacement,
  expandBandToInterior,
  fitLabelRoom,
  hasExplicitLabelSize,
  withCenteredTextPlacement,
} from '@/shared/utils/cutoutLabel';
import { isCutoutEngraveMode } from '@/shared/utils/cutoutLabelSocketPlan';
import { labelledInstances } from '@/shared/utils/cutoutArray';
import type { LidCutoutInputs } from '@/shared/utils/lidInputs';
import type { ResolvedTextStyle, TextHostOptions } from './textBuilder';

export type CaptionMode = 'engrave' | 'emboss' | 'flat';

export interface PlacedCaption {
  readonly host: TextHostOptions;
  readonly mode: CaptionMode;
  readonly centerX: number;
  readonly centerY: number;
}

export interface LabelledInstance {
  /** The cutout whose cavity the caption belongs to; a repeat's instances share it. */
  readonly master: Cutout;
  readonly instance: Cutout;
  readonly label: string;
}

/** Through-cut would punch the floor or the plate, so it engraves. */
export function cutoutLabelMode(mode: TextMode): CaptionMode {
  return mode === 'emboss' || mode === 'flat' ? mode : 'engrave';
}

/** Every caption that a set of cutouts engraves: one per labelled instance. */
export function labelledCaptions(cutouts: readonly Cutout[]): LabelledInstance[] {
  const out: LabelledInstance[] = [];
  for (const master of cutouts) {
    if (!isCutoutEngraveMode(master)) continue;
    for (const instance of labelledInstances(master)) {
      const label = instance.label.trim();
      if (label !== '') out.push({ master, instance, label });
    }
  }
  return out;
}

/**
 * The placement decides where a caption goes, so the design's anchor and
 * offset must not move it again inside its box. The typographic fields apply.
 */
function placedStyle(style: ResolvedTextStyle, mode: CaptionMode): ResolvedTextStyle {
  return { ...style, mode, anchor: 'center', offset: ZERO_TEXT_OFFSET };
}

/** A text element's size is explicit by nature, whatever a hand-authored style says. */
function fixedSized(style: ResolvedTextStyle): ResolvedTextStyle {
  return style.sizeMode === 'fixed' ? style : { ...style, sizeMode: 'fixed' };
}

/**
 * A pocket caption in the bin interior, or null when it has no room.
 *
 * An explicit size is a target: the band widens to the interior and skips the
 * repeat's pitch cap, so the caption shrinks only when the bin cannot hold it.
 * Auto-fit keeps the anchor band, capped to the room one copy of a repeat owns.
 */
export function pocketCaption(
  instance: Cutout,
  label: string,
  textDefaults: TextStyleDefaults,
  innerW: number,
  innerD: number,
  repeat: CutoutArrayConfig | undefined
): PlacedCaption | null {
  const originX = -innerW / 2;
  const originY = -innerD / 2;
  const placement = cutoutLabelPlacement(
    withCenteredTextPlacement(instance),
    innerW,
    innerD,
    originX,
    originY
  );
  if (!placement) return null;
  const { availW, availD } = hasExplicitLabelSize(instance)
    ? expandBandToInterior(placement, innerW, innerD, originX, originY)
    : fitLabelRoom(placement.availW, placement.availD, repeat);
  const resolved = resolveTextStyle(textDefaults, instance.textStyle);
  const style = instance.shape === 'text' ? fixedSized(resolved) : resolved;
  const mode = cutoutLabelMode(style.mode);
  return {
    host: { text: label, style: placedStyle(style, mode), availW, availD },
    mode,
    centerX: placement.centerX,
    centerY: placement.centerY,
  };
}

/** The lid's text elements: lid cutouts of the `text` shape that engrave a caption. */
export function lidTextElements(cutouts: LidCutoutInputs): LabelledInstance[] {
  return labelledCaptions(cutouts.shapes.filter((c) => c.shape === 'text' && c.hidden !== true));
}

/**
 * A lid text element's caption, or null when it has no room. A text element
 * carries an explicit size, so its box is the room around its center inside
 * the window, never the element's own estimated box.
 */
export function lidElementCaption(
  instance: Cutout,
  label: string,
  cutouts: LidCutoutInputs
): PlacedCaption | null {
  const { window, textDefaults } = cutouts;
  const originX = -window.spanW / 2;
  const originY = -window.spanD / 2;
  const placement = cutoutLabelPlacement(
    withCenteredTextPlacement(instance),
    window.spanW,
    window.spanD,
    originX,
    originY
  );
  if (!placement) return null;
  const band = expandBandToInterior(placement, window.spanW, window.spanD, originX, originY);
  const style = fixedSized(resolveTextStyle(textDefaults, instance.textStyle));
  const mode = cutoutLabelMode(style.mode);
  return {
    host: {
      text: label,
      style: placedStyle(style, mode),
      availW: band.availW,
      availD: band.availD,
    },
    mode,
    centerX: placement.centerX + window.offsetX,
    centerY: placement.centerY + window.offsetY,
  };
}
