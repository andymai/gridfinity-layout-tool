import { SHARED_PREVIEW_ID } from '@/core/constants';
import { layoutRevision } from '@/core/cqrs/changeSet/revision';
import { layoutInvalidOperation } from '@/core/result';
import { useLayoutStore } from '@/core/store/layout';
import { asImported } from '@/core/store/layout/coreActions';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import type { Layout } from '@/core/types';
import type { TFunction } from '@/i18n';
import { RELOAD_GRACE_MS } from '@/shared/pwa/staleRecovery';

/** One key for an offer to reload and for the question that follows it, so the question replaces the offer. */
export const RELOAD_TOAST = 'app-reload';

const always = (): boolean => true;

const drops = new Set<{ readonly layout: Layout; readonly isWanted: () => boolean }>();

const isDropped = (layout: Layout): boolean =>
  [...drops].some((drop) => drop.layout === layout && drop.isWanted());

/** Whether the open preview has edits that nothing stores, so leaving the page loses them. */
export function previewEdited(): boolean {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  const preview = useSharedPreviewStore.getState().sharedPreview;
  if (activeLayoutId !== SHARED_PREVIEW_ID || !preview || isDropped(layout)) return false;
  // The room of an editable share stores each edit. An own server can run without rooms.
  const hasRooms = Boolean(import.meta.env.VITE_LIVEBLOCKS_PUBLIC_KEY);
  if (hasRooms && preview.cloudShareId !== null && preview.permission === 'edit') return false;
  if (layout === preview.layout) return false;
  // The import can fill in or drop settings of the shared layout.
  const opened = asImported(preview.layout);
  return layout.name !== opened.name || layoutRevision(layout) !== layoutRevision(opened);
}

/**
 * Whether another layout may take the place of the open one. It asks first when that
 * drops edits of the preview. A new question answers an older one with no.
 */
export async function mayLeavePreview(): Promise<boolean> {
  if (!previewEdited()) return true;
  useSharedPreviewStore.getState().leaveQuestion?.(false);
  return new Promise((resolve) => {
    useSharedPreviewStore.setState({
      leaveQuestion: (leave) => {
        useSharedPreviewStore.setState({ leaveQuestion: null });
        resolve(leave);
      },
    });
  });
}

/** What a switch answers when the person keeps the open preview: not a failure to report. */
export const PREVIEW_KEPT = layoutInvalidOperation(
  'leavePreview',
  'The reader kept the open layout, because it has changes that are not saved.'
);

/**
 * The person agreed to lose the edits in `layout`, so the browser need not ask again.
 * A later edit counts.
 */
export function dropPreviewEdits(
  layout: Layout = useLayoutStore.getState().layout,
  isWanted: () => boolean = always
): () => void {
  const drop = { layout, isWanted };
  drops.add(drop);
  return () => void drops.delete(drop);
}

/**
 * Runs `leave`, which opens another layout. The edits in `layout` count as dropped
 * only while it runs, so a later edit still asks, and so does the next way out after
 * a failure. Pass the layout that the person agreed about when work came in between.
 */
export async function withEditsDropped<T>(
  leave: () => Promise<T>,
  layout?: Layout,
  isWanted?: () => boolean
): Promise<T> {
  const countAgain = dropPreviewEdits(layout, isWanted);
  try {
    return await leave();
  } finally {
    countAgain();
  }
}

export function reloadDroppingEdits(
  reload: () => Promise<boolean>,
  layout?: Layout
): Promise<void> {
  return withEditsDropped(async () => {
    if (await reload()) await new Promise((resolve) => setTimeout(resolve, RELOAD_GRACE_MS));
  }, layout);
}

/** Runs `leave` when `mayLeavePreview` allows it, and answers `kept` when it does not. */
export async function leavingPreview<T>(leave: () => Promise<T>, kept: T): Promise<T> {
  return (await mayLeavePreview()) ? withEditsDropped(leave) : kept;
}

/**
 * Runs `reload`, but asks first when it takes away edits of the open preview. For a
 * reload that a "no" in the browser's own question would leave half done.
 */
export function reloadPastPreview(t: TFunction, reload: () => Promise<boolean>): void {
  if (!previewEdited()) {
    void reload();
    return;
  }
  useToastStore.getState().addToast({
    key: RELOAD_TOAST,
    type: 'info',
    message: t('askAi.update.unsaved'),
    duration: 0,
    action: {
      label: t('pwaUpdate.reload'),
      onClick: () => reloadDroppingEdits(reload),
    },
  });
}
