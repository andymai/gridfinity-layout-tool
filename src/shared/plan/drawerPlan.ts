import { CONSTRAINTS } from '@/core/constants';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { baseplateFloorDepth } from '@/shared/printSettings/baseplateHeight';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { axisFits, tightestFit } from '@/shared/utils/drawerFit';
import type { AxisFit } from '@/shared/utils/drawerFit';
import { solveUnitsUnderCeiling, stackedTotalMm } from '@/shared/utils/heightUnits';

export const MM_PER_INCH = 25.4;

// A drawer link opens a new layout with the reader's saved default units, so
// these numbers hold for the standard units the pages state. The default
// baseplate's floor counts against the height, as in the app's readout.
const GRID_MM = GRIDFINITY_SPEC.GRID_SIZE;
const HEIGHT_UNIT_MM = GRIDFINITY_SPEC.HEIGHT_UNIT;
let plateRiseMm: number | undefined;
const plateRise = (): number => (plateRiseMm ??= baseplateFloorDepth(DEFAULT_BASEPLATE_PARAMS));
const STACK_COUNTS = [1, 2, 3] as const;

/** The smallest drawer that takes a grid: one half unit, with Half-grid mode. */
export const MIN_DRAWER_MM = CONSTRAINTS.GRID_MIN * GRID_MM;
/** The smallest drawer that a drawer link opens, because the link fits whole units. */
export const MIN_WHOLE_DRAWER_MM = GRID_MM;
export const MAX_DRAWER_MM = CONSTRAINTS.GRID_MAX * GRID_MM;

export interface DrawerSize {
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm?: number;
}

export interface GridFit {
  readonly width: number;
  readonly depth: number;
  readonly gridWidthMm: number;
  readonly gridDepthMm: number;
  readonly freeWidthMm: number;
  readonly freeDepthMm: number;
}

function gridFit(width: AxisFit, depth: AxisFit): GridFit {
  return {
    width: width.units,
    depth: depth.units,
    gridWidthMm: width.units * GRID_MM,
    gridDepthMm: depth.units * GRID_MM,
    freeWidthMm: width.slackMm,
    freeDepthMm: depth.slackMm,
  };
}

export interface StackFit {
  readonly count: number;
  readonly units: number;
  readonly totalMm: number;
}

export interface DrawerPlan {
  /**
   * The grid the drawer link opens: whole units, as `buildDrawerLinkLayout`
   * fits them. Null under one grid unit, where only half units fit.
   */
  readonly grid: GridFit | null;
  /** The tighter half-unit fit that the Fit grid card offers, or null when whole units are as tight. */
  readonly half: GridFit | null;
  /** The tallest bins for each stack count, empty without a height. */
  readonly stacks: readonly StackFit[];
}

function roundMm(value: number): number {
  return Math.round(value * 10) / 10;
}

export function formatMm(value: number): string {
  return String(roundMm(value));
}

export function toMm(value: number, unit: 'mm' | 'in'): number {
  return roundMm(unit === 'in' ? value * MM_PER_INCH : value);
}

function withinGridMax(sizeMm: number): boolean {
  return Number.isFinite(sizeMm) && sizeMm <= MAX_DRAWER_MM;
}

function measurable(sizeMm: number | undefined): sizeMm is number {
  return (
    sizeMm !== undefined &&
    Number.isFinite(sizeMm) &&
    sizeMm >= CONSTRAINTS.MEASURED_MM_MIN &&
    sizeMm <= CONSTRAINTS.MEASURED_MM_MAX
  );
}

/** Null when no grid fits inside the drawer, or the drawer is past the largest grid. */
export function planDrawer(size: DrawerSize): DrawerPlan | null {
  if (!withinGridMax(size.widthMm) || !withinGridMax(size.depthMm)) return null;

  const fit = tightestFit({ width: size.widthMm, depth: size.depthMm }, GRID_MM, GRID_MM, false);
  if (!axisFits(fit.width) || !axisFits(fit.depth)) return null;
  const grid =
    axisFits(fit.plainWidth) && axisFits(fit.plainDepth)
      ? gridFit(fit.plainWidth, fit.plainDepth)
      : null;
  const half = fit.isHalf ? gridFit(fit.width, fit.depth) : null;

  const stacks: StackFit[] = [];
  if (measurable(size.heightMm)) {
    for (const count of STACK_COUNTS) {
      const units = solveUnitsUnderCeiling(size.heightMm - plateRise(), HEIGHT_UNIT_MM, count);
      if (units === null) continue;
      stacks.push({ count, units, totalMm: stackedTotalMm(units, HEIGHT_UNIT_MM, count) });
    }
  }

  return { grid, half, stacks };
}

/**
 * The `?drawer=` link that `parseDrawerLink` reads. A link with any query is
 * not a bare `/`, so it always opens the planner it names.
 */
export function drawerLink(
  origin: string,
  size: DrawerSize,
  options: { readonly name?: string; readonly tool?: 'planner' | 'baseplate' } = {}
): string {
  let value = `${formatMm(size.widthMm)}x${formatMm(size.depthMm)}`;
  if (measurable(size.heightMm)) value += `x${formatMm(size.heightMm)}`;
  const params = new URLSearchParams({ drawer: value });
  if (options.name) params.set('name', options.name);
  const path = options.tool === 'baseplate' ? '/baseplate' : '/';
  return `${origin}${path}?${params.toString()}`;
}
