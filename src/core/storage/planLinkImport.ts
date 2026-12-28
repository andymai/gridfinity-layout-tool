import { getUserMessage, isErr, isOk } from '@/core/result';
import type { BinId } from '@/core/types';
import { buildPlanLayout } from '@/shared/plan/buildPlanLayout';
import { linkPlanDesigns, planDesigns, planNoLipBins } from '@/shared/plan/planDesignLinks';
import { decodePlanLink } from '@/shared/plan/planLink';
import { canStoreDesigns } from './designStorePort';
import { importLayoutJSON } from './ShareService';
import type { LayoutImport } from './ShareService';

export interface PlanImport extends LayoutImport {
  readonly unlinked: number;
  readonly noLipBins?: BinId[];
}

export async function importPlanLink(value: string): Promise<PlanImport> {
  const decoded = await decodePlanLink(value);
  if (!isOk(decoded)) {
    const { error } = decoded;
    if (error.kind === 'invalid') return { layout: null, errors: [...error.issues], unlinked: 0 };
    return { layout: null, errors: [], problem: error.kind, unlinked: 0 };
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
  // The Save button of the preview makes a design for each of these bins.
  if (isErr(await canStoreDesigns(noLipBins.length))) {
    return { layout: null, errors: [], problem: 'not-loaded', unlinked: 0 };
  }
  return { ...imported, unlinked: linked.unlinked, noLipBins };
}
