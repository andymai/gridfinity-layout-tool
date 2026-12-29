import { useLibraryStore } from '@/core/store/library';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import {
  clearLayoutURL,
  getLayoutIdFromHistoryState,
  getLayoutPath,
  parseLayoutFromURL,
} from './url';

const previewState = (layoutId: string) => ({ layoutId, preview: true });

export function isPreviewEntry(state: unknown): boolean {
  if (!state || typeof state !== 'object' || !('preview' in state)) return false;
  const { activeLayoutId } = useLibraryStore.getState().library;
  return state.preview === true && getLayoutIdFromHistoryState(state) === activeLayoutId;
}

export function addPreviewEntry(): void {
  if (useSharedPreviewStore.getState().sharedPreview !== null) return;
  if (parseLayoutFromURL() === null || isPreviewEntry(window.history.state)) return;
  const { activeLayoutId } = useLibraryStore.getState().library;
  window.history.pushState(previewState(activeLayoutId), '');
}

export function returnToPreviewEntry(): void {
  const { activeLayoutId, entries } = useLibraryStore.getState().library;
  const entry = entries.find(({ id }) => id === activeLayoutId);
  if (!entry) {
    clearLayoutURL();
    return;
  }
  window.history.pushState(previewState(entry.id), '', getLayoutPath(entry.id, entry.name));
}
