import type { DesignSlantFacts } from '@/core/types';
import { CONSTRAINTS } from '@/core/constants';

/** What a design's registry entry records about how far it stands above what it lands on. */
export interface SavedRise {
  readonly kind?: string;
  readonly height: number;
  readonly assembledRiseMm?: number;
  readonly lowProfileRiseDeltaMm?: number;
  readonly riseHeightUnits?: number;
  readonly slant?: Pick<DesignSlantFacts, 'heightUnitMm'>;
}

/** Only a parametric bin is rebuilt in the layout's units and on its foot. */
export function isRebuiltInLayout(ref: Pick<SavedRise, 'kind'>): boolean {
  return ref.kind === undefined || ref.kind === 'bin';
}

/**
 * How far a placed design stands above what it lands on, in mm, or undefined
 * for an entry with no rise. Saved in the design's own height unit, and printed
 * in the layout's.
 */
export function linkedRiseMm(
  ref: SavedRise,
  layout: { readonly heightUnitMm: number; readonly lowProfileBase?: boolean }
): number | undefined {
  if (ref.assembledRiseMm === undefined || !isRebuiltInLayout(ref)) return ref.assembledRiseMm;
  const savedUnitMm = ref.slant?.heightUnitMm ?? CONSTRAINTS.HEIGHT_UNIT_MM_DEFAULT;
  return (
    ref.assembledRiseMm +
    (ref.riseHeightUnits ?? ref.height) * (layout.heightUnitMm - savedUnitMm) -
    (layout.lowProfileBase === true ? (ref.lowProfileRiseDeltaMm ?? 0) : 0)
  );
}
