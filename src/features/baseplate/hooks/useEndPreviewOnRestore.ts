import { useEffect } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import type { Layout, StoredBaseplateParams } from '@/core/types';
import { sameJson } from '@/shared/utils/stableJson';
import { isPreviewShowing, useBaseplatePageStore } from '../store/baseplatePageStore';

function liveShift(layout: Layout): { x: number; y: number } {
  return { x: layout.drawer.gridShiftX ?? 0, y: layout.drawer.gridShiftY ?? 0 };
}

// A plate that syncs is shown with a size of its own while its card gives the drawer another size.
const showsOtherDrawer = (shown: StoredBaseplateParams | null, layout: Layout): boolean =>
  shown?.syncWithLayout === false && layout.baseplateParams?.syncWithLayout !== false;

/**
 * Ends a preview of proposed settings or of a proposed grid shift when the
 * layout's own settings or shift change to anything else, such as an Undo, a
 * Redo, a stepper or an edit that reaches the store by another way. The Apply
 * of the proposal writes the same values, so it keeps the preview until Ask AI
 * ends it.
 */
export function useEndPreviewOnRestore(): void {
  useEffect(
    () =>
      useLayoutStore.subscribe((state, before) => {
        const page = useBaseplatePageStore.getState();
        if (!isPreviewShowing(page)) return;
        const now = state.layout.baseplateParams;
        const shift = liveShift(state.layout);
        const shiftBefore = liveShift(before.layout);
        const paramsMoved = now !== before.layout.baseplateParams;
        const shiftMoved = shift.x !== shiftBefore.x || shift.y !== shiftBefore.y;
        const lowProfile = state.layout.lowProfileBase === true;
        const lowProfileMoved = lowProfile !== (before.layout.lowProfileBase === true);
        const { previewParams, previewGridShift, previewLowProfile } = page;
        const resized =
          state.layout.drawer.width !== before.layout.drawer.width ||
          state.layout.drawer.depth !== before.layout.drawer.depth;
        if (resized && showsOtherDrawer(previewParams, state.layout)) {
          page.clearPreview();
          return;
        }
        if (!paramsMoved && !shiftMoved && !lowProfileMoved) return;
        const paramsKept = !paramsMoved || (previewParams !== null && sameJson(now, previewParams));
        const shiftKept =
          !shiftMoved ||
          (previewGridShift !== null &&
            shift.x === previewGridShift.x &&
            shift.y === previewGridShift.y);
        const lowProfileKept = !lowProfileMoved || previewLowProfile === lowProfile;
        if (paramsKept && shiftKept && lowProfileKept) return;
        page.clearPreview();
      }),
    []
  );
}
