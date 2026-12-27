import { SHARED_PREVIEW_ID } from '@/core/constants';
import { layoutRevision } from '@/core/cqrs/changeSet/revision';
import { useLayoutStore } from '@/core/store/layout';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import type { SharedPreviewData } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import type { TFunction } from '@/i18n';

/** One key for an offer to reload and for the question that follows it, so the question replaces the offer. */
export const RELOAD_TOAST = 'app-reload';

let dropped: SharedPreviewData | null = null;

/** Whether the open preview has edits that nothing stores, so leaving the page loses them. */
export function previewEdited(): boolean {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  const preview = useSharedPreviewStore.getState().sharedPreview;
  if (activeLayoutId !== SHARED_PREVIEW_ID || !preview || preview === dropped) return false;
  // The room of an editable share stores each edit.
  if (preview.cloudShareId !== null && preview.permission === 'edit') return false;
  const opened = preview.layout;
  return (
    layout !== opened &&
    (layout.name !== opened.name || layoutRevision(layout) !== layoutRevision(opened))
  );
}

/** The person agreed to lose the edits of the open preview, so the browser need not ask again. */
export function dropPreviewEdits(): void {
  dropped = useSharedPreviewStore.getState().sharedPreview;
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
