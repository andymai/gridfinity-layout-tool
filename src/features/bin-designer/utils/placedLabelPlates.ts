import { effectiveLabelSocketClearance } from '@/shared/constants/labelPlates';
import type { LabelPlateIconId, LabelPlateWidthU } from '@/shared/constants/labelPlates';
import {
  layoutUnitsKey,
  unitsForPlacement,
  withLayoutUnits,
} from '@/shared/generation/layoutUnits';
import type { LayoutUnits } from '@/shared/generation/layoutUnits';
import type { BinParams } from '@/shared/types/bin';
import { planLabelPlates } from '@/shared/utils/labelSocketPlan';
import type { LabelPlatePlanEntry } from '@/shared/utils/labelSocketPlan';
import { withPlacedCaption } from '@/shared/utils/placedCaption';
import { binDimensions, cutoutInterior } from './binDimensions';

export interface PlacedPlate {
  readonly widthU: LabelPlateWidthU;
  readonly text: string;
  readonly icon?: LabelPlateIconId;
}

/**
 * The label plates of a design's placed bins, before the bed-fit check: every plate of the
 * design's plan repeats for each bin, with that bin's caption. Empty when the plan has none.
 */
export function placedLabelPlates(
  params: BinParams,
  designName: string,
  binLabels: readonly string[],
  nozzleSizeMm: number
): PlacedPlate[] {
  const clearanceMm = effectiveLabelSocketClearance(nozzleSizeMm, params.label.plateFitOffset);
  const dims = binDimensions(params);
  // Expanded interior, matching the worker's socket frame (see `useCutoutSocketPlan`).
  const inner = cutoutInterior(params);
  const planFor = (source: BinParams): LabelPlatePlanEntry[] =>
    planLabelPlates({
      params: source,
      innerWmm: inner.innerW,
      innerDmm: inner.innerD,
      wallHeightMm: dims.wallHeight,
      clearanceMm,
    });
  const planned = planFor(params);
  if (planned.length === 0) return [];

  // A blank row plate that stands in for compartments too narrow for their own takes each
  // bin's label, which names what the bin holds.
  return binLabels.flatMap((label) => {
    const captioned = withPlacedCaption(params, label, nozzleSizeMm);
    return (captioned === params ? planned : planFor(captioned)).map((p) => ({
      widthU: p.widthU,
      text:
        p.scope === 'row' && p.rowsForced === true && p.text === ''
          ? label.trim() || designName
          : p.text,
      ...(p.icon !== undefined ? { icon: p.icon } : {}),
    }));
  });
}

/** The label plates of a design's bins in a layout, sized for the sockets that each bin has there. */
export function layoutLabelPlates(
  params: BinParams,
  designName: string,
  bins: readonly { readonly label: string; readonly width: number; readonly depth: number }[],
  layout: LayoutUnits,
  nozzleSizeMm: number
): PlacedPlate[] {
  const byUnits = new Map<string, { units: LayoutUnits; labels: string[] }>();
  for (const bin of bins) {
    const units = unitsForPlacement(layout, bin, params);
    const key = layoutUnitsKey(units);
    const group = byUnits.get(key) ?? { units, labels: [] };
    group.labels.push(bin.label);
    byUnits.set(key, group);
  }
  return [...byUnits.values()].flatMap(({ units, labels }) =>
    placedLabelPlates(withLayoutUnits(params, units), designName, labels, nozzleSizeMm)
  );
}
