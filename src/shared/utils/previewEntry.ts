import { useLibraryStore } from '@/core/store/library';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import {
  clearLayoutURL,
  getLayoutIdFromHistoryState,
  getLayoutPath,
  isPreviewTwin,
  parseLayoutFromURL,
} from './url';

export function isPreviewEntry(state: unknown): boolean {
  if (!state || typeof state !== 'object' || !('preview' in state)) return false;
  const { activeLayoutId, entries } = useLibraryStore.getState().library;
  const id = getLayoutIdFromHistoryState(state);
  return id === activeLayoutId || !entries.some((entry) => entry.id === id);
}

export function addPreviewEntry(): void {
  if (useSharedPreviewStore.getState().sharedPreview !== null) return;
  if (parseLayoutFromURL() === null) return;
  const { activeLayoutId } = useLibraryStore.getState().library;
  const state: unknown = window.history.state;
  if (isPreviewEntry(state)) {
    if (isPreviewTwin(state)) return;
    window.history.replaceState({ layoutId: activeLayoutId }, '');
  }
  window.history.pushState({ layoutId: activeLayoutId, preview: 'twin' }, '');
}

export function returnToPreviewEntry(): void {
  const { activeLayoutId, entries } = useLibraryStore.getState().library;
  const entry = entries.find(({ id }) => id === activeLayoutId);
  if (!entry) {
    clearLayoutURL();
    return;
  }
  const path = getLayoutPath(entry.id, entry.name);
  const preview = window.location.pathname === path ? 'twin' : 'only';
  window.history.pushState({ layoutId: entry.id, preview }, '', path);
}

export function dropPreviewEntry(): void {
  const state: unknown = window.history.state;
  if (isPreviewTwin(state) && isPreviewEntry(state)) window.history.back();
}
