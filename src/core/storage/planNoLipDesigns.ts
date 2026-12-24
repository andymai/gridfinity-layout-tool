import { isOk } from '@/core/result';
import type { Bin, BinId, DesignId, Layout } from '@/core/types';
import { getDesignStorePort } from '@/core/storage/designStorePort';

export interface BinSize {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

export async function linkNoLipDesigns(
  layout: Layout,
  noLipBins: readonly BinId[],
  nameOf: (size: BinSize) => string
): Promise<{ readonly layout: Layout; readonly failed: number; readonly keptLip: number }> {
  const wanted = new Set<string>(noLipBins);
  const layerIndex = new Map<string, number>(
    layout.layers.map((layer, index) => [layer.id, index])
  );
  const top = Math.max(-1, ...layout.bins.map((bin) => layerIndex.get(bin.layerId) ?? -1));
  const sizes = new Map<string, Bin[]>();
  let keptLip = 0;
  for (const bin of layout.bins) {
    if (!wanted.has(bin.id) || bin.linkedDesignId !== undefined || bin.cellMask !== undefined) {
      continue;
    }
    if (layerIndex.get(bin.layerId) !== top) {
      keptLip += 1;
      continue;
    }
    const key = `${bin.width}x${bin.depth}x${bin.height}`;
    sizes.set(key, [...(sizes.get(key) ?? []), bin]);
  }
  if (sizes.size === 0) return { layout, failed: 0, keptLip };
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
  if (links.size === 0) return { layout, failed, keptLip };
  return {
    layout: {
      ...layout,
      bins: layout.bins.map((bin) => {
        const design = links.get(bin.id);
        return design === undefined ? bin : { ...bin, linkedDesignId: design };
      }),
    },
    failed,
    keptLip,
  };
}
