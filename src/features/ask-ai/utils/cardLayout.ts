import type { OpenLayout } from '@/agent/reader/changes';
import { layoutRevision } from '@/core/cqrs/changeSet';
import { useLayoutStore } from '@/core/store';
import { isPlanPreview, useSharedPreviewStore } from '@/core/store/sharedPreview';

/** What a card keeps of the layout that it is for. */
export interface LayoutOnCard {
  readonly input: unknown;
  readonly layoutId: string | null;
  readonly plan?: string;
}

/** The layout that the editor shows, which a change set must name. */
export function openLayout(): OpenLayout | null {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  if (activeLayoutId === null) return null;
  return isPlanPreview(activeLayoutId)
    ? { id: activeLayoutId, layout, plan: true }
    : { id: activeLayoutId, layout };
}

// Every plan and shared layout shares one id, so the plan as it opened tells them apart.
function openPlan(): string | null {
  if (!isPlanPreview(useLayoutStore.getState().activeLayoutId)) return null;
  const plan = useSharedPreviewStore.getState().sharedPreview?.layout;
  return plan === undefined ? null : layoutRevision(plan);
}

/** The open layout, when it is still the one that the card is for. */
export function cardLayout(
  data: Pick<LayoutOnCard, 'layoutId' | 'plan'> | null
): OpenLayout | null {
  const open = openLayout();
  if (open === null || data === null || open.id !== data.layoutId) return null;
  return (data.plan ?? null) === openPlan() ? open : null;
}

export function layoutOnCard(input: unknown, open: OpenLayout | null): LayoutOnCard {
  const plan = openPlan();
  return { input, layoutId: open?.id ?? null, ...(plan === null ? {} : { plan }) };
}
