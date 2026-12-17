import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { OpenExportData } from '@/agent/contract/openExport';
import { openedExport, prepareBaseplateExport } from '@/agent/reader/openExport';
import type { BaseplateExportFacts, PreparedExport } from '@/agent/reader/openExport';
import { migrateBaseplateParams } from '@/core/baseplateDefaults';
import { isRealLayoutId } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { useSettingsStore } from '@/core/store/settings';
import { exportDataOf } from '@/features/ask-ai/utils/exportCalls';
import type { ExportCallData } from '@/features/ask-ai/utils/exportCalls';
import {
  isPreviewShowing,
  useBaseplatePageStore,
} from '@/features/baseplate/store/baseplatePageStore';
import { layoutGenerationInput } from '@/features/baseplate/utils/layoutGenerationInput';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';

const OTHER_LAYOUT =
  'Nothing opened: the reader opened another layout before pressing the button. Call open_export again for the baseplate that is open now.';
const CHANGED =
  'Nothing opened: the baseplate changed after the card showed, so the export window would differ from the card. Call open_export again.';
// The card ties itself to the open layout's id, which an unsaved layout does not have.
const UNSAVED = 'No saved layout is open. Ask the reader to open the layout in the layout planner.';
const PREVIEW =
  'Nothing opened: the baseplate page shows a proposed change as a preview, and its export stays off until the reader applies or discards it. Tell the reader to do that, then call open_export again.';

/**
 * What the baseplate page's export window offers. The split comes from the
 * plate as the page plans it, not from the page's tiling, which a page that
 * just opened sets only after its first render.
 */
export function baseplateExportFacts(): BaseplateExportFacts {
  const { layout } = useLayoutStore.getState();
  const { nozzleSizeMm } = useSettingsStore.getState().settings.printSettings;
  const stored = migrateBaseplateParams(layout.baseplateParams);
  const input = layoutGenerationInput(layout, stored, nozzleSizeMm);
  const tiling = computeBaseplateTiling(input.params, input.bedWidthMm, input.bedDepthMm);
  const page = useBaseplatePageStore.getState();
  return {
    // The layout's name: a page that just opened links its library plate only after the card prepares.
    name: layout.name.slice(0, 100),
    savedFormat: page.exportFileNameConfig.format ?? 'stl',
    split: tiling.isSplit,
    splitChoice: page.splitExport,
    stack: stored.stackPrint?.enabled === true,
    overBed: tiling.bedOverages.length,
  };
}

export function prepareBaseplateExportCall(call: BrowserCall): PreparedCall {
  const prepared: PreparedExport = !isRealLayoutId(useLayoutStore.getState().activeLayoutId)
    ? { kind: 'refused', data: { outcome: 'refused', reason: UNSAVED } }
    : isPreviewShowing(useBaseplatePageStore.getState())
      ? { kind: 'refused', data: { outcome: 'refused', reason: PREVIEW } }
      : prepareBaseplateExport(baseplateExportFacts(), call.input);
  if (prepared.kind === 'refused') {
    return {
      id: call.id,
      kind: 'change',
      title: '',
      preview: null,
      data: null,
      unavailable: false,
      settled: prepared.data,
    };
  }
  const data: ExportCallData = {
    tool: 'export',
    input: call.input,
    designId: null,
    session: null,
    layoutId: useLayoutStore.getState().activeLayoutId ?? undefined,
    export: prepared.export,
  };
  return { id: call.id, kind: 'change', title: '', preview: null, data, unavailable: false };
}

/** Opens the baseplate page's export window with the card's choices, after the export prepares again on the live plate. */
export function applyBaseplateExportCall(call: PreparedCall, signal?: AbortSignal): OpenExportData {
  // From here to the window's setters nothing waits, so a Stop before this line opens nothing.
  signal?.throwIfAborted();
  const data = exportDataOf(call);
  if (
    data === null ||
    data.export === null ||
    data.layoutId === undefined ||
    useLayoutStore.getState().activeLayoutId !== data.layoutId
  ) {
    return { outcome: 'refused', reason: OTHER_LAYOUT };
  }
  if (isPreviewShowing(useBaseplatePageStore.getState())) {
    return { outcome: 'refused', reason: PREVIEW };
  }
  const prepared = prepareBaseplateExport(baseplateExportFacts(), data.input);
  if (prepared.kind === 'refused') return prepared.data;
  const planned = prepared.export;
  if (JSON.stringify(planned) !== JSON.stringify(data.export)) {
    return { outcome: 'refused', reason: CHANGED };
  }
  const page = useBaseplatePageStore.getState();
  if (page.exportFileNameConfig.format !== planned.format) {
    page.setExportFileNameConfig({ ...page.exportFileNameConfig, format: planned.format });
  }
  if (planned.split !== null && page.splitExport !== planned.split) {
    page.setSplitExport(planned.split);
  }
  page.setExportDialogOpen(true);
  return openedExport(planned);
}
