import { isErr } from '@/core/result';
import { loadLayoutResult } from '@/core/storage';
import { useLibraryStore } from '@/core/store';
import type { DesignId, Layout, LayoutEntry, LayoutId } from '@/core/types';
import { marginWants } from '../domain/marginWants';
import { heldBy } from '@/features/design-linking/hooks/marginTask';
import type { BinDesign } from '@/features/design-linking/hooks/marginTask';

const storedLinks = new Map<
  LayoutId,
  { readonly modifiedAt: number; readonly links: ReadonlySet<DesignId> }
>();

/** Null: the layout cannot be read, so what it links to is not known. */
async function linksOf(entry: LayoutEntry): Promise<ReadonlySet<DesignId> | null> {
  const cached = storedLinks.get(entry.id);
  if (cached?.modifiedAt === entry.modifiedAt) return cached.links;
  const loaded = await loadLayoutResult(entry.id);
  if (isErr(loaded)) return null;
  const links = new Set(
    loaded.value.bins.flatMap((bin) => (bin.linkedDesignId ? [bin.linkedDesignId] : []))
  );
  storedLinks.set(entry.id, { modifiedAt: entry.modifiedAt, links });
  return links;
}

/** A layout that cannot be read counts as a match: it could print from the design. */
async function inAnotherLayout(
  id: DesignId,
  layoutId: LayoutId,
  matches: (layout: Layout) => boolean
): Promise<boolean> {
  for (const entry of useLibraryStore.getState().library.entries) {
    if (entry.id === layoutId) continue;
    const links = await linksOf(entry);
    if (links === null) return true;
    if (!links.has(id)) continue;
    const loaded = await loadLayoutResult(entry.id);
    if (isErr(loaded) || matches(loaded.value)) return true;
  }
  return false;
}

export const usedInAnotherLayout = (id: DesignId, layoutId: LayoutId): Promise<boolean> =>
  inAnotherLayout(id, layoutId, () => true);

/** A copy of a layout extends the same designs, so what is lent here can be lent there too. */
export const extendedInAnotherLayout = (design: BinDesign, layoutId: LayoutId): Promise<boolean> =>
  inAnotherLayout(design.id, layoutId, (layout) =>
    heldBy(design, marginWants(layout).get(design.id) ?? []).some((want) => want.overhang !== null)
  );
