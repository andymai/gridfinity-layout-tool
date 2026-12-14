import { useEffect } from 'react';
import { STAGING_ID, isRealLayoutId } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import {
  CheckUnavailable,
  registerDesignRenamer,
  registerPlateSplit,
} from '@/features/ask-ai/adapter';
import type { AskAiAdapter, AskAiSituation } from '@/features/ask-ai/adapter';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import { lazyAdapter } from './lazyAdapter';
import { lazyCalls } from './lazyCalls';

function layoutSituation(): AskAiSituation {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  if (!isRealLayoutId(activeLayoutId)) return 'other';
  if (layout.bins.length === 0) return 'empty';
  return layout.bins.some((bin) => bin.layerId === STAGING_ID) ? 'stash' : 'default';
}

const layoutPreview = lazyCalls(() => import('./layoutPreview'));

registerDesignRenamer(() => import('./designRename').then((module) => module.designRenamer));
// The split loads with the first baseplate read, so the baseplate planner stays out of the startup chunk.
registerPlateSplit(() => import('./plateSplit').then((module) => module.plateSplit));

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
  loadLayoutCheck: async () => (await import('./layoutCheck')).checkLayoutChange,
  preview: (call) => layoutPreview.call((module) => module.showLayoutPreview(call)),
  // Inside the call when the ghosts show: Apply writes the layout in its next line.
  clearPreview: () => layoutPreview.callIfStarted((module) => module.endLayoutPreview()),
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

export function adapterOf(mode: AskAiMode): AskAiAdapter {
  if (mode === 'layout') return layoutAdapter;
  if (mode === 'baseplate') return baseplateAdapter;
  return designerAdapter;
}

/** The adapter of the tool on screen. The designer's starts to load when the designer opens. */
export function useAskAiAdapter(mode: AskAiMode): AskAiAdapter {
  useEffect(() => {
    if (mode === 'designer') void designerAdapter.ready?.();
    if (mode === 'baseplate') void baseplateAdapter.ready?.();
  }, [mode]);
  return adapterOf(mode);
}
