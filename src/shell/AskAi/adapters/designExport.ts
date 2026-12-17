import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { OpenExportData } from '@/agent/contract/openExport';
import { prepareExport } from '@/agent/reader/openExport';
import type { ExportFacts, PreparedExport } from '@/agent/reader/openExport';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import type { ExportCallData } from '@/features/ask-ai/utils/exportCalls';
import { useDesignerStore } from '@/features/bin-designer/store';
import { isDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { showsColors } from '@/features/bin-designer/utils/multiColorDesign';
import { hasMeshImprints } from '@/shared/generation/meshAsset';
import { binBedFit, binNeedsSplit } from '@/shared/utils/binSplitFit';
import { designLabelPlates } from '@/shared/utils/labelSocketPlan';

const OTHER_DESIGN =
  'Nothing opened: the reader opened another design before pressing the button. Call open_export again for the design that is open now.';
const CHANGED =
  'Nothing opened: the design or the print bed changed after the card showed, so the export window would differ from the card. Call open_export again.';
const PREVIEW =
  'Nothing opened: the bin designer shows a proposed change as a preview, and the export window downloads nothing until the reader applies or discards it. Tell the reader to do that, then call open_export again.';

/** What the export window offers for the open bin design, from the stores that it reads. */
export function exportFacts(): ExportFacts | null {
  const state = useDesignerStore.getState();
  if (state.itemKind !== 'bin') return null;
  const { params } = state;
  // The bed of the open layout, as the export window reads it (`useLayoutPrintBed`).
  const { printBedSize, printBedDepth } = useLayoutStore.getState().layout;
  const fit = binBedFit(params, printBedSize, printBedDepth);
  const offersSplit =
    params.splitToFitBed !== false && (binNeedsSplit(params, fit) || fit.diagonal);
  const nozzleSizeMm = useSettingsStore.getState().settings.printSettings.nozzleSizeMm;
  return {
    name: state.designName.slice(0, 100),
    savedFormat: state.exportFileNameConfig.format ?? 'stl',
    colors: showsColors(params),
    imprints: hasMeshImprints(params),
    plates: designLabelPlates(params, nozzleSizeMm).length,
    // The window's own choice: a bin that fits lying diagonally prints whole.
    splitByDefault: offersSplit ? !fit.diagonal : null,
  };
}

export function prepareExportCall(call: BrowserCall): PreparedCall {
  const prepared: PreparedExport = isDesignPreviewActive()
    ? { kind: 'refused', data: { outcome: 'refused', reason: PREVIEW } }
    : prepareExport(exportFacts(), call.input);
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
  const { currentDesignId, designSession } = useDesignerStore.getState();
  const data: ExportCallData = {
    tool: 'export',
    input: call.input,
    designId: currentDesignId,
    session: designSession,
    export: prepared.export,
  };
  return { id: call.id, kind: 'change', title: '', preview: null, data, unavailable: false };
}

/** Opens the export window with the card's choices, after the export prepares again on the live design. */
export function applyExportCall(call: PreparedCall, signal?: AbortSignal): OpenExportData {
  // From here to the window's setters nothing waits, so a Stop before this line opens nothing.
  signal?.throwIfAborted();
  const data = call.data as ExportCallData | null;
  const state = useDesignerStore.getState();
  if (
    data === null ||
    data.export === null ||
    state.itemKind !== 'bin' ||
    state.currentDesignId !== data.designId ||
    state.designSession !== data.session
  ) {
    return { outcome: 'refused', reason: OTHER_DESIGN };
  }
  if (isDesignPreviewActive()) return { outcome: 'refused', reason: PREVIEW };
  const prepared = prepareExport(exportFacts(), data.input);
  if (prepared.kind === 'refused') return prepared.data;
  const planned = prepared.export;
  if (JSON.stringify(planned) !== JSON.stringify(data.export)) {
    return { outcome: 'refused', reason: CHANGED };
  }
  if (state.exportFileNameConfig.format !== planned.format) {
    state.setExportFileNameConfig({ ...state.exportFileNameConfig, format: planned.format });
  }
  state.setExportDialogOpen(true, planned.split ?? undefined);
  return {
    outcome: 'opened',
    kind: planned.kind,
    name: planned.name,
    format: planned.format,
    split: planned.split,
    ...(planned.plates === undefined ? {} : { plates: planned.plates }),
  };
}
