import { SHARED_PREVIEW_ID } from '@/core/constants';
import { layoutRevision } from '@/core/cqrs';
import { useLayoutStore } from '@/core/store';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';

/** Whether the open preview has edits that nothing stores, so leaving the page loses them. */
export function previewEdited(): boolean {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  const preview = useSharedPreviewStore.getState().sharedPreview;
  if (activeLayoutId !== SHARED_PREVIEW_ID || !preview || preview.cloudShareId !== null) {
    return false;
  }
  const opened = preview.layout;
  return layout.name !== opened.name || layoutRevision(layout) !== layoutRevision(opened);
}
