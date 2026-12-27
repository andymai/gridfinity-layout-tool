import { useEffect } from 'react';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store/layout';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { saveBeforeReload } from '@/shared/pwa/saveBeforeReload';
import { previewEdited } from '@/shared/utils/previewEdits';
import { useBeforeUnloadGuard } from './useBeforeUnloadGuard';

const hasNoEdits = (): boolean => !previewEdited();

/**
 * Nothing stores the edits of a shared layout or a plan until the person saves it.
 * So the browser asks before the page goes, and the app does not reload itself.
 */
export function usePreviewEditsGuard(): void {
  const opened = useSharedPreviewStore((state) => state.sharedPreview?.layout);
  const isTouched = useLayoutStore(
    (state) =>
      state.activeLayoutId === SHARED_PREVIEW_ID && opened !== undefined && state.layout !== opened
  );
  useBeforeUnloadGuard(isTouched, hasNoEdits);

  useEffect(() => saveBeforeReload(() => (previewEdited() ? Promise.resolve(false) : null)), []);
}
