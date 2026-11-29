import { useEffect } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import { useBaseplatePageStore } from '../store/baseplatePageStore';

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

/**
 * Ends a preview of proposed settings when the layout's own settings change
 * to anything else, such as an Undo, a Redo or an edit that reaches the store
 * by another way. The Apply of the proposal writes the same settings, so it
 * keeps the preview until Ask AI ends it.
 */
export function useEndPreviewOnRestore(): void {
  useEffect(
    () =>
      useLayoutStore.subscribe((state, before) => {
        const now = state.layout.baseplateParams;
        if (now === before.layout.baseplateParams) return;
        const preview = useBaseplatePageStore.getState().previewParams;
        if (preview === null) return;
        if (JSON.stringify(stable(now)) === JSON.stringify(stable(preview))) return;
        useBaseplatePageStore.getState().setPreviewParams(null);
      }),
    []
  );
}
