import type { Bin } from '@/core/types';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { effectiveLabelSocketClearance } from '@/shared/constants/labelPlates';
import type { LabelPlateIconId, LabelPlateWidthU } from '@/shared/constants/labelPlates';
import type { BinParams } from '@/shared/types/bin';
import { planLabelPlates } from '@/shared/utils/labelSocketPlan';
import type { LabelPlatePlanEntry } from '@/shared/utils/labelSocketPlan';
import { placedBinExport } from '@/shared/utils/placedBinExport';
import type { PlacementLayout } from '@/shared/utils/placedBinExport';
import { withPlacedCaption } from '@/shared/utils/placedCaption';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';

export interface PlacedPlate {
  readonly widthU: LabelPlateWidthU;
  readonly text: string;
  readonly icon?: LabelPlateIconId;
}

/** The label plates of one bin built from `params`, one for each socket that it gets. */
export function designLabelPlates(params: BinParams, nozzleSizeMm: number): LabelPlatePlanEntry[] {
  // Expanded interior, matching the worker's socket frame (see `useCutoutSocketPlan`).
  const inner = cutoutInterior(params);
  return planLabelPlates({
    params,
    innerWmm: inner.innerW,
    innerDmm: inner.innerD,
    wallHeightMm: binDimensions(params).wallHeight,
    clearanceMm: effectiveLabelSocketClearance(nozzleSizeMm, params.label.plateFitOffset),
  });
}

/** The plan goes over each grid unit and each cell. Not a number compares as false. */
export function canPlanPlates({ width, depth, compartments: { cols, rows } }: BinParams): boolean {
  const { MAX_DIMENSION, MAX_COMPARTMENT_GRID } = DESIGNER_CONSTRAINTS;
  return Math.max(width, depth) <= MAX_DIMENSION && Math.max(cols, rows) <= MAX_COMPARTMENT_GRID;
}

/**
 * The label plates of a design's bins in a layout, before the bed-fit check: for each bin, the
 * plates of the sockets that it gets where it stands, with its own caption.
 */
export function layoutLabelPlates(
  params: BinParams,
  designName: string,
  bins: readonly Bin[],
  layout: PlacementLayout,
  nozzleSizeMm: number
): PlacedPlate[] {
  if (!canPlanPlates(params)) return [];
  const byPlacement = new Map<string, { placed: BinParams; labels: string[] }>();
  for (const bin of bins) {
    const { key, params: placed } = placedBinExport(bin, params, layout);
    const group = byPlacement.get(key) ?? { placed, labels: [] };
    group.labels.push(bin.label);
    byPlacement.set(key, group);
  }
  return [...byPlacement.values()].flatMap(({ placed, labels }) =>
    captionedPlates(placed, designName, labels, nozzleSizeMm)
  );
}

function captionedPlates(
  params: BinParams,
  designName: string,
  binLabels: readonly string[],
  nozzleSizeMm: number
): PlacedPlate[] {
  const planned = designLabelPlates(params, nozzleSizeMm);
  if (planned.length === 0) return [];

  // A blank row plate that stands in for compartments too narrow for their own takes each
  // bin's label, which names what the bin holds.
  return binLabels.flatMap((label) => {
    const captioned = withPlacedCaption(params, label, nozzleSizeMm);
    const plates = captioned === params ? planned : designLabelPlates(captioned, nozzleSizeMm);
    return plates.map((p) => ({
      widthU: p.widthU,
      text:
        p.scope === 'row' && p.rowsForced === true && p.text === ''
          ? label.trim() || designName
          : p.text,
      ...(p.icon !== undefined ? { icon: p.icon } : {}),
    }));
  });
}
