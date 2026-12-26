import type { BinParams } from '@/features/bin-designer';
import type { DesignId } from '@/core/types';
import { CONSTRAINTS } from '@/core/constants';
import { isSameValue } from '@/shared/utils/isSameValue';
import type { SyncableDimensions } from '../types';
import { dimensionsFitAllowingRotation } from './linkingRules';

interface ResizeStep {
  readonly id: DesignId;
  readonly from: BinParams;
  readonly to: BinParams;
}

/** The resizes that undo can still reach, since the layout history ends with the page too. */
let steps: readonly ResizeStep[] = [];

export function noteResizeStep(step: ResizeStep): void {
  steps = [...steps, step].slice(-CONSTRAINTS.UNDO_LIMIT);
}

/**
 * The design on the other side of a resize that led to or from `params`, as it was.
 * A resize can drop part of a custom shape, so the old size alone does not bring
 * the design back. Undefined when the design was edited since.
 */
export function acrossResizeStep(
  id: DesignId,
  params: BinParams,
  size: SyncableDimensions
): BinParams | undefined {
  for (const step of [...steps].reverse()) {
    if (step.id !== id) continue;
    for (const [here, there] of [
      [step.to, step.from],
      [step.from, step.to],
    ]) {
      if (dimensionsFitAllowingRotation(there, size) && isSameValue(here, params)) return there;
    }
  }
  return undefined;
}
