import { paramsAtSize } from '@/features/bin-designer';
import type { BinParams } from '@/features/bin-designer';
import type { BinId, DesignId } from '@/core/types';
import { isSameValue } from '@/shared/utils/isSameValue';
import type { SyncableDimensions } from '../types';
import { extractDesignDimensions } from './syncOperations';

/** What a resize in the layout did to the design of the bin. */
export interface DesignResize {
  readonly binId: BinId;
  readonly previous: SyncableDimensions;
  readonly next: SyncableDimensions;
  /** The design on both sides, once it is stored. An imported model has none. */
  readonly stored?: { readonly from: BinParams; readonly to: BinParams };
}

/** By undo step. The layout history ends with the page, and so do these. */
const resizes = new Map<number, Map<DesignId, DesignResize>>();

export const resizesIn = (step: number): ReadonlyMap<DesignId, DesignResize> =>
  resizes.get(step) ?? new Map<DesignId, DesignResize>();

/** `reachable` holds each step that undo or redo can still get to; the others are dropped. */
export function noteResize(
  step: number,
  id: DesignId,
  resize: DesignResize,
  reachable: ReadonlySet<number | undefined>
): void {
  for (const known of resizes.keys()) {
    if (known !== step && !reachable.has(known)) resizes.delete(known);
  }
  const inStep = resizes.get(step) ?? new Map<DesignId, DesignResize>();
  const earlier = inStep.get(id);
  resizes.set(step, inStep.set(id, earlier ? { ...earlier, next: resize.next } : resize));
}

export function noteStored(step: number, id: DesignId, from: BinParams, to: BinParams): void {
  const inStep = resizes.get(step);
  const resize = inStep?.get(id);
  if (!inStep || !resize) return;
  const before = resize.stored?.from ?? from;
  // A variant can get the size from its parent in the same step, and then the undo of the parent takes it back.
  const stored = isSameValue(before, to) ? undefined : { from: before, to };
  inStep.set(id, { ...resize, stored });
}

/** For a size that the design did not take, so undo has nothing to take back. */
export function forgetResize(step: number, id: DesignId): void {
  resizes.get(step)?.delete(id);
}

const keysOf = (params: BinParams): (keyof BinParams)[] =>
  Object.keys(params) as (keyof BinParams)[];

/**
 * `params` taken from one side of a resize to the other. A resize can drop part
 * of a custom shape, so the old size alone does not bring the design back. A
 * setting that was edited since the resize keeps the edit.
 */
export function acrossResize(params: BinParams, here: BinParams, there: BinParams): BinParams {
  if (isSameValue(params, here)) return there;
  const size = extractDesignDimensions(there);
  const next = { ...paramsAtSize(params, size) };
  for (const key of new Set([...keysOf(here), ...keysOf(there)])) {
    if (!isSameValue(here[key], there[key]) && isSameValue(params[key], here[key])) {
      Object.assign(next, { [key]: there[key] });
    }
  }
  return paramsAtSize(next, size);
}

const sizedIn = new Map<DesignId, { readonly step: number; readonly size: SyncableDimensions }>();

/** Notes the step that gives a design its size, for a new shape that reaches the bins after it. */
export function noteSizedIn(id: DesignId, step: number, params: BinParams): void {
  sizedIn.set(id, { step, size: extractDesignDimensions(params) });
}

export function stepOfSize(id: DesignId, width: number, depth: number): number | undefined {
  const known = sizedIn.get(id);
  return known?.size.width === width && known.size.depth === depth ? known.step : undefined;
}

/** Once the bins have seen a size, a sync from another device can bring it again without a step. */
export function forgetSizedIn(id: DesignId): void {
  sizedIn.delete(id);
}
