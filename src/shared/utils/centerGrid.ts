import { gridUnits, mm } from '@/core/types';
import type { Drawer, GridUnits, StoredBaseplateParams } from '@/core/types';
import { distributePaddings } from './computeAnchoredPaddings';
import type { AnchoredPaddings } from './computeAnchoredPaddings';

interface Margins {
  readonly paddingLeft: number;
  readonly paddingRight: number;
  readonly paddingFront: number;
  readonly paddingBack: number;
}

/** The cells of a plate and the margins around them. */
export interface PlateGrid extends Margins {
  readonly width: number;
  readonly depth: number;
  readonly gridUnitMm: number;
  readonly gridUnitMmY: number;
  /** The inside of the drawer in mm, when the user measured it. */
  readonly measured?: { readonly width: number; readonly depth: number };
}

export type CenteredGrid = Omit<AnchoredPaddings, 'clamped'> & {
  readonly width: GridUnits;
  readonly depth: GridUnits;
};

/** What a centered grid writes. `drawer` is null when the drawer keeps its size. */
export interface GridWrites {
  readonly params: StoredBaseplateParams;
  readonly drawer: {
    readonly width: GridUnits;
    readonly depth: GridUnits;
    readonly shiftBins?: { readonly x: number; readonly y: number };
  } | null;
  /** Set when the same change switches the base, which moves the walls that lean. */
  readonly lowProfileBase?: boolean;
}

const SPLIT_STEP_MM = 0.01;
const EPS = 1e-6;

interface Axis {
  readonly cells: number;
  readonly pitchMm: number;
  readonly start: number;
  readonly end: number;
  readonly drawerMm: number | undefined;
  readonly freedMm: number;
}

function marginTotal({ cells, pitchMm, start, end, drawerMm, freedMm }: Axis): number {
  const kept = start + end + freedMm;
  if (drawerMm === undefined) return kept;
  const room = Math.max(0, Math.floor((drawerMm - cells * pitchMm) * 100 + EPS) / 100);
  // A drawer with room for one more cell is not full yet, so that room is no margin.
  if (start + end === 0 && room < pitchMm) return room;
  return Math.min(kept, room);
}

/** Equal margins split from an odd total differ by a rounding step, so a new split would only swap them. */
const isEven = ({ start, end }: Axis, total: number): boolean =>
  Math.abs(start - end) <= SPLIT_STEP_MM + EPS && Math.abs(start + end - total) < SPLIT_STEP_MM / 2;

// A drawer can hold another part of a cell, but a bin shifts in half steps only.
const wholeCells = (cells: number): number =>
  cells > 1 && cells % 1 === 0.5 ? Math.floor(cells) : cells;

function centered(
  grid: PlateGrid,
  width: number,
  depth: number
): CenteredGrid & Pick<AnchoredPaddings, 'clamped'> {
  const x: Axis = {
    cells: width,
    pitchMm: grid.gridUnitMm,
    start: grid.paddingLeft,
    end: grid.paddingRight,
    drawerMm: grid.measured?.width,
    freedMm: (grid.width - width) * grid.gridUnitMm,
  };
  const y: Axis = {
    cells: depth,
    pitchMm: grid.gridUnitMmY,
    start: grid.paddingFront,
    end: grid.paddingBack,
    drawerMm: grid.measured?.depth,
    freedMm: (grid.depth - depth) * grid.gridUnitMmY,
  };
  const totals = { x: marginTotal(x), y: marginTotal(y) };
  const split = distributePaddings(totals, { x: 0.5, y: 0.5 });
  const evenX = isEven(x, totals.x);
  const evenY = isEven(y, totals.y);
  return {
    width: gridUnits(width),
    depth: gridUnits(depth),
    paddingLeft: evenX ? mm(x.start) : split.paddingLeft,
    paddingRight: evenX ? mm(x.end) : split.paddingRight,
    paddingFront: evenY ? mm(y.start) : split.paddingFront,
    paddingBack: evenY ? mm(y.end) : split.paddingBack,
    clamped: split.clamped,
  };
}

/** The same cells with equal margins on opposite sides, inside the measured drawer. */
export function centerGrid(grid: PlateGrid): CenteredGrid {
  const { clamped: _clamped, ...to } = centered(grid, grid.width, grid.depth);
  return to;
}

/**
 * The grid without its half cells, whose room goes to the margins. Null when it has none to drop,
 * and when the margins cannot take the room, since the plate would shrink.
 */
export function centerWholeCells(grid: PlateGrid): CenteredGrid | null {
  const width = wholeCells(grid.width);
  const depth = wholeCells(grid.depth);
  if (width === grid.width && depth === grid.depth) return null;
  const { clamped, ...to } = centered(grid, width, depth);
  return clamped ? null : to;
}

export const sameMargins = (a: Margins, b: Margins): boolean =>
  a.paddingLeft === b.paddingLeft &&
  a.paddingRight === b.paddingRight &&
  a.paddingFront === b.paddingFront &&
  a.paddingBack === b.paddingBack;

export type GridDrawer = Pick<
  Drawer,
  'width' | 'depth' | 'outline' | 'measuredMm' | 'fractionalEdgeX' | 'fractionalEdgeY'
>;

interface GridLayout {
  readonly drawer: GridDrawer;
  readonly gridUnitMm: number;
  readonly gridUnitMmY?: number;
}

/**
 * The grid that the plate prints. Null for a synced plate in a shaped drawer:
 * there the shape sets the margins, and the grid shift moves the grid.
 */
export function plateGridOf(layout: GridLayout, params: StoredBaseplateParams): PlateGrid | null {
  const { drawer } = layout;
  const synced = params.syncWithLayout !== false;
  if (synced && drawer.outline !== undefined) return null;
  return {
    width: synced ? drawer.width : (params.baseplateWidth ?? drawer.width),
    depth: synced ? drawer.depth : (params.baseplateDepth ?? drawer.depth),
    gridUnitMm: layout.gridUnitMm,
    gridUnitMmY: layout.gridUnitMmY ?? layout.gridUnitMm,
    paddingLeft: params.paddingLeft,
    paddingRight: params.paddingRight,
    paddingFront: params.paddingFront,
    paddingBack: params.paddingBack,
    ...(synced && drawer.measuredMm !== undefined ? { measured: drawer.measuredMm } : {}),
  };
}

/** The settings that put a centered grid on the plate, and on the drawer that it syncs with. */
export function gridWrites(
  layout: GridLayout,
  params: StoredBaseplateParams,
  to: CenteredGrid
): GridWrites {
  const { width, depth, ...margins } = to;
  const next: StoredBaseplateParams = { ...params, ...margins, paddingAnchor: 'c' };
  const { drawer } = layout;
  const synced = params.syncWithLayout !== false;
  const from = synced
    ? drawer
    : {
        width: params.baseplateWidth ?? drawer.width,
        depth: params.baseplateDepth ?? drawer.depth,
      };
  if (width === from.width && depth === from.depth) return { params: next, drawer: null };
  if (!synced) {
    return { params: { ...next, baseplateWidth: width, baseplateDepth: depth }, drawer: null };
  }
  // A half cell at the start holds the whole cells half a cell in, so without it they all move.
  const shift = {
    x: drawer.fractionalEdgeX === 'start' ? width - drawer.width : 0,
    y: drawer.fractionalEdgeY === 'start' ? depth - drawer.depth : 0,
  };
  return {
    params: next,
    drawer: { width, depth, ...(shift.x !== 0 || shift.y !== 0 ? { shiftBins: shift } : {}) },
  };
}
