import { SHARED_PREVIEW_ID } from '@/core/constants';
import { layoutRevision } from '@/core/cqrs/changeSet/revision';
import { useLayoutStore } from '@/core/store/layout';
import { asImported } from '@/core/store/layout/coreActions';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import type { Layout } from '@/core/types';
import type { TFunction } from '@/i18n';

/** One key for an offer to reload and for the question that follows it, so the question replaces the offer. */
export const RELOAD_TOAST = 'app-reload';

let dropped: Layout | null = null;

/** Whether the open preview has edits that nothing stores, so leaving the page loses them. */
export function previewEdited(): boolean {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  const preview = useSharedPreviewStore.getState().sharedPreview;
  if (activeLayoutId !== SHARED_PREVIEW_ID || !preview || layout === dropped) return false;
  // The room of an editable share stores each edit. An own server can run without rooms.
  const hasRooms = Boolean(import.meta.env.VITE_LIVEBLOCKS_PUBLIC_KEY);
  if (hasRooms && preview.cloudShareId !== null && preview.permission === 'edit') return false;
  if (layout === preview.layout) return false;
  // The import can fill in or drop settings of the shared layout.
  const opened = asImported(preview.layout);
  return layout.name !== opened.name || layoutRevision(layout) !== layoutRevision(opened);
}

/** The person agreed to lose the edits made so far, so the browser need not ask again. A later edit counts. */
export function dropPreviewEdits(): void {
  dropped = useLayoutStore.getState().layout;
}

/**
 * Runs `reload`, but asks first when it takes away edits of the open preview. For a
 * reload that a "no" in the browser's own question would leave half done.
 */
export function reloadPastPreview(t: TFunction, reload: () => void): void {
  if (!previewEdited()) {
    reload();
    return;
  }
  useToastStore.getState().addToast({
    key: RELOAD_TOAST,
    type: 'info',
    message: t('askAi.update.unsaved'),
    duration: 0,
    action: {
      label: t('pwaUpdate.reload'),
      onClick: () => {
        dropPreviewEdits();
        reload();
      },
    },
  });
}
