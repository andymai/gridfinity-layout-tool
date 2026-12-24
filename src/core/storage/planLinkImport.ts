import { getUserMessage, isOk } from '@/core/result';
import type { BinId, Layout } from '@/core/types';
import { buildPlanLayout } from '@/shared/plan/buildPlanLayout';
import { linkPlanDesigns, planDesigns, planNoLipBins } from '@/shared/plan/planDesignLinks';
import { decodePlanLink } from '@/shared/plan/planLink';
import { importLayoutJSON } from './ShareService';
import { PLAN_LINK_NEEDS_UPDATE } from './shareUrl';

/**
 * Builds the layout in a `#plan=` link with the same code that the agent tool
 * used, links the bins that name a design this device holds, then imports it
 * like any shared layout, which validates it and gives it fresh ids. Loaded on
 * demand: plan links are rare, and startup stays small. `unlinked` counts the
 * bins that named a design and open as plain bins. `noLipBins` names, by their
 * fresh ids, the bins that the plan gives no stacking lip.
 */
export async function importPlanLink(value: string): Promise<{
  layout: Layout | null;
  errors: string[];
  unlinked: number;
  noLipBins?: BinId[];
}> {
  const decoded = await decodePlanLink(value);
  if (!isOk(decoded)) {
    const { error } = decoded;
    if (error.kind === 'newer-version')
      return { layout: null, errors: [PLAN_LINK_NEEDS_UPDATE], unlinked: 0 };
    if (error.kind === 'unsupported') {
      return {
        layout: null,
        errors: ['This browser cannot open plan links. Update the browser and try again.'],
        unlinked: 0,
      };
    }
    return {
      layout: null,
      errors: error.kind === 'invalid' ? [...error.issues] : ['The plan link is damaged.'],
      unlinked: 0,
    };
  }
  const built = buildPlanLayout(decoded.value.input, decoded.value.arrangement);
  if (!isOk(built)) return { layout: null, errors: [getUserMessage(built.error)], unlinked: 0 };
  const linked = linkPlanDesigns(built.value.layout, planDesigns(decoded.value.input.bins));
  const imported = importLayoutJSON(JSON.stringify(linked.layout));
  const noLip = planNoLipBins(decoded.value.input.bins);
  const fresh = imported.layout?.bins ?? [];
  const noLipBins = linked.layout.bins.flatMap((bin, index) => {
    const id = fresh.at(index)?.id;
    return noLip.has(bin.id) && id !== undefined ? [id] : [];
  });
  return { ...imported, unlinked: linked.unlinked, noLipBins };
}
