import { checkOpenLayout } from '@/agent/changes/layoutChecks';
import type { CheckFinding } from '@/agent/contract';
import type { Layout } from '@/core/types';
import { loadRegistry } from '@/features/bin-designer';
import { linkedDesignKindsOf } from '@/shared/hooks/useLinkedDesignKinds';
import { linkedDesignOverhangsOf } from '@/shared/hooks/useLinkedDesignOverhangs';
import { keptWholeDesigns } from '@/shared/hooks/useLinkedDesignsKeptWhole';

/** The checks of the open layout, with the facts of its linked designs that the grid reads. */
export function checkLayoutOnScreen(layout: Layout): CheckFinding[] {
  const registry = loadRegistry();
  const kinds = linkedDesignKindsOf(registry);
  const overhangs = linkedDesignOverhangsOf(registry);
  const keptWhole = keptWholeDesigns();
  return checkOpenLayout(layout, (design) => ({
    kind: kinds.get(design),
    keptWhole: keptWhole.has(design),
    overhang: overhangs.get(design),
  }));
}
