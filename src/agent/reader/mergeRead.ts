import type { LayoutMerge } from '@/agent/contract/layoutMerge';
import { STAGING_ID } from '@/core/constants';
import type { Bin, Layout } from '@/core/types';

export type MergeCheckOf = (bins: readonly Bin[], layout: Layout) => LayoutMerge;

export async function readMerge(
  layout: Layout,
  ids: readonly string[],
  check: (bins: readonly Bin[], layout: Layout) => Promise<LayoutMerge | null>
): Promise<LayoutMerge> {
  const wanted = new Set(ids);
  const bins = layout.bins.filter((bin) => wanted.has(bin.id));
  const unknown = wanted.size - bins.length;
  if (unknown > 0) return { outcome: 'refused', reason: { kind: 'unknown-bins', count: unknown } };
  const stashed = bins.filter((bin) => bin.layerId === STAGING_ID).length;
  if (stashed > 0) return { outcome: 'refused', reason: { kind: 'in-stash', count: stashed } };
  const layers = new Set(bins.map((bin) => bin.layerId)).size;
  if (layers > 1) return { outcome: 'refused', reason: { kind: 'other-layers', layers } };
  try {
    return (await check(bins, layout)) ?? { outcome: 'unavailable' };
  } catch {
    // The read says that the check did not run, and the layout still goes with it.
    return { outcome: 'unavailable' };
  }
}
