import { effectiveGridUnitMmY } from '@/core/types';
import type { Layout, StoredBaseplateParams } from '@/core/types';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { buildFullParams } from './buildFullParams';

export interface StoredGenerationInput {
  readonly params: ResolvedBaseplateParams;
  readonly bedWidthMm: number;
  readonly bedDepthMm: number;
}

/**
 * What the plate of a layout builds from, with no store: the page gives the
 * open layout, and an agent tool gives the layout that its link opens. A given
 * grid shift stands in for the drawer's own.
 */
export function layoutGenerationInput(
  layout: Layout,
  stored: StoredBaseplateParams,
  nozzleSizeMm?: number,
  gridShift: { readonly x: number; readonly y: number } | null = null,
  lowProfileBase: boolean | null = null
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
    { widthMm: bedWidthMm, depthMm: bedDepthMm }
  );
  return { params, bedWidthMm, bedDepthMm };
}
