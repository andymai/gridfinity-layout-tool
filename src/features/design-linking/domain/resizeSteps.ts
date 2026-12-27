import { paramsAtSize } from '@/features/bin-designer';
import type { BinParams } from '@/features/bin-designer';
import type { BinId, DesignId } from '@/core/types';
import type { DesignOverrides } from '@/shared/types/designOverrides';
import { applyOverrides } from '@/shared/utils/applyOverrides';
import { sameCellMask } from '@/shared/utils/binShape';
import { isSameValue } from '@/shared/utils/isSameValue';
import type { SyncableDimensions } from '../types';
import { extractDesignDimensions } from './syncOperations';

type Claims = DesignOverrides['dimensions'];

export interface DesignResize {
  readonly binId: BinId;
  readonly previous: SyncableDimensions;
  readonly next: SyncableDimensions;
  /** Its bins can have been behind their design, and an undo puts them back there. */
  readonly isHeld?: boolean;
  /** The design on both sides, once it is stored. */
  readonly stored?: {
    readonly from: BinParams;
    readonly to: BinParams;
    /** The sizes that a variant had claimed by then. */
    readonly claims?: Claims;
  };
  /** The same for an imported model, in its own axes: its bin can stand turned or have another size. */
  readonly importedStored?: {
    readonly from: SyncableDimensions;
    readonly to: SyncableDimensions;
  };
}

/** By undo step. The layout history ends with the page, and so do these. */
const resizes = new Map<number, Map<DesignId, DesignResize>>();

/** Steps that undo took back, also those that no redo can reach any more. */
const undone = new Set<number>();

/** Steps with a resize that is still being stored, which needs its record whatever the history holds. */
const unsettled = new Map<number, number>();

export function holdStep(step: number): () => void {
  unsettled.set(step, (unsettled.get(step) ?? 0) + 1);
  return () => {
    const left = (unsettled.get(step) ?? 1) - 1;
    if (left === 0) unsettled.delete(step);
    else unsettled.set(step, left);
  };
}

export function noteRestored(step: number, direction: 'undo' | 'redo'): void {
  if (direction === 'undo') undone.add(step);
  else undone.delete(step);
}

export const isUndone = (step: number | undefined): boolean =>
  step !== undefined && undone.has(step);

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
    if (known === step || reachable.has(known) || unsettled.has(known)) continue;
    resizes.delete(known);
    undone.delete(known);
  }
  const inStep = resizes.get(step) ?? new Map<DesignId, DesignResize>();
  const earlier = inStep.get(id);
  resizes.set(step, inStep.set(id, earlier ? { ...earlier, next: resize.next } : resize));
}

/** A variant that its parent's resize changed. It can have had a size that its parent does not know. */
export function noteVariantStored(
  step: number,
  { id, binId }: { readonly id: DesignId; readonly binId: BinId },
  from: BinParams,
  to: BinParams,
  overrides?: DesignOverrides
): void {
  const inStep = resizes.get(step);
  if (inStep && !inStep.has(id)) {
    const [previous, next] = [extractDesignDimensions(from), extractDesignDimensions(to)];
    inStep.set(id, { binId, previous, next });
  }
  noteStored(step, id, from, to, overrides);
}

export function noteStored(
  step: number,
  id: DesignId,
  from: BinParams,
  to: BinParams,
  overrides?: DesignOverrides
): void {
  const inStep = resizes.get(step);
  const resize = inStep?.get(id);
  if (!inStep || !resize) return;
  const { from: before, claims } = resize.stored ?? { from, claims: overrides?.dimensions };
  // A variant can get the size from its parent in the same step, and then the undo of the parent takes it back.
  const stored = isSameValue(before, to) ? undefined : { from: before, to, claims };
  inStep.set(id, { ...resize, stored });
}

export function noteImportedStored(
  step: number,
  id: DesignId,
  from: SyncableDimensions,
  to: SyncableDimensions
): void {
  const inStep = resizes.get(step);
  const resize = inStep?.get(id);
  if (!resize) return;
  inStep?.set(id, { ...resize, importedStored: { from: resize.importedStored?.from ?? from, to } });
}

/** For a size that the design did not take. Undo still takes back what an earlier resize of the step stored. */
export function forgetResize(step: number, id: DesignId): void {
  const inStep = resizes.get(step);
  const resize = inStep?.get(id);
  if (!resize?.stored && !resize?.importedStored && !resize?.isHeld) inStep?.delete(id);
}

type Settings = Readonly<Record<string, unknown>>;

const isSettings = (value: unknown): value is Settings =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function settingsAcross(onto: Settings, now: Settings, here: Settings, there: Settings): Settings {
  const next: Record<string, unknown> = { ...onto };
  for (const key of new Set([...Object.keys(here), ...Object.keys(there)])) {
    if (isSameValue(now[key], here[key])) next[key] = there[key];
    else {
      const group = [onto[key], now[key], here[key], there[key]];
      if (group.every(isSettings)) {
        next[key] = settingsAcross(group[0], group[1], group[2], group[3]);
      }
    }
  }
  return next;
}

/** `now` taken from one side of a resize to the other. A side that it did not change can have an edit since. */
export function sizeAcross(
  now: SyncableDimensions,
  here: SyncableDimensions,
  there: SyncableDimensions
): SyncableDimensions {
  const across = (side: keyof SyncableDimensions): number =>
    here[side] === there[side] ? now[side] : there[side];
  return { width: across('width'), depth: across('depth'), height: across('height') };
}

/**
 * `params` taken from one side of a resize to the other. A resize can drop part
 * of a custom shape, so the old size alone does not bring the design back. A
 * setting that was edited since the resize keeps the edit.
 */
export function acrossResize(params: BinParams, here: BinParams, there: BinParams): BinParams {
  if (isSameValue(params, here)) return there;
  const size = sizeAcross(
    extractDesignDimensions(params),
    extractDesignDimensions(here),
    extractDesignDimensions(there)
  );
  const resized = paramsAtSize(params, size);
  const restored = settingsAcross({ ...resized }, { ...params }, { ...here }, { ...there });
  return paramsAtSize({ ...resized, ...restored }, size);
}

/** `overrides` are those of a variant. A size that it claimed since the resize stays, also when the resize gave it that size. */
export function acrossStored(
  params: BinParams,
  { from, to, claims }: NonNullable<DesignResize['stored']>,
  direction: 'undo' | 'redo',
  overrides: DesignOverrides | undefined
): BinParams {
  const [here, there] = direction === 'undo' ? [to, from] : [from, to];
  const restored = acrossResize(params, here, there);
  const since = Object.entries(overrides?.dimensions ?? {}).filter(
    ([side, size]) => size !== undefined && size !== claims?.[side as keyof NonNullable<Claims>]
  );
  return since.length === 0
    ? restored
    : applyOverrides(restored, { dimensions: Object.fromEntries(since) }).params;
}

type Shape = Pick<BinParams, 'width' | 'depth' | 'cellMask'>;

const shapedIn = new Map<DesignId, { readonly step: number; readonly shape: Shape }>();

/**
 * Notes the step that gives a design its shape, which reaches the bins later. A
 * variant with a size of its own can get a new shape at the same size.
 */
export function noteShapedIn(id: DesignId, step: number, shape: Shape): void {
  shapedIn.set(id, { step, shape });
}

export function stepOfShape(id: DesignId, { width, depth, cellMask }: Shape): number | undefined {
  const known = shapedIn.get(id);
  return known?.shape.width === width &&
    known.shape.depth === depth &&
    sameCellMask(known.shape.cellMask, cellMask)
    ? known.step
    : undefined;
}

/** Once the bins have seen a shape, a sync from another device can bring it again without a step. */
export function forgetShapedIn(id: DesignId): void {
  shapedIn.delete(id);
}
