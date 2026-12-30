import { useEffect } from 'react';
import type { LayoutScreen } from '@/agent/contract/layoutScreen';
import type { ChangeToolName } from '@/agent/contract/toolNames';
import { STAGING_ID, isRealLayoutId } from '@/core/constants';
import { useHalfGridModeStore, useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import {
  CheckUnavailable,
  registerDesignRenamer,
  registerBinDesignMaker,
  registerItemManager,
  registerMergeCheck,
  registerPlateSplit,
} from '@/features/ask-ai/adapter';
import type { AskAiAdapter, AskAiSituation } from '@/features/ask-ai/adapter';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';
import { lazyAdapter, loadReporter } from './lazyAdapter';
import { hasRoom } from './layoutRoom';
import { lazyCalls } from './lazyCalls';
import { followStores } from './situationSource';
import type * as LayoutChecks from './layoutCheck';

function layoutSituation(): AskAiSituation {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  if (!isRealLayoutId(activeLayoutId)) return 'other';
  if (layout.bins.length === 0) return 'empty';
  return layout.bins.some((bin) => bin.layerId === STAGING_ID) ? 'stash' : 'default';
}

const layoutPreview = lazyCalls(() => import('./layoutPreview'));

// The layout tool prepares only an export: its other changes go through the chat's own path.
// An import of the name itself would add the whole list to a file that most visits load.
const isExport = (name: string): boolean => name === ('open_export' satisfies ChangeToolName);

// The checks load as the panel opens or with /check, so their code stays out
// of the startup chunk. The hint goes with each question at once, so it
// reads them only once they are loaded.
let layoutChecks: typeof LayoutChecks | null = null;
let loadingChecks: Promise<typeof LayoutChecks> | null = null;
const reportChecks = loadReporter('app/layout');
function loadLayoutChecks(): Promise<typeof LayoutChecks> {
  loadingChecks ??= import('./layoutCheck').then(
    (module) => (layoutChecks = module),
    (error: unknown) => {
      loadingChecks = null;
      reportChecks(error);
      throw error;
    }
  );
  return loadingChecks;
}

function layoutScreen(): LayoutScreen | null {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  return layoutChecks?.layoutScreenOf(activeLayoutId, layout) ?? null;
}

registerDesignRenamer(() => import('./designRename').then((module) => module.designRenamer));
registerItemManager(() => import('./itemManager').then((module) => module.itemManager));
registerBinDesignMaker(() =>
  import('@/shell/layoutExport').then((module) => module.binDesignMaker)
);
// The split loads with the first baseplate read, so the baseplate planner stays out of the startup chunk.
registerPlateSplit(() => import('./plateSplit').then((module) => module.plateSplit));
registerMergeCheck(() =>
  import('@/shell/AskAi/adapters/mergeCheck').then((module) => module.mergeCheck)
);

const layoutAdapter: AskAiAdapter = {
  place: () =>
    useSelectionStore.getState().selectedBinIds.length > 0 ? 'app/layout/bin' : 'app/layout',
  openDesign: () => null,
  // A load that failed runs again with the next use.
  ready: () =>
    loadLayoutChecks().then(
      () => undefined,
      () => undefined
    ),
  onScreen: () => layoutChecks?.layoutOnScreen(layoutScreen()),
  layoutScreen,
  seeLayout: async (signal) => (await import('./layoutShot')).takeLayoutShot(signal),
  check: async () => {
    const { activeLayoutId, layout } = useLayoutStore.getState();
    if (!isRealLayoutId(activeLayoutId)) throw new CheckUnavailable();
    const { checkLayoutOnScreen } = await loadLayoutChecks();
    return checkLayoutOnScreen(layout);
  },
  loadLayoutCheck: () =>
    loadLayoutChecks().then(
      (module) => module.checkLayoutChange,
      () => undefined
    ),
  prepareChange: async (call) =>
    isExport(call.name) ? (await import('./layoutExportCall')).prepareLayoutExportCall(call) : null,
  applyChange: async (call, _mutations, signal) =>
    (await import('./layoutExportCall')).applyLayoutExportCall(call, signal),
  preview: (call) => layoutPreview.call((module) => module.showLayoutPreview(call)),
  // Inside the call when the ghosts show: Apply writes the layout in its next line.
  clearPreview: () => layoutPreview.callIfStarted((module) => module.endLayoutPreview()),
  situation: {
    subscribe: followStores(useLayoutStore, useHalfGridModeStore),
    get: layoutSituation,
    subject: () => useLayoutStore.getState().layout,
    fits: (id) => (id !== 'fillRest' && id !== 'add') || hasRoom(useLayoutStore.getState().layout),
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
