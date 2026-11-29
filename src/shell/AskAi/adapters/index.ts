import { useEffect, useState } from 'react';
import { useSelectionStore } from '@/core/store/selection';
import type { AskAiAdapter } from '@/features/ask-ai/adapter';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';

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
const loadDesigner = (): Promise<AskAiAdapter> =>
  import('./designerAdapter').then((module) => module.designerAdapter);

/** The adapter of the tool on screen; null for the moment that the designer's adapter loads. */
export function useAskAiAdapter(mode: AskAiMode): AskAiAdapter | null {
  const [designer, setDesigner] = useState<AskAiAdapter | null>(null);
  useEffect(() => {
    if (mode !== 'designer' || designer !== null) return;
    let live = true;
    loadDesigner().then(
      (adapter) => {
        if (live) setDesigner(adapter);
      },
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [mode, designer]);
  if (mode === 'layout') return layoutAdapter;
  if (mode === 'baseplate') return baseplateAdapter;
  return designer;
}
