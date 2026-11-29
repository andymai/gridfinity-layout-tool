import { useEffect } from 'react';
import { useSelectionStore } from '@/core/store/selection';
import type { AskAiAdapter } from '@/features/ask-ai/adapter';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import { lazyAdapter } from './lazyAdapter';

const layoutAdapter: AskAiAdapter = {
  place: () =>
    useSelectionStore.getState().selectedBinIds.length > 0 ? 'app/layout/bin' : 'app/layout',
  openDesign: () => null,
};

const baseplateAdapter: AskAiAdapter = {
  place: () => 'app/baseplate',
  openDesign: () => null,
};

// The designer's adapter reads its store, so it loads with the designer and stays out of the main chunk.
const designerAdapter = lazyAdapter(
  () => import('./designerAdapter').then((module) => module.designerAdapter),
  'app/designer'
);

/** The adapter of the tool on screen. The designer's starts to load when the designer opens. */
export function useAskAiAdapter(mode: AskAiMode): AskAiAdapter {
  useEffect(() => {
    if (mode === 'designer') void designerAdapter.ready?.();
  }, [mode]);
  if (mode === 'layout') return layoutAdapter;
  if (mode === 'baseplate') return baseplateAdapter;
  return designerAdapter;
}
