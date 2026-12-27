import { loadDesign, replaceDesignParams } from '@/features/bin-designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer';
import { isErr } from '@/core/result';
import type { DesignId } from '@/core/types';
import { isSameValue } from '@/shared/utils/isSameValue';
import { acrossStored, resizeLimitBreached, resizesIn } from '../domain';
import type { BinResizedEvent } from '../events';

interface Propagated {
  readonly variants: readonly SavedDesign[];
  readonly variantsBefore: ReadonlyMap<DesignId, BinParams>;
  readonly variantsFailed: readonly DesignId[];
}

interface OwnSizes {
  readonly variants: readonly SavedDesign[];
  /** Those that storage left at another size. */
  readonly failed: readonly DesignId[];
}

function ownParams(
  { id, params, overrides }: SavedDesign,
  before: BinParams | undefined,
  { step, direction }: NonNullable<BinResizedEvent['restored']>
): BinParams | undefined {
  const known = resizesIn(step).get(id);
  // A variant made since the step has the size of its parent, whatever that is.
  if (!known || !params || !before) return undefined;
  // The step did not change it, and neither may the undo of its parent.
  if (!known.stored) return before;
  const back = acrossStored(params, known.stored, direction, overrides);
  // Its bins stay at the size from before too, when the old one is refused.
  return resizeLimitBreached(back, back) ? before : back;
}

/**
 * The write of a parent gives every variant the parent's size, also one that had
 * a size of its own before the step. Done in the turn of the parent's undo, so a
 * resize that waits behind it starts from the right size.
 */
export async function withOwnSizes(
  { variants, variantsBefore, variantsFailed }: Propagated,
  restored: NonNullable<BinResizedEvent['restored']>
): Promise<OwnSizes> {
  const own: SavedDesign[] = [];
  const failed = [...variantsFailed];
  for (const variant of variants) {
    const params = ownParams(variant, variantsBefore.get(variant.id), restored);
    if (!params || !variant.params || isSameValue(params, variant.params)) {
      own.push(variant);
      continue;
    }
    const written = await replaceDesignParams(variant.id, variant.params, params);
    if (isErr(written)) {
      failed.push(variant.id);
      own.push(variant);
      continue;
    }
    if (written.value) {
      own.push(written.value.saved);
      continue;
    }
    // An edit was stored since its parent wrote it, and stays as it is.
    const edited = await loadDesign(variant.id);
    if (isErr(edited)) failed.push(variant.id);
    own.push(isErr(edited) ? variant : edited.value);
  }
  return { variants: own, failed };
}
