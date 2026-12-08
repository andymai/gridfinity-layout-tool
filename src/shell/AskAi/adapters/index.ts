import { useEffect } from 'react';
import { STAGING_ID, isRealLayoutId } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { CheckUnavailable } from '@/features/ask-ai/adapter';
import type { AskAiAdapter, AskAiSituation } from '@/features/ask-ai/adapter';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import { lazyAdapter } from './lazyAdapter';
import type * as LayoutPreview from './layoutPreview';

function layoutSituation(): AskAiSituation {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  if (!isRealLayoutId(activeLayoutId)) return 'other';
  if (layout.bins.length === 0) return 'empty';
  return layout.bins.some((bin) => bin.layerId === STAGING_ID) ? 'stash' : 'default';
}

let layoutPreview: Promise<typeof LayoutPreview> | null = null;

// One promise for a preview and its clear, so they run in the order called. A
// load that failed runs again with the next preview.
function loadLayoutPreview(): Promise<typeof LayoutPreview> {
  layoutPreview ??= import('./layoutPreview').catch((error: unknown) => {
    layoutPreview = null;
    throw error;
  });
  return layoutPreview;
}

const layoutAdapter: AskAiAdapter = {
  place: () =>
    useSelectionStore.getState().selectedBinIds.length > 0 ? 'app/layout/bin' : 'app/layout',
  openDesign: () => null,
  // The checks load with /check, so their code stays out of the startup chunk.
  check: async () => {
    const { activeLayoutId, layout } = useLayoutStore.getState();
    if (!isRealLayoutId(activeLayoutId)) throw new CheckUnavailable();
    const { checkLayoutOnScreen } = await import('./layoutCheck');
    return checkLayoutOnScreen(layout);
  },
  preview: (call) => {
    void loadLayoutPreview().then(
      (module) => module.showLayoutPreview(call),
      () => undefined
    );
  },
  clearPreview: () => {
    void layoutPreview?.then(
      (module) => module.endLayoutPreview(),
      () => undefined
    );
  },
  situation: {
    subscribe: (listener) => useLayoutStore.subscribe(listener),
    get: layoutSituation,
  },
};

// The baseplate's adapter shows a preview through the baseplate page's store, which loads with the page.
const baseplateAdapter = lazyAdapter(
  () => import('./baseplateAdapter').then((module) => module.baseplateAdapter),
  'app/baseplate'
);

// The designer's adapter reads its store, so it loads with the designer and stays out of the main chunk.
const designerAdapter = lazyAdapter(
  () => import('./designerAdapter').then((module) => module.designerAdapter),
  'app/designer'
);

/** The adapter of the tool on screen. The designer's starts to load when the designer opens. */
export function useAskAiAdapter(mode: AskAiMode): AskAiAdapter {
  useEffect(() => {
    if (mode === 'designer') void designerAdapter.ready?.();
    if (mode === 'baseplate') void baseplateAdapter.ready?.();
  }, [mode]);
  if (mode === 'layout') return layoutAdapter;
  if (mode === 'baseplate') return baseplateAdapter;
  return designerAdapter;
}
