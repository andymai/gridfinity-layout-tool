import { isOk } from '@/core/result';
import type { Bin, BinId, DesignId, Layout } from '@/core/types';
import { getDesignStorePort } from './designStorePort';

export interface BinSize {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

/**
 * Makes one default design with no stacking lip for each size among the named
 * bins that are still plain, rectangular bins of the layout, and links them to
 * it. `failed` counts the bins that stay plain because their design did not save.
 */
export async function linkNoLipDesigns(
  layout: Layout,
  noLipBins: readonly BinId[],
  nameOf: (size: BinSize) => string
): Promise<{ readonly layout: Layout; readonly failed: number }> {
  const wanted = new Set<string>(noLipBins);
  const sizes = new Map<string, Bin[]>();
  for (const bin of layout.bins) {
    if (!wanted.has(bin.id) || bin.linkedDesignId !== undefined || bin.cellMask !== undefined) {
      continue;
    }
    const key = `${bin.width}x${bin.depth}x${bin.height}`;
    sizes.set(key, [...(sizes.get(key) ?? []), bin]);
  }
  if (sizes.size === 0) return { layout, failed: 0 };
  const port = getDesignStorePort();
  const links = new Map<BinId, DesignId>();
  let failed = 0;
  for (const bins of sizes.values()) {
    const size = { width: bins[0].width, depth: bins[0].depth, height: bins[0].height };
    const made = await (async (): Promise<DesignId | null> => {
      if (port === null) return null;
      try {
        const prepared = await port.prepareBinParams({ ...size, base: { stackingLip: false } });
        if (prepared === null) return null;
        const saved = await port.saveDesign({
          name: nameOf(size),
          params: prepared.params,
          thumbnail: null,
          exportFileNameConfig: null,
        });
        return isOk(saved) ? saved.value.id : null;
      } catch {
        return null;
      }
    })();
    if (made === null) failed += bins.length;
    else for (const bin of bins) links.set(bin.id, made);
  }
  if (links.size === 0) return { layout, failed };
  return {
    layout: {
      ...layout,
      bins: layout.bins.map((bin) => {
        const design = links.get(bin.id);
        return design === undefined ? bin : { ...bin, linkedDesignId: design };
      }),
    },
    failed,
  };
}
