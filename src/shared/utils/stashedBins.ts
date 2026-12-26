import { produce } from 'immer';
import { STAGING_ID } from '@/core/constants';
import type { GridShiftChange } from '@/core/cqrs/events/drawerEvents';
import { settledBins } from '@/core/cqrs/v2/domain/drawer/displacement';
import { resolveDrawerUpdate } from '@/core/cqrs/v2/domain/drawer/updateDrawer';
import { setBaseplateParams } from '@/core/cqrs/v2/domain/layout/setBaseplateParams';
import { updateBin } from '@/core/cqrs/v2/domain/bin/updateBin';
import { isErr, ok } from '@/core/result';
import type { BinId, Layout } from '@/core/types';
import type { GridWrites } from './centerGrid';
import { fitBinsToPlate, stashBinsWithoutRoom } from './overhangTrim';
import { sameJson } from './stableJson';

const MAX_NAMES = 5;

/** `gridShift` is set when the same change moves the grid in a drawer with a custom shape. */
type PlateWrites = GridWrites & { readonly gridShift?: GridShiftChange };

/** The layout after new plate settings, which run the checks of the real commands. */
function writtenLayout(
  layout: Layout,
  { params, drawer, lowProfileBase = layout.lowProfileBase, gridShift }: PlateWrites
): Layout {
  let after: Layout = { ...layout, lowProfileBase: lowProfileBase === true ? true : undefined };
  if (gridShift !== undefined || !sameJson(layout.baseplateParams, params)) {
    // In a shaped drawer the settings alone can stash a bin, since they move the grid.
    const handled = setBaseplateParams.handle({ params, gridShift }, { aggregate: after });
    if (!isErr(handled)) {
      const { payload } = handled.value.event;
      after = produce(after, (draft) => {
        setBaseplateParams.apply({ type: setBaseplateParams.emitted, payload }, draft);
      });
    }
  }
  if (drawer !== null) {
    const { changes, displacedBinIds } = resolveDrawerUpdate(after, drawer);
    after = produce(after, (draft) => {
      Object.assign(draft.drawer, changes);
      draft.bins = settledBins(draft.bins, displacedBinIds, drawer.shiftBins);
    });
  }
  return after;
}

const withStashed = (layout: Layout, id: BinId): Layout => ({
  ...layout,
  bins: settledBins(layout.bins, [id], undefined),
});

/** The layout after new plate settings with no centered grid, which trims no bin. */
function plateLayout(layout: Layout, writes: PlateWrites): Layout {
  let after = writtenLayout(layout, writes);
  stashBinsWithoutRoom(layout, () => after, {
    moveBinToStaging: (id) => {
      after = withStashed(after, id);
      return ok(undefined);
    },
  });
  return after;
}

/** The layout after a centered grid and its trims. */
export function centeredLayout(layout: Layout, writes: GridWrites): Layout {
  let after = writtenLayout(layout, writes);
  fitBinsToPlate(layout, () => after, {
    updateBin: (id, updates) => {
      const handled = updateBin.handle({ id, updates }, { aggregate: after });
      if (isErr(handled)) return handled;
      const { payload } = handled.value.event;
      after = produce(after, (draft) => {
        updateBin.apply({ type: updateBin.emitted, payload }, draft);
      });
      return ok(undefined);
    },
    moveBinToStaging: (id) => {
      after = withStashed(after, id);
      return ok(undefined);
    },
  });
  return after;
}

const namesOfStashed = (before: Layout, { bins }: Layout): string[] =>
  before.bins
    .filter((bin, i) => bin.layerId !== STAGING_ID && bins[i].layerId === STAGING_ID)
    .map((bin) => bin.label.trim() || `${bin.width} × ${bin.depth}`);

/** The bins that a centered grid sends to the stash, by label or by size. */
export const stashedBinNames = (layout: Layout, writes: GridWrites): string[] =>
  namesOfStashed(layout, centeredLayout(layout, writes));

/** The bins that new plate settings send to the stash with no centered grid. */
export const stashedByPlate = (layout: Layout, writes: PlateWrites): string[] =>
  namesOfStashed(layout, plateLayout(layout, writes));

/** How many more bins go to the stash when whole cells follow equal margins. */
export const stashedByWholeCells = (layout: Layout, whole: GridWrites, even: GridWrites): number =>
  stashedBinNames(centeredLayout(layout, even), whole).length;

export const shortNameList = (names: readonly string[]): string =>
  names.slice(0, MAX_NAMES).join(', ') + (names.length > MAX_NAMES ? '…' : '');
