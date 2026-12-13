import { useEffect } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import type { Layout } from '@/core/types';
import { isPreviewShowing, useBaseplatePageStore } from '../store/baseplatePageStore';

// Objects compare by their entries, not their key order.
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, stable(item)])
  );
}

function liveShift(layout: Layout): { x: number; y: number } {
  return { x: layout.drawer.gridShiftX ?? 0, y: layout.drawer.gridShiftY ?? 0 };
}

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
        if (!paramsMoved && !shiftMoved && !lowProfileMoved) return;
        const { previewParams, previewGridShift, previewLowProfile } = page;
        const paramsKept =
          !paramsMoved ||
          (previewParams !== null &&
            JSON.stringify(stable(now)) === JSON.stringify(stable(previewParams)));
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
