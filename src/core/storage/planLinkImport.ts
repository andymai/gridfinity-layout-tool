import { getUserMessage, isOk } from '@/core/result';
import type { Layout } from '@/core/types';
import { buildPlanLayout } from '@/shared/plan/buildPlanLayout';
import { linkPlanDesigns, planDesigns } from '@/shared/plan/planDesignLinks';
import { decodePlanLink } from '@/shared/plan/planLink';
import { importLayoutJSON } from './ShareService';
import { PLAN_LINK_NEEDS_UPDATE } from './shareUrl';

/**
 * Builds the layout in a `#plan=` link with the same code that the agent tool
 * used, links the bins that name a design this device holds, then imports it
 * like any shared layout, which validates it and gives it fresh ids. Loaded on
 * demand: plan links are rare, and startup stays small. `unlinked` counts the
 * bins that named a design and open as plain bins.
 */
export async function importPlanLink(
  value: string
): Promise<{ layout: Layout | null; errors: string[]; unlinked: number }> {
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
  return { ...importLayoutJSON(JSON.stringify(linked.layout)), unlinked: linked.unlinked };
}
