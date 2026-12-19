import type { Result } from '@/core/result';
import { err } from '@/core/result';
import type { Bin, Layout } from '@/core/types';
import { designKindExtendsToMargin } from '@/shared/utils/drawerMargin';
import { linkedDesignFacts } from '@/shared/utils/linkedDesignFacts';
import { marginPatch } from '@/shared/utils/marginEdit';
import type { MarginEdit } from '@/shared/utils/marginEdit';

/** The margin fields that an update names, or null when it names none. */
export function marginEditOf(set: {
  readonly extendToMargin?: boolean;
  readonly marginTaper?: MarginEdit['taper'];
}): MarginEdit | null {
  if (set.extendToMargin === undefined && set.marginTaper === undefined) return null;
  return {
    ...(set.extendToMargin !== undefined ? { extendToMargin: set.extendToMargin } : {}),
    ...(set.marginTaper !== undefined ? { taper: set.marginTaper } : {}),
  };
}

/**
 * The fields that the edit writes on the bin as `layout` holds it, by the
 * inspector's rules. A design that the registry does not know counts as a
 * parametric bin, as it does in the inspector.
 */
export function marginUpdates(
  layout: Layout,
  binId: string,
  edit: MarginEdit
): Result<Partial<Pick<Bin, 'extendToMargin' | 'marginTaper'>>, string> {
  const bin = layout.bins.find((b) => b.id === binId);
  if (bin === undefined) return err('The bin is not in the layout.');
  const link = bin.linkedDesignId;
  const extendable = link !== undefined && designKindExtendsToMargin(linkedDesignFacts(link)?.kind);
  return marginPatch(bin, layout, extendable, edit);
}
