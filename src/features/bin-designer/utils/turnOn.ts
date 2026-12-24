/** The switches that do more than set a flag. The panel and the list in the 3D view share them. */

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
