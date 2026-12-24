import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import { designId } from '@/core/types';
import type { BinId, Layout } from '@/core/types';
import { binDesignDefaults } from '@/features/bin-designer/domain';
import { buildPlanLayout } from '@/shared/plan/buildPlanLayout';
import { planNoLipBins } from '@/shared/plan/planDesignLinks';
import type { PlanInput } from '@/shared/plan/planInput';
import { computeMatchedEdges, computeMatchedFootLattice } from '@/shared/utils/fractionalEdge';
import type { PlanLayoutOutput, ToolContext } from '../contract/tool';
import { runPlanLayout } from './planLayout';

/** One design for all bins with no stacking lip that share a size and the place of their feet. */
export interface NoLipDesign {
  readonly name: string;
  readonly params: Record<string, unknown>;
  readonly binIds: readonly BinId[];
  readonly labels: readonly string[];
}

export interface PlanForSave {
  readonly output: PlanLayoutOutput;
  readonly layout: Layout | null;
  readonly noLip: readonly NoLipDesign[];
  /** The labels of the bins with no stacking lip that are in the stash, which get no design. */
  readonly noLipStashed: readonly string[];
}

function noLipDesigns(
  layout: Layout,
  wanted: ReadonlySet<BinId>
): Pick<PlanForSave, 'noLip' | 'noLipStashed'> {
  const defaults = binDesignDefaults();
  const groups = new Map<
    string,
    { size: string; params: Record<string, unknown>; bins: Layout['bins'][number][] }
  >();
  const stashed: string[] = [];
  for (const bin of layout.bins) {
    if (!wanted.has(bin.id)) continue;
    if (bin.layerId === STAGING_ID) {
      stashed.push(bin.label);
      continue;
    }
    const size = `${bin.width} × ${bin.depth} × ${bin.height}`;
    // A bin at a half position needs its feet on the other cells to seat in the plate.
    const edges = computeMatchedEdges(bin, layout.drawer, [bin]);
    const lattice = computeMatchedFootLattice(bin, layout.drawer, [bin]);
    const key = JSON.stringify([size, edges, lattice]);
    const group = groups.get(key) ?? {
      size,
      params: {
        ...defaults,
        width: bin.width,
        depth: bin.depth,
        height: bin.height,
        ...edges,
        base: { ...(defaults.base as Record<string, unknown>), ...lattice, stackingLip: false },
      },
      bins: [],
    };
    group.bins.push(bin);
    groups.set(key, group);
  }
  const named = new Map<string, number>();
  const noLip = [...groups.values()].map(({ size, params, bins }) => {
    const copy = (named.get(size) ?? 0) + 1;
    named.set(size, copy);
    return {
      name: `${size} bin, no lip${copy === 1 ? '' : ` (${copy})`}`,
      params,
      binIds: bins.map((bin) => bin.id),
      labels: bins.map((bin) => bin.label),
    };
  });
  return { noLip, noLipStashed: stashed };
}

export function planForSave(input: PlanInput, context: ToolContext): PlanForSave {
  const built = buildPlanLayout(input);
  const output = runPlanLayout(input, { ...context, savesPlan: true }, built);
  if (output.isError || !isOk(built)) return { output, layout: null, noLip: [], noLipStashed: [] };
  const { layout } = built.value;
  return { output, layout, ...noLipDesigns(layout, planNoLipBins(input.bins)) };
}

export function linkSavedDesigns(layout: Layout, links: ReadonlyMap<string, string>): Layout {
  return {
    ...layout,
    bins: layout.bins.map((bin) => {
      const saved = links.get(bin.id);
      return saved === undefined ? bin : { ...bin, linkedDesignId: designId(saved) };
    }),
  };
}
