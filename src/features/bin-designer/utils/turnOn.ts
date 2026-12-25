/** The switches that do more than set a flag. The panel and the list in the 3D view share them. */

import type { BinParams } from '@/features/bin-designer/types';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import { finalizeBaseParams } from '@/features/bin-designer/components/panel/BaseSection/finalizeBaseParams';
import { isMagnetStyle } from '@/features/bin-designer/types/base';
import { firstSplit } from '@/features/bin-designer/utils/controlLocks';
import type { FeatureKey } from '@/shared/constraints';
import { resolveConstraints } from '@/shared/constraints';
import { divideEvenly } from '@/shared/utils/compartmentRemap';

/** The span and height of a wall cutout, in percent, until the user sets their own. */
export const DEFAULT_CUTOUT_SPAN = 70;
export const DEFAULT_CUTOUT_HEIGHT = 50;

const OUTER_SIDES = ['front', 'back', 'left', 'right'] as const;

export function turnOnFeature(store: DesignerState, feature: FeatureKey): void {
  const { params } = resolveConstraints(store.params, { feature, enabled: true });
  store.setParams(finalizeBaseParams(params));
}

/**
 * Strip the detachable-feet fields entirely.
 *
 * Omitting them from the constraint engine's patch is not enough: `mergeParams`
 * deep-merges `base`, so a key it never mentions simply survives. The fields
 * have to be absent rather than defaulted, because `params` is hashed wholesale
 * for the community fingerprint and a bin that ends up back where it started
 * must carry no trace of the visit.
 */
export function omitDetachableFeet(base: BinParams['base']): BinParams['base'] {
  const { feet: _feet, feetPinDiameter: _pin, ...rest } = base;
  return rest;
}

export function turnOffFeet({ params, setParams }: DesignerState): void {
  const { params: resolved } = resolveConstraints(params, {
    feature: 'base.detachableFeet',
    enabled: false,
  });
  setParams(finalizeBaseParams({ ...resolved, base: omitDetachableFeet(resolved.base) }));
}

export function turnOnDividers({ params, setParam }: DesignerState): void {
  const split = firstSplit(params);
  if (split) setParam('compartments', divideEvenly(params.compartments, split.cols, split.rows));
}

/** A bin with magnets gets a lid that stacks on them. */
export function turnOnLid({ params, updateLid }: DesignerState): void {
  const magnets = isMagnetStyle(params.base.style);
  updateLid({
    enabled: true,
    stackableTop: magnets || params.lid.stackableTop,
    magnetHoles: magnets,
  });
}

/**
 * The dividers are cut as well, or they would stand at full height behind the
 * opening. Once the user has chosen for the dividers, that stays.
 */
export function turnOnWallCutouts({ params, ui, updateWalls }: DesignerState): void {
  const { walls, compartments } = params;
  const divided = compartments.cols > 1 || compartments.rows > 1;
  if (!divided || walls.interior.enabled || ui.interiorCutoutChosen) {
    updateWalls({ enabled: true });
    return;
  }
  const source = OUTER_SIDES.map((side) => walls[side]).find((cutout) => cutout.enabled);
  updateWalls({
    enabled: true,
    interior: {
      enabled: true,
      width: source?.width ?? DEFAULT_CUTOUT_SPAN,
      depth: source?.depth ?? DEFAULT_CUTOUT_HEIGHT,
      alignment: source?.alignment ?? 'center',
      offset: source?.offset ?? 0,
      widthMm: source?.widthMm ?? null,
      depthMm: source?.depthMm,
    },
  });
}
