import { migrateBaseplateParams } from '@/core/baseplateDefaults';
import { getCommandSchema } from '@/core/cqrs/validation/schemas';
import type { StoredBaseplateParams } from '@/core/types';
import { wholeCellsText } from '@/agent/contract';
import type { PlateCenter, WholeCellGrid } from '@/agent/contract';
import {
  centerGrid,
  centerWholeCells,
  gridWrites,
  plateGridOf,
  sameMargins,
} from '@/shared/utils/centerGrid';
import type { CenteredGrid, GridDrawer, GridWrites } from '@/shared/utils/centerGrid';
import { roundMm } from '@/shared/utils/computeAnchoredPaddings';
import { sameJson } from '@/shared/utils/stableJson';
import { splitFits } from './splitFits';

export type DrawerResize = NonNullable<GridWrites['drawer']>;

export interface CenteringContext {
  readonly drawer: GridDrawer;
  readonly gridUnitMm: number;
  readonly gridUnitMmY: number;
  /** How many bins the whole cells send to the stash, after the equal margins that offer them. */
  readonly stashedBy: (whole: GridWrites, even: GridWrites) => number;
}

export type PlateCentering =
  | {
      readonly ok: true;
      readonly params: StoredBaseplateParams;
      readonly drawer: DrawerResize | null;
      /** What to say when the change moves nothing. */
      readonly already: string;
      readonly wholeCells?: WholeCellGrid;
    }
  | { readonly ok: false; readonly reason: string };

const NO_LAYOUT =
  'center needs the drawer of the open layout, and this change has none. Nothing changed.';
const SHAPED =
  'The drawer has a custom shape, and the plate syncs with it, so the shape sets the margins. Set gridShiftX and gridShiftY to the shift that read_my_baseplate names for a centered grid instead.';
const NO_ROOM =
  'The grid cannot drop its half cell: a margin would pass its limit of 100 mm, or no cell would be left. center equalMargins keeps the half cell and makes the margins equal.';

/**
 * A synced plate as one with a size of its own. The page and the checks read the size of a synced
 * plate from the live drawer, which has another size before or after a change that resizes it.
 * A plate that does not sync keeps its own values, and takes only a size that it lacks.
 */
export const plateOfItsOwn = (
  params: StoredBaseplateParams,
  drawer: Pick<GridDrawer, 'width' | 'depth' | 'fractionalEdgeX' | 'fractionalEdgeY'>
): StoredBaseplateParams => {
  const own = params.syncWithLayout === false;
  const edges = own ? params : drawer;
  return {
    ...params,
    syncWithLayout: false,
    baseplateWidth: (own ? params.baseplateWidth : undefined) ?? drawer.width,
    baseplateDepth: (own ? params.baseplateDepth : undefined) ?? drawer.depth,
    fractionalEdgeX: edges.fractionalEdgeX ?? 'end',
    fractionalEdgeY: edges.fractionalEdgeY ?? 'end',
  };
};

/** The writes for a centered grid, or null when the app would not store them as they are. */
function writesFor(
  context: CenteringContext,
  params: StoredBaseplateParams,
  to: CenteredGrid
): GridWrites | null {
  const writes = gridWrites(context, params, to);
  const resized = { ...context.drawer, ...writes.drawer };
  const { splitOverride: _split, ...whole } = writes.params;
  const next =
    splitFits(params, context.drawer) && !splitFits(writes.params, resized) ? whole : writes.params;
  const valid = getCommandSchema('layout.setBaseplateParams')?.safeParse({ params: next }).success;
  if (valid === false || !sameJson(migrateBaseplateParams(next), next)) return null;
  return { ...writes, params: next };
}

/** Runs `center` of a baseplate change on settings that already passed their own checks. */
export function centerPlate(
  params: StoredBaseplateParams,
  center: PlateCenter,
  context: CenteringContext | undefined,
  lowProfileBase?: boolean
): PlateCentering {
  if (context === undefined) return { ok: false, reason: NO_LAYOUT };
  const grid = plateGridOf(context, params);
  if (grid === null) return { ok: false, reason: SHAPED };
  const halfCell = grid.width % 1 === 0.5 || grid.depth % 1 === 0.5;
  const whole = centerWholeCells(grid);
  const wholeWrites = whole && writesFor(context, params, whole);
  if (center === 'wholeCells' && whole !== null && wholeWrites !== null) {
    return { ok: true, ...wholeWrites, already: '' };
  }
  if (center === 'wholeCells' && halfCell) return { ok: false, reason: NO_ROOM };
  const even = centerGrid(grid);
  const writes = sameMargins(grid, even)
    ? { params, drawer: null }
    : writesFor(context, params, even);
  if (writes === null) return { ok: false, reason: 'The app cannot store equal margins here.' };
  const wholeCells: WholeCellGrid | undefined =
    whole !== null && wholeWrites !== null
      ? {
          width: whole.width,
          depth: whole.depth,
          sideMm: whole.paddingLeft,
          endMm: whole.paddingFront,
          stashed: context.stashedBy(
            { ...wholeWrites, lowProfileBase },
            { ...writes, lowProfileBase }
          ),
        }
      : undefined;
  const margins = `The margins are equal already: ${roundMm(grid.paddingLeft)} mm left and right, ${roundMm(grid.paddingFront)} mm front and back.`;
  const more =
    wholeCells !== undefined
      ? ` ${wholeCellsText(wholeCells)}`
      : center === 'wholeCells'
        ? ' The grid has no half cell.'
        : '';
  return {
    ok: true,
    ...writes,
    already: `${margins}${more}`,
    ...(wholeCells === undefined ? {} : { wholeCells }),
  };
}
