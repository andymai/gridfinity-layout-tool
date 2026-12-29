import { batch } from '@/core/cqrs';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import type { Result } from '@/core/result';
import type { Bin, BinId, Layout } from '@/core/types';
import { gridUnits } from '@/core/types';
import type { TFunction } from '@/i18n';
import { isBinLocked, planBinRotation } from './binLocation';
import { pairPartner } from './binPairs';
import { changeOrder, landUpdates } from './changeOrder';
import { getRestingStack, newViolations, resolveRestingStack } from './restingStack';
import { quarterTurnUpdates } from './rotation';

interface BinChange {
  readonly id: BinId;
  readonly updates: Partial<Bin>;
}

interface TurnBinDeps {
  readonly layout: Layout;
  readonly updateBin: (id: BinId, updates: Partial<Bin>) => Result<unknown, unknown>;
  readonly addToast: (message: string, type: 'info' | 'error') => void;
  readonly t: TFunction;
}

function exceedsBinSide({ width = gridUnits(0), depth = gridUnits(0) }: Partial<Bin>): boolean {
  return Math.max(width, depth) > CONSTRAINTS.GRID_MAX;
}

/** Turns a bin a step and says what the grid does not show. False when it did not turn. */
export function turnBin(bin: Bin, { layout, updateBin, addToast, t }: TurnBinDeps): boolean {
  const partner = pairPartner(bin, layout.bins);
  // A half that is in the stash, or on another layer, has no arrangement to keep.
  const pair = partner?.layerId === bin.layerId ? [bin, partner] : null;
  const refuseTooLarge = (): false => {
    addToast(t('toast.rotateBlocked.tooLarge', { max: CONSTRAINTS.GRID_MAX }), 'error');
    return false;
  };

  if ((pair ?? [bin]).some(isBinLocked)) {
    addToast(t('toast.binSizeLocked'), 'info');
    return false;
  }

  if (pair) {
    const changes = planPairTurn(pair, layout);
    if (!changes) {
      addToast(t('toast.pairRotateBlocked'), 'error');
      return false;
    }
    if (changes.some(({ updates }) => exceedsBinSide(updates))) return refuseTooLarge();
    return batch(() => changes.every(({ id, updates }) => isOk(updateBin(id, updates))));
  }

  const plan = planBinRotation(bin, layout);
  if (!plan.valid) {
    addToast(t(plan.messageKey), 'error');
    return false;
  }
  if (exceedsBinSide(plan.updates)) return refuseTooLarge();
  if (!batch(() => isOk(updateBin(bin.id, plan.updates)))) return false;
  if (plan.movedTo) {
    addToast(t('toast.rotateRepositioned', { count: plan.movedTo.distance }), 'info');
  } else if (plan.halfTurnedInPlace) {
    addToast(t('toast.binHalfTurned'), 'info');
  }
  return true;
}

/**
 * Whether the changes land and leave every bin above on a stack as good as
 * before. No check runs on the step into the stash, and the steps after it
 * accept what that step broke.
 */
function keepsStack(changes: readonly BinChange[], layout: Layout): boolean {
  const outcome = landUpdates(changes, layout);
  if (!outcome.lands) return false;
  const before = getRestingStack(layout.bins, layout.layers);
  const after = resolveRestingStack(outcome.layout.bins, outcome.layout.layers);
  return newViolations(before, after, layout.drawer.height).length === 0;
}

/**
 * A quarter turn clockwise of both halves about the middle of their combined
 * footprint, so block, gap and rest keep their arrangement. Null when one half
 * has no room. The half-unit snap keeps an odd combined span on the grid.
 */
function planPairTurn(pair: readonly Bin[], layout: Layout): readonly BinChange[] | null {
  if (pair[0].layerId === STAGING_ID) {
    return pair.map((bin) => ({ id: bin.id, updates: quarterTurnUpdates(bin) }));
  }
  const middle = (from: (bin: Bin) => number, size: (bin: Bin) => number): number =>
    (Math.min(...pair.map(from)) + Math.max(...pair.map((bin) => from(bin) + size(bin)))) / 2;
  const cx = middle(
    (bin) => bin.x,
    (bin) => bin.width
  );
  const cy = middle(
    (bin) => bin.y,
    (bin) => bin.depth
  );
  const updates = new Map(
    pair.map((bin) => [
      bin.id,
      {
        x: gridUnits(Math.round((cx + (bin.y - cy)) * 2) / 2),
        y: gridUnits(Math.round((cy - (bin.x + bin.width - cx)) * 2) / 2),
        width: bin.depth,
        depth: bin.width,
      },
    ])
  );
  const order = changeOrder(
    pair.map((bin) => ({ bin, to: { ...bin, ...updates.get(bin.id) } })),
    layout
  );
  const inOrder = order.flatMap((bin) => {
    const turned = updates.get(bin.id);
    return turned ? [{ id: bin.id, updates: turned }] : [];
  });
  // Where each half lands on cells of the other, no order works: the first one
  // waits in the stash, which holds no cells.
  const [first, ...others] = inOrder;
  const throughStash = [
    { id: first.id, updates: { layerId: STAGING_ID } },
    ...others,
    { id: first.id, updates: { ...first.updates, layerId: pair[0].layerId } },
  ];
  return [inOrder, throughStash].find((changes) => keepsStack(changes, layout)) ?? null;
}
