import { effectiveGridUnitMmY } from '@/core/types';
import type { Drawer, Layout, StoredBaseplateParams } from '@/core/types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { buildFullParams } from './buildFullParams';

/** The layout fields that a plate builds from, besides its stored settings. */
export type PlateLayout = Pick<
  Layout,
  | 'gridUnitMm'
  | 'gridUnitMmY'
  | 'magnetAnchor'
  | 'lowProfileBase'
  | 'printBedSize'
  | 'printBedDepth'
  | 'baseplateParams'
> & {
  readonly drawer: Pick<
    Drawer,
    | 'width'
    | 'depth'
    | 'outline'
    | 'fractionalEdgeX'
    | 'fractionalEdgeY'
    | 'gridShiftX'
    | 'gridShiftY'
  >;
};

export interface StoredGenerationInput {
  readonly params: ResolvedBaseplateParams;
  readonly bedWidthMm: number;
  readonly bedDepthMm: number;
}

/**
 * What the plate of a layout builds from, with no store: the page gives the
 * open layout, and an agent tool gives the layout that its link opens. A given
 * grid shift stands in for the drawer's own. `split` is false for a plate that
 * exports whole, whose screws land where one piece puts them.
 */
export function layoutGenerationInput(
  layout: PlateLayout,
  stored: StoredBaseplateParams,
  nozzleSizeMm?: number,
  gridShift: { readonly x: number; readonly y: number } | null = null,
  lowProfileBase?: boolean | null,
  split = true
): StoredGenerationInput {
  const bedWidthMm = layout.printBedSize;
  const bedDepthMm = layout.printBedDepth ?? layout.printBedSize;
  const params = buildFullParams(
    stored,
    layout.drawer.width,
    layout.drawer.depth,
    layout.gridUnitMm,
    layout.drawer.fractionalEdgeX ?? 'end',
    layout.drawer.fractionalEdgeY ?? 'end',
    nozzleSizeMm,
    layout.drawer.outline,
    layout.magnetAnchor,
    effectiveGridUnitMmY(layout),
    gridShift?.x ?? layout.drawer.gridShiftX ?? 0,
    gridShift?.y ?? layout.drawer.gridShiftY ?? 0,
    lowProfileBase ?? layout.lowProfileBase,
    split ? { widthMm: bedWidthMm, depthMm: bedDepthMm } : undefined
  );
  return { params, bedWidthMm, bedDepthMm };
}

/**
 * The mount-down screw pad a layout's plate prints with, decided against the
 * pieces its print bed splits it into, for readouts that need the plate's
 * height without building its params. `lowProfileBase` overrides the layout's,
 * to ask what the plate would be with it toggled.
 */
export function plateScrewPadMm(
  layout: PlateLayout,
  nozzleSizeMm: number,
  lowProfileBase?: boolean
): number {
  const stored = layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;
  if (stored.screwHoles?.enabled !== true) return 0;
  const { params } = layoutGenerationInput(layout, stored, nozzleSizeMm, null, lowProfileBase);
  return params.screwPadThicknessMm ?? 0;
}
