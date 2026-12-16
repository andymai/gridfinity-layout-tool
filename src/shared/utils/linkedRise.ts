import type { DesignSlantFacts } from '@/core/types';
import { CONSTRAINTS } from '@/core/constants';
import { lidTopForUnitsMm } from './lidHeightUnits';

/** A seated lid whose height is set in height units, as the design was saved. */
export interface SavedLidUnits {
  readonly units: number;
  /** Where its top stood above the rim, and where it would with no extra height. */
  readonly topMm: number;
  readonly stockTopMm: number;
}

/** What a design's registry entry records about how far it stands above what it lands on. */
export interface SavedRise {
  readonly kind?: string;
  readonly height: number;
  readonly assembledRiseMm?: number;
  readonly lowProfileRiseDeltaMm?: number;
  readonly riseHeightUnits?: number;
  readonly lidInUnits?: SavedLidUnits;
  readonly slant?: Pick<DesignSlantFacts, 'heightUnitMm'>;
}

/** Only a parametric bin is rebuilt in the layout's units and on its foot. */
export function isRebuiltInLayout(ref: Pick<SavedRise, 'kind'>): boolean {
  return ref.kind === undefined || ref.kind === 'bin';
}

/**
 * How far a placed design stands above what it lands on, in mm, or undefined
 * for an entry with no rise. Saved in the design's own height unit, and printed
 * in the layout's. For a layout unit under 5 mm a lid can sink below the rim,
 * and under 7 mm a hinged lid's plate thickens in steps: both are left out.
 */
export function linkedRiseMm(
  ref: SavedRise,
  layout: { readonly heightUnitMm: number; readonly lowProfileBase?: boolean }
): number | undefined {
  if (ref.assembledRiseMm === undefined || !isRebuiltInLayout(ref)) return ref.assembledRiseMm;
  const { heightUnitMm } = layout;
  const growthMm = heightUnitMm - (ref.slant?.heightUnitMm ?? CONSTRAINTS.HEIGHT_UNIT_MM_DEFAULT);
  const lowMm = layout.lowProfileBase === true ? (ref.lowProfileRiseDeltaMm ?? 0) : 0;
  const riseMm = ref.assembledRiseMm + (ref.riseHeightUnits ?? ref.height) * growthMm - lowMm;
  const lid = ref.lidInUnits;
  if (lid === undefined) return riseMm;
  // That rise keeps the lid's extra height, which its size in units replaces.
  const keptTopMm = lid.topMm + growthMm - lowMm;
  const stockTopMm = lid.stockTopMm + growthMm - lowMm;
  return riseMm - keptTopMm + (lidTopForUnitsMm(lid.units, stockTopMm, heightUnitMm) ?? keptTopMm);
}
