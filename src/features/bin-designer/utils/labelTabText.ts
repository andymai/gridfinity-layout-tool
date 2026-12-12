import { effectiveLabelSocketClearance } from '@/shared/constants/labelPlates';
import { spanningTabEligible } from '@/shared/types/bin';
import { planLabelSockets } from '@/shared/utils/labelSocketPlan';
import type { BinParams } from '../types';
import { cutoutInterior } from './binDimensions';
import { getCompartmentReadingOrder } from './compartments';

/**
 * Whether the captions are indexed by row rather than by compartment. Socket
 * mode forces rows when no compartment is wide enough for its own plate.
 */
export function labelTabsSpanRows(params: BinParams, nozzleSizeMm: number | undefined): boolean {
  const { label, compartments } = params;
  if (label.span === true) return true;
  if ((label.mode ?? 'text') !== 'socket') return false;
  const clearanceMm = effectiveLabelSocketClearance(nozzleSizeMm, label.plateFitOffset);
  const plan = planLabelSockets(
    compartments,
    cutoutInterior(params).innerW,
    clearanceMm,
    label.width
  );
  return plan.spanningWidthU !== null;
}

/**
 * The rows that host a spanning tab, judged by the worker's own eligibility, so
 * no caption is offered for a row that would render nothing.
 */
export function spanningCaptionRows(params: BinParams): number[] {
  const { label, compartments } = params;
  const edges = label.edges ?? 'back';
  const fit = {
    tabDepth: label.depth,
    inset: label.inset ?? 0,
    cellD: cutoutInterior(params).innerD / compartments.rows,
    bothEdges: edges === 'both',
  };
  const rows: number[] = [];
  for (let row = 0; row < compartments.rows; row++) {
    const hosts =
      ((edges === 'back' || edges === 'both') &&
        spanningTabEligible(compartments, row, 'back', fit)) ||
      ((edges === 'front' || edges === 'both') &&
        spanningTabEligible(compartments, row, 'front', fit));
    if (hosts) rows.push(row);
  }
  return rows;
}

/** The captions the Label tabs text list shows: one per tab that will exist. */
export function labelTabCaptions(params: BinParams, nozzleSizeMm: number | undefined): string[] {
  if (labelTabsSpanRows(params, nozzleSizeMm)) {
    const texts = params.label.rowTexts ?? [];
    return spanningCaptionRows(params).map((row) => texts[row] ?? '');
  }
  const texts = params.compartments.compartmentTexts ?? [];
  return getCompartmentReadingOrder(params.compartments).map((id) => texts[id] ?? '');
}

export function labelTabTextFill(
  params: BinParams,
  nozzleSizeMm: number | undefined
): { filled: number; total: number } {
  const captions = labelTabCaptions(params, nozzleSizeMm);
  return {
    filled: captions.filter((text) => text.trim() !== '').length,
    total: captions.length,
  };
}
