import type { PreparedCall } from '@/agent/client/session';
import { prepareChanges } from '@/agent/reader/changes';
import { DEFAULT_CATEGORY_COLOR } from '@/core/constants';
import { useLayoutStore, useSharedPreviewStore } from '@/core/store';
import { cardLayout } from '@/features/ask-ai/utils/browserCalls';
import type { ChangeCallData } from '@/features/ask-ai/utils/browserCalls';
import { placeChanges } from '@/features/ask-ai/utils/changePreview';
import { clearProposedBins, showProposedBins } from '@/features/grid-editor';
import type { ProposedBins } from '@/features/grid-editor';
import { sameOutline } from '@/core/cqrs/changeSet';
import { outlineOnGrid } from '@/shared/utils/outlineOnGrid';

let stop: (() => void) | null = null;

/** Ends the ghost bins that a layout change shows on the grid. */
export function endLayoutPreview(): void {
  stop?.();
  stop = null;
  clearProposedBins();
}

function proposalOf(data: ChangeCallData): ProposedBins | null {
  const open = cardLayout(data);
  if (open === null) return null;
  const { layout } = open;
  // The same run as the card and Apply, so the grid shows what Apply writes.
  const prepared = prepareChanges(open, data.input);
  if (prepared.kind !== 'preview') return null;
  const after = prepared.result.layout;
  const colors = new Map(after.categories.map((category) => [category.id, category.color]));
  const { bins, leaving } = placeChanges(layout, after);
  const resized =
    after.drawer.width !== layout.drawer.width || after.drawer.depth !== layout.drawer.depth;
  const reshaped = !sameOutline(layout, after);
  if (bins.length === 0 && leaving.length === 0 && !resized && !reshaped) return null;
  const outline = reshaped ? (outlineOnGrid(after) ?? null) : undefined;
  return {
    ...(resized || reshaped
      ? { grid: { width: after.drawer.width, depth: after.drawer.depth } }
      : {}),
    ...(outline === undefined ? {} : { outline }),
    bins: bins.map((bin) => ({
      id: bin.id,
      layerId: bin.layerId,
      x: bin.x,
      y: bin.y,
      width: bin.width,
      depth: bin.depth,
      label: bin.label,
      color: colors.get(bin.category) ?? DEFAULT_CATEGORY_COLOR,
      ...(bin.cellMask ? { cellMask: bin.cellMask } : {}),
      ...(bin.halfTurned === true ? { halfTurned: true } : {}),
    })),
    leaving,
  };
}

function show(data: ChangeCallData): void {
  let proposal: ProposedBins | null = null;
  try {
    proposal = proposalOf(data);
  } catch {
    // This runs inside the layout store's notify, so a throw would reach the edit that changed the layout.
  }
  if (proposal === null) clearProposedBins();
  else showProposedBins(proposal);
}

/**
 * Shows a layout change on the grid as ghost bins, for as long as its card
 * waits. The ghosts follow the layout, as the card does: each edit runs the set
 * again, and a set that no longer fits shows nothing.
 */
export function showLayoutPreview(call: PreparedCall): void {
  endLayoutPreview();
  const data = call.data as ChangeCallData | null;
  if (data === null) return;
  show(data);
  const stopLayout = useLayoutStore.subscribe((state, prior) => {
    if (state.layout !== prior.layout || state.activeLayoutId !== prior.activeLayoutId) show(data);
  });
  // Opening a preview writes the layout before the preview, so the layout notice still sees the old plan.
  const stopPreview = useSharedPreviewStore.subscribe((state, prior) => {
    if (state.sharedPreview !== prior.sharedPreview) show(data);
  });
  stop = () => {
    stopLayout();
    stopPreview();
  };
}
