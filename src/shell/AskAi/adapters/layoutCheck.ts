import { addedFindings } from '@/agent/changes/findingDiff';
import { checkOpenLayoutMembers } from '@/agent/changes/layoutChecks';
import { CHECK_LIMITS } from '@/agent/contract';
import type { ChangeChecks, CheckFinding, MemberedFinding } from '@/agent/contract';
import type { Layout } from '@/core/types';
import { loadRegistry } from '@/features/bin-designer';
import { linkedDesignKindsOf } from '@/shared/hooks/useLinkedDesignKinds';
import { linkedDesignOverhangsOf } from '@/shared/hooks/useLinkedDesignOverhangs';
import { keptWholeDesigns } from '@/shared/hooks/useLinkedDesignsKeptWhole';

function membersOnScreen(layout: Layout): MemberedFinding[] {
  const registry = loadRegistry();
  const kinds = linkedDesignKindsOf(registry);
  const overhangs = linkedDesignOverhangsOf(registry);
  const keptWhole = keptWholeDesigns();
  return checkOpenLayoutMembers(layout, (design) => ({
    kind: kinds.get(design),
    keptWhole: keptWhole.has(design),
    overhang: overhangs.get(design),
  }));
}

/** The checks of the open layout, with the facts of its linked designs that the grid reads. */
export function checkLayoutOnScreen(layout: Layout): CheckFinding[] {
  return membersOnScreen(layout).map((one) => one.finding);
}

export function checkLayoutChange(proposed: Layout, live: Layout): ChangeChecks {
  const found = membersOnScreen(proposed);
  const added = new Set(addedFindings(membersOnScreen(live), found));
  return {
    findings: found
      .slice(0, CHECK_LIMITS.FINDINGS)
      .map((one) => ({ ...one.finding, added: added.has(one) })),
  };
}
