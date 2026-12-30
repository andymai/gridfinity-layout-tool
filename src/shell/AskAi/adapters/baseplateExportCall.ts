import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { OpenExportData } from '@/agent/contract/openExport';
import { UNSAVED_LAYOUT, openedExport, prepareBaseplateExport } from '@/agent/reader/openExport';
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
import { engineRefusal } from '@/shell/AskAi/adapters/engineProblem';
import { exportButtonPlace } from './exportButtonPlace';

const OTHER_LAYOUT =
  'Nothing opened: the reader opened another layout before pressing the button. Call open_export again for the baseplate that is open now.';
const CHANGED =
  'Nothing opened: the baseplate changed after the card showed, so the export window would differ from the card. Call open_export again.';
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
    overBed: tiling.bedOverages,
  };
}

function pageRefusal(input: unknown): OpenExportData | null {
  const page = useBaseplatePageStore.getState();
  if (isPreviewShowing(page)) return { outcome: 'refused', reason: PREVIEW };
  return engineRefusal('baseplate', input, page.wasmStatus);
}

function prepareOnPage(input: unknown): PreparedExport {
  if (!isRealLayoutId(useLayoutStore.getState().activeLayoutId)) {
    return { kind: 'refused', data: { outcome: 'refused', reason: UNSAVED_LAYOUT } };
  }
  const refusal = pageRefusal(input);
  if (refusal !== null) return { kind: 'refused', data: refusal };
  return prepareBaseplateExport(baseplateExportFacts(), input);
}

export function prepareBaseplateExportCall(call: BrowserCall): PreparedCall {
  const prepared = prepareOnPage(call.input);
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
  const prepared = prepareOnPage(data.input);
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
  return openedExport(planned, exportButtonPlace());
}
