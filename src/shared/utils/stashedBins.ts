import { produce } from 'immer';
import { STAGING_ID } from '@/core/constants';
import { settledBins } from '@/core/cqrs/v2/domain/drawer/displacement';
import { resolveDrawerUpdate } from '@/core/cqrs/v2/domain/drawer/updateDrawer';
import { setBaseplateParams } from '@/core/cqrs/v2/domain/layout/setBaseplateParams';
import { updateBin } from '@/core/cqrs/v2/domain/bin/updateBin';
import { isErr, ok } from '@/core/result';
import type { Layout } from '@/core/types';
import type { GridWrites } from './centerGrid';
import { fitBinsToPlate } from './overhangTrim';
import { sameJson } from './stableJson';

const MAX_NAMES = 5;

/** The layout after a centered grid and its trims, which run the checks of the real commands. */
export function centeredLayout(
  layout: Layout,
  { params, drawer, lowProfileBase = layout.lowProfileBase }: GridWrites
): Layout {
  let after: Layout = layout;
  if (!sameJson(layout.baseplateParams, params)) {
    // In a shaped drawer the settings alone can stash a bin, since they move the grid.
    const handled = setBaseplateParams.handle({ params }, { aggregate: after });
    if (!isErr(handled)) {
      const { payload } = handled.value.event;
      after = produce(after, (draft) => {
        setBaseplateParams.apply({ type: setBaseplateParams.emitted, payload }, draft);
      });
    }
  }
  after = { ...after, lowProfileBase: lowProfileBase === true ? true : undefined };
  if (drawer !== null) {
    const { changes, displacedBinIds } = resolveDrawerUpdate(after, drawer);
    after = produce(after, (draft) => {
      Object.assign(draft.drawer, changes);
      draft.bins = settledBins(draft.bins, displacedBinIds, drawer.shiftBins);
    });
  }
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
      after = { ...after, bins: settledBins(after.bins, [id], undefined) };
      return ok(undefined);
    },
  });
  return after;
}

/** The bins that a centered grid sends to the stash, by label or by size. */
export function stashedBinNames(layout: Layout, writes: GridWrites): string[] {
  const { bins } = centeredLayout(layout, writes);
  return layout.bins
    .filter((bin, i) => bin.layerId !== STAGING_ID && bins[i].layerId === STAGING_ID)
    .map((bin) => bin.label.trim() || `${bin.width} × ${bin.depth}`);
}

/** How many more bins go to the stash when whole cells follow equal margins. */
export const stashedByWholeCells = (layout: Layout, whole: GridWrites, even: GridWrites): number =>
  stashedBinNames(centeredLayout(layout, even), whole).length;

export const shortNameList = (names: readonly string[]): string =>
  names.slice(0, MAX_NAMES).join(', ') + (names.length > MAX_NAMES ? '…' : '');
