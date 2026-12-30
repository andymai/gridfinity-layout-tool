/**
 * A placed bin's layout label as its linked design's caption.
 *
 * Several layout bins link to one design, and a design with a single label
 * caption has nowhere to say which bin holds what. When that one caption is
 * blank, each placement prints its own layout label there instead. A design
 * with several captions has no sensible label-to-caption mapping, and one with
 * its own text keeps it, so neither changes. A blank floor text means no text,
 * so the floor follows the label only where `floorTextFromBin` asks for it.
 *
 * An overlay on the params a placement is built from, like a placed overhang or
 * slant: nothing here is persisted onto the design or the bin.
 */

import type { BinParams } from '@/shared/types/bin';
import { effectiveLabelSocketClearance } from '@/shared/constants/labelPlates';
import { isPartialMask } from './cellMask';
import { floorTextHostBlock } from './floorTextHost';
import { captionRows } from '@/shared/utils/labelList';
import { labelTabsSpanRows } from './labelSocketPlan';
import { isSlottedBody } from './slotFreeWalls';

export interface CaptionSlot {
  readonly scope: 'compartment' | 'row';
  readonly index: number;
}

/**
 * The design's caption slot when it has exactly one and it is blank, else null.
 *
 * `nozzleSizeMm` decides whether a socket design's plates fall back to one per
 * row, so it must be the nozzle the design is built for; it defaults to the one
 * merged onto `params` at a generation boundary.
 */
export function blankCaptionSlot(
  params: BinParams,
  nozzleSizeMm: number | undefined = params.nozzleSizeMm
): CaptionSlot | null {
  const { label, compartments } = params;
  if (!buildsLabelTabs(params)) return null;

  const clearanceMm = effectiveLabelSocketClearance(nozzleSizeMm, label.plateFitOffset);
  if (labelTabsSpanRows(params, clearanceMm)) {
    const row = soleTabRow(params);
    if (row === null || (label.rowTexts?.[row] ?? '').trim() !== '') return null;
    return { scope: 'row', index: row };
  }

  if (new Set(compartments.cells).size !== 1) return null;
  const id = compartments.cells[0];
  if ((compartments.compartmentTexts?.[id] ?? '').trim() !== '') return null;
  return { scope: 'compartment', index: id };
}

export function buildsLabelTabs(params: BinParams): boolean {
  // Neither a slotted body nor a custom footprint builds label tabs.
  return params.label.enabled && !isSlottedBody(params) && !isPartialMask(params.cellMask);
}

/**
 * The captions the label tabs engrave: row text when the tabs run one per row,
 * else compartment text. `nozzleSizeMm` matters as in {@link blankCaptionSlot}.
 */
export function engravedCaptions(
  params: BinParams,
  nozzleSizeMm: number | undefined = params.nozzleSizeMm
): readonly string[] {
  if (!buildsLabelTabs(params)) return [];
  const { label, compartments } = params;
  const clearanceMm = effectiveLabelSocketClearance(nozzleSizeMm, label.plateFitOffset);
  return labelTabsSpanRows(params, clearanceMm)
    ? (label.rowTexts ?? [])
    : (compartments.compartmentTexts ?? []);
}

function soleTabRow(params: BinParams): number | null {
  const rows = captionRows(params);
  return rows.length === 1 ? rows[0] : null;
}

export function placementCaption(binLabel: string): string | null {
  const caption = binLabel.trim();
  return caption === '' ? null : caption;
}

function withEntry(texts: readonly string[] | undefined, index: number, text: string): string[] {
  const next = Array.from(
    { length: Math.max(texts?.length ?? 0, index + 1) },
    (_, i) => texts?.[i] ?? ''
  );
  next[index] = text;
  return next;
}

/**
 * `params` with its blank single caption filled from `binLabel`, or the same
 * reference when the placement keeps the design's captions. Covers plates too:
 * a socket design's caption is what its plate prints.
 */
export function withPlacedCaption(
  params: BinParams,
  binLabel: string,
  nozzleSizeMm?: number
): BinParams {
  const caption = placementCaption(binLabel);
  if (caption === null) return params;
  const slot = blankCaptionSlot(params, nozzleSizeMm);
  if (slot === null) return params;
  if (slot.scope === 'row') {
    return {
      ...params,
      label: { ...params.label, rowTexts: withEntry(params.label.rowTexts, slot.index, caption) },
    };
  }
  return {
    ...params,
    compartments: {
      ...params.compartments,
      compartmentTexts: withEntry(params.compartments.compartmentTexts, slot.index, caption),
    },
  };
}

// A socket tab's caption is printed on its plate, never cut into the tab, so a
// socket design's body stays the design's own and its placements keep sharing
// one mesh and one file.
function tabCarriesCaption(params: BinParams): boolean {
  return (params.label.mode ?? 'text') !== 'socket';
}

function withPlacedTabCaption(params: BinParams, binLabel: string): BinParams {
  return tabCarriesCaption(params) ? withPlacedCaption(params, binLabel) : params;
}

function floorFollowsBin(params: BinParams): boolean {
  return params.surfaceText?.floorTextFromBin === true && floorTextHostBlock(params) === null;
}

function withPlacedFloorText(params: BinParams, binLabel: string): BinParams {
  const floorText = placementCaption(binLabel);
  if (floorText === null || !floorFollowsBin(params)) return params;
  if (params.surfaceText?.floorText === floorText) return params;
  return { ...params, surfaceText: { ...params.surfaceText, floorText } };
}

/**
 * `params` as a bin with this layout label builds them, or the same reference
 * when the label does not reach the mesh.
 */
export function withPlacedLabel(params: BinParams, binLabel: string): BinParams {
  return withPlacedFloorText(withPlacedTabCaption(params, binLabel), binLabel);
}

/** What a note about the floor text calls a placed bin: the label that it prints there, else its design. */
export function floorTextBinName(params: BinParams, binLabel: string, designName: string): string {
  return (floorFollowsBin(params) && placementCaption(binLabel)) || designName;
}

export function takesPlacedLabel(params: BinParams): boolean {
  return (
    (tabCarriesCaption(params) && blankCaptionSlot(params) !== null) || floorFollowsBin(params)
  );
}
