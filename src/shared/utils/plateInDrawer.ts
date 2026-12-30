import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { Layout, StoredBaseplateParams } from '@/core/types';
import { plateGridOf } from './centerGrid';
import { fillPaddingToDrawer, plateDrawerOverflow } from './fitPaddingToDrawer';

const MEETS_EPSILON_MM = 0.05;

interface PlateInDrawer {
  readonly params: StoredBaseplateParams;
  readonly pitch: { readonly width: number; readonly depth: number };
  readonly gridMm: { readonly width: number; readonly depth: number };
  readonly measured: { readonly width: number; readonly depth: number };
}

const paramsOf = (layout: Layout): StoredBaseplateParams =>
  layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;

/** Null when the drawer does not size the plate: no measurement, a custom shape, or an unsynced plate. */
function plateInDrawer(layout: Layout): PlateInDrawer | null {
  const params = paramsOf(layout);
  const grid = plateGridOf(layout, params);
  if (grid?.measured === undefined) return null;
  return {
    params,
    pitch: { width: grid.gridUnitMm, depth: grid.gridUnitMmY },
    gridMm: { width: grid.width * grid.gridUnitMm, depth: grid.depth * grid.gridUnitMmY },
    measured: grid.measured,
  };
}

const hasMargins = (params: StoredBaseplateParams): boolean =>
  params.paddingLeft + params.paddingRight + params.paddingFront + params.paddingBack > 0;

/** True when the margins take the plate to the walls of the measured drawer on both axes. */
export function plateMeetsDrawer(layout: Layout): boolean {
  const plate = plateInDrawer(layout);
  if (plate === null || !hasMargins(plate.params)) return false;
  const { params, gridMm, measured } = plate;
  const gapX = measured.width - gridMm.width - params.paddingLeft - params.paddingRight;
  const gapY = measured.depth - gridMm.depth - params.paddingFront - params.paddingBack;
  return Math.abs(gapX) <= MEETS_EPSILON_MM && Math.abs(gapY) <= MEETS_EPSILON_MM;
}

/** True for margins that nobody chose: none at all, or the ones that fill the drawer. */
export function plateFollowsDrawer(layout: Layout): boolean {
  const params = paramsOf(layout);
  return hasMargins(params) ? plateMeetsDrawer(layout) : params.paddingAnchor !== 'custom';
}

/**
 * The plate that fills the gap between the grid and the walls of the measured drawer. Null while
 * the grid is larger than the drawer, or while the drawer has room for another unit.
 */
export function plateThatFillsDrawer(layout: Layout): StoredBaseplateParams | null {
  const plate = plateInDrawer(layout);
  if (plate === null) return null;
  const { params, pitch, gridMm, measured } = plate;
  if (
    plateDrawerOverflow(gridMm.width, gridMm.depth, measured) !== null ||
    measured.width - gridMm.width >= pitch.width ||
    measured.depth - gridMm.depth >= pitch.depth
  ) {
    return null;
  }
  const { clamped: _clamped, ...margins } = fillPaddingToDrawer(
    params,
    gridMm.width,
    gridMm.depth,
    measured
  );
  return {
    ...params,
    ...margins,
    ...(hasMargins(params) ? {} : { paddingAnchor: params.paddingAnchor ?? 'c' }),
  };
}
