import { isOk } from '@/core/result';
import type { Bin, BinId, DesignId, Layout } from '@/core/types';
import { getDesignStorePort } from '@/core/storage/designStorePort';

export interface BinSize {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

const sizeKey = (bin: Bin): string => `${bin.width}x${bin.depth}x${bin.height}`;

function noLipCandidates(
  layout: Layout,
  wanted: ReadonlySet<string>
): { readonly eligible: readonly Bin[]; readonly keptLip: number } {
  const layerIndex = new Map<string, number>(
    layout.layers.map((layer, index) => [layer.id, index])
  );
  const top = Math.max(-1, ...layout.bins.map((bin) => layerIndex.get(bin.layerId) ?? -1));
  const eligible: Bin[] = [];
  let keptLip = 0;
  for (const bin of layout.bins) {
    if (!wanted.has(bin.id) || bin.linkedDesignId !== undefined || bin.cellMask !== undefined) {
      continue;
    }
    if (layerIndex.get(bin.layerId) !== top) keptLip += 1;
    else eligible.push(bin);
  }
  return { eligible, keptLip };
}

export async function linkNoLipDesigns(
  layout: Layout,
  noLipBins: readonly BinId[],
  nameOf: (size: BinSize) => string,
  latest: () => Layout = () => layout
): Promise<{ readonly layout: Layout; readonly failed: number; readonly keptLip: number }> {
  const wanted = new Set<string>(noLipBins);
  const port = getDesignStorePort();
  const make = async (size: BinSize): Promise<DesignId | null> => {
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
  };
  const designs = new Map<string, DesignId | null>();
  let current = layout;
  let candidates = noLipCandidates(current, wanted);
  for (;;) {
    const missing = candidates.eligible.filter((bin) => !designs.has(sizeKey(bin)));
    if (missing.length === 0) break;
    for (const bin of missing) {
      const key = sizeKey(bin);
      if (designs.has(key)) continue;
      designs.set(key, await make({ width: bin.width, depth: bin.depth, height: bin.height }));
    }
    current = latest();
    candidates = noLipCandidates(current, wanted);
  }
  const { eligible, keptLip } = candidates;
  const links = new Map<BinId, DesignId>();
  let failed = 0;
  for (const bin of eligible) {
    const design = designs.get(sizeKey(bin));
    if (design === undefined || design === null) failed += 1;
    else links.set(bin.id, design);
  }
  if (links.size === 0) return { layout: current, failed, keptLip };
  return {
    layout: {
      ...current,
      bins: current.bins.map((bin) => {
        const design = links.get(bin.id);
        return design === undefined ? bin : { ...bin, linkedDesignId: design };
      }),
    },
    failed,
    keptLip,
  };
}
