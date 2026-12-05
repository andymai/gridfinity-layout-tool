import type { BinParams, ToolSetSpec } from '@/features/bin-designer/types';
import { TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import { generateToolSet, shiftCutout, type ToolSetNames } from '@/shared/toolSets/generateToolSet';
import { planToolSetPlacement } from '../components/panel/CutoutsSection/toolSets/planToolSetPlacement';
import { nextTopZIndexIn } from '../store/slices/cutoutSliceHelpers';
import { releaseMovedParts, setsWithParts } from './toolSetMembership';

export type ToolSetStep =
  | { readonly kind: 'placed'; readonly params: BinParams; readonly channelDropped: boolean }
  | {
      readonly kind: 'grow';
      readonly size: { readonly width: number; readonly depth: number } | null;
      readonly height: number | null;
      readonly fillHeld: boolean;
      readonly topOffset: number;
    }
  | { readonly kind: 'noRoom' }
  | { readonly kind: 'empty' };

/**
 * What the cutout slice does after each of its writes: a tool set part that
 * left its set loses its part, and a set with no part left loses its recipe.
 */
export function afterCutoutWrite(before: BinParams, after: BinParams): BinParams {
  let next = after;
  const released = releaseMovedParts(before, next);
  if (released) next = { ...next, cutouts: released };
  const sets = setsWithParts(next.cutouts, next.cutoutToolSets);
  if (sets !== null) next = { ...next, cutoutToolSets: sets };
  return next;
}

/**
 * The editor's Add a tool set on a design, without its resize: a set that
 * needs a larger bin comes back as the size to grow to, for a caller that
 * resizes through the design settings.
 */
export function toolSetStep(
  design: BinParams,
  spec: ToolSetSpec,
  options: {
    readonly setId: string;
    readonly partId: () => string;
    readonly names: ToolSetNames;
    readonly maxWidthMm: number;
    readonly halfGridMode: boolean;
  }
): ToolSetStep {
  const set = generateToolSet(spec, TOOL_FAMILIES[spec.family], {
    setId: options.setId,
    idFor: () => options.partId(),
    names: options.names,
    maxWidthMm: options.maxWidthMm,
  });
  if (!set) return { kind: 'empty' };
  const plan = planToolSetPlacement(design, set, options.halfGridMode);
  if (!plan) return { kind: 'noRoom' };
  if (plan.size !== null || plan.height !== null) {
    const fillHeld = design.cutoutConfig.fillReference === 'floor';
    const { topOffset } = design.cutoutConfig;
    return { kind: 'grow', size: plan.size, height: plan.height, fillHeld, topOffset };
  }
  let cutouts = design.cutouts;
  for (const part of set.cutouts) {
    const placed = shiftCutout(part, plan.dx, plan.dy);
    cutouts = [
      ...cutouts,
      placed.zIndex === undefined ? { ...placed, zIndex: nextTopZIndexIn(cutouts) } : placed,
    ];
  }
  const cutoutToolSets = { ...(design.cutoutToolSets ?? {}), [options.setId]: spec };
  return {
    kind: 'placed',
    params: afterCutoutWrite(design, { ...design, cutouts, cutoutToolSets }),
    channelDropped: set.channelDropped,
  };
}
