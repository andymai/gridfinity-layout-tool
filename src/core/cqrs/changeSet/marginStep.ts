import type { Result } from '@/core/result';
import { err } from '@/core/result';
import { designId, gridUnits, heightUnits } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { designKindExtendsToMargin } from '@/shared/utils/drawerMargin';
import { linkedDesignFacts } from '@/shared/utils/linkedDesignFacts';
import { isShapedFootprint } from '@/shared/utils/binShape';
import { SHAPED_BIN_MARGIN, marginPatch } from '@/shared/utils/marginEdit';
import type { MarginEdit } from '@/shared/utils/marginEdit';
import { designShape } from '../v2/domain/bin/updateBin';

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

export interface MarginReshape {
  readonly width?: number;
  readonly depth?: number;
  readonly height?: number;
  readonly linkedDesignId?: string | null;
}

/**
 * The fields that the edit writes on the bin after the rest of its update, by
 * the inspector's rules. A design that the registry does not know counts as a
 * parametric bin, as it does in the inspector.
 *
 * The rest of the update is merged here, not run as its own step: a margin can
 * keep a slanted bin upright, so the place of the bin is checked once, with the
 * margin that the update turns on.
 */
export function marginUpdates(
  layout: Layout,
  binId: string,
  reshape: MarginReshape,
  edit: MarginEdit
): Result<Partial<Pick<Bin, 'extendToMargin' | 'marginTaper'>>, string> {
  const found = layout.bins.find((b) => b.id === binId);
  if (found === undefined) return err('The bin is not in the layout.');
  const { width, depth, height, linkedDesignId } = reshape;
  const changes: Partial<Bin> = {
    ...(width !== undefined ? { width: gridUnits(width) } : {}),
    ...(depth !== undefined ? { depth: gridUnits(depth) } : {}),
    ...(height !== undefined ? { height: heightUnits(height) } : {}),
    ...(linkedDesignId !== undefined
      ? { linkedDesignId: linkedDesignId === null ? undefined : designId(linkedDesignId) }
      : {}),
  };
  // A link takes its design's shape, and a resize drops an expanded footprint, as in updateBin.
  const shape = designShape(found, changes, false);
  const bin: Bin = {
    ...found,
    ...changes,
    ...(shape !== undefined ? { cellMask: shape ?? undefined } : {}),
    ...(width !== undefined || depth !== undefined ? { overhang: undefined } : {}),
  };
  const link = bin.linkedDesignId;
  const extendable = link !== undefined && designKindExtendsToMargin(linkedDesignFacts(link)?.kind);
  return marginPatch(bin, layout, extendable, edit);
}

/**
 * updateBin keeps the bin's old shape where the design's shape does not fit,
 * and a shaped bin shows no margin, so a margin that the update turns on is
 * checked again on the bin as the update leaves it.
 */
export function marginShapeProblem(
  updated: Bin,
  patch: Partial<Pick<Bin, 'extendToMargin' | 'marginTaper'>>
): string | null {
  const on = patch.extendToMargin === true || patch.marginTaper?.enabled === true;
  return on && isShapedFootprint(updated) ? SHAPED_BIN_MARGIN : null;
}
