import { writeDesignParams } from '@/features/bin-designer';
import type { SavedDesign } from '@/features/bin-designer';
import { isOk } from '@/core/result';
import { isSameValue } from '@/shared/utils/isSameValue';
import { acrossStored, resizeLimitBreached, resizesIn } from '../domain';
import type { BinResizedEvent } from '../events';

/**
 * The write of a parent gives every variant the parent's size, also one that had
 * a size of its own before the step. Done in the turn of the parent's undo, so a
 * resize that waits behind it starts from the right size.
 */
export async function withOwnSizes(
  variants: readonly SavedDesign[],
  { step, direction }: NonNullable<BinResizedEvent['restored']>
): Promise<readonly SavedDesign[]> {
  const own: SavedDesign[] = [];
  for (const variant of variants) {
    const stored = resizesIn(step).get(variant.id)?.stored;
    const params = variant.params && stored && acrossStored(variant.params, stored, direction);
    if (!params || isSameValue(params, variant.params) || resizeLimitBreached(params, params)) {
      own.push(variant);
      continue;
    }
    const written = await writeDesignParams(variant.id, params);
    own.push(isOk(written) ? written.value.saved : variant);
  }
  return own;
}
