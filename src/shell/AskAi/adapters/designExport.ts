import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { OpenExportData } from '@/agent/contract/openExport';
import { openedExport, prepareExport } from '@/agent/reader/openExport';
import type { ExportFacts, PreparedExport, SizeFacts } from '@/agent/reader/openExport';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import type { ExportCallData } from '@/features/ask-ai/utils/exportCalls';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { DesignerState } from '@/features/bin-designer/types';
import { planBatchExport } from '@/features/bin-designer/batchExport/batchPlan';
import { sizeEntries } from '@/features/bin-designer/batchExport/designEntries';
import { MAX_SIZE_SET, planSizeSet, sizeCount } from '@/features/bin-designer/batchExport/sizeSet';
import { DESIGNER_CONSTRAINTS, minHeightUnits } from '@/features/bin-designer/constants';
import { isEffectiveTile } from '@/features/bin-designer/types/base';
import { isDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { showsColors } from '@/features/bin-designer/utils/multiColorDesign';
import { hasMeshImprints } from '@/shared/generation/meshAsset';
import { binBedFit, binNeedsSplit } from '@/shared/utils/binSplitFit';
import { designLabelPlates } from '@/shared/utils/labelSocketPlan';
import { engineRefusal } from '@/shell/AskAi/adapters/engineProblem';
import { applyDesignsExportCall, prepareDesignsExportCall } from './designsExport';
import { exportButtonPlace } from './exportButtonPlace';

const OTHER_DESIGN =
  'Nothing opened: the reader opened another design before pressing the button. Call open_export again for the design that is open now.';
const CHANGED =
  'Nothing opened: the design or the print bed changed after the card showed, so the export window would differ from the card. Call open_export again.';
const PREVIEW =
  'Nothing opened: the bin designer shows a proposed change as a preview, and the export window downloads nothing until the reader applies or discards it. Tell the reader to do that, then call open_export again.';

const { MIN_DIMENSION, MAX_DIMENSION, DIMENSION_STEP, MAX_HEIGHT } = DESIGNER_CONSTRAINTS;

function sizeFacts(
  state: DesignerState,
  printBed: { widthMm: number; depthMm: number }
): SizeFacts {
  const { params, designName, exportFileNameConfig } = state;
  const { splitMode, printSettings } = useSettingsStore.getState().settings;
  return {
    height: params.height,
    side: { min: MIN_DIMENSION, max: MAX_DIMENSION, grain: DIMENSION_STEP },
    tall: { min: minHeightUnits(params.base, params.heightUnitMm), max: MAX_HEIGHT, grain: 0.01 },
    flat: isEffectiveTile(params.base),
    maxSizes: MAX_SIZE_SET,
    count: (ranges) => sizeCount(params, ranges),
    plan: (ranges, format) => {
      const set = planSizeSet(params, ranges, new Set(), printSettings.nozzleSizeMm);
      const entries = sizeEntries(set.sizes, designName, exportFileNameConfig);
      const { jobs } = planBatchExport(entries, { format, printBed, splitMode });
      const turned = set.footprints.filter((footprint) => footprint.turned).length;
      return {
        bins: jobs.length,
        turned: turned * set.heights.length,
        unbuildable: set.unbuildable.length,
        cut: jobs.filter(({ split }) => split !== null).length,
      };
    },
  };
}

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
    // The window's own choice: the maker's last tick, else a bin that fits lying diagonally prints whole.
    splitByDefault: offersSplit ? (state.ui.exportSplitChoice ?? !fit.diagonal) : null,
    sizes: sizeFacts(state, { widthMm: printBedSize, depthMm: printBedDepth ?? printBedSize }),
  };
}

const isDesigns = (input: unknown): boolean =>
  (input as { kind?: unknown } | null)?.kind === 'designs';

function prepareInDesigner(input: unknown): PreparedExport {
  const refusal: OpenExportData | null = isDesignPreviewActive()
    ? { outcome: 'refused', reason: PREVIEW }
    : engineRefusal('designer', input, useDesignerStore.getState().wasmStatus);
  if (refusal !== null) return { kind: 'refused', data: refusal };
  return prepareExport(exportFacts(), input);
}

export async function prepareExportCall(call: BrowserCall): Promise<PreparedCall> {
  // Saved designs export from the library, so the open design and its preview do not matter.
  if (isDesigns(call.input)) return prepareDesignsExportCall(call);
  const prepared = prepareInDesigner(call.input);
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
export async function applyExportCall(
  call: PreparedCall,
  signal?: AbortSignal
): Promise<OpenExportData> {
  const input = (call.data as ExportCallData | null)?.input;
  if (isDesigns(input)) return applyDesignsExportCall(call, signal);
  // From here to the window's setters nothing waits, so a Stop before this line opens nothing.
  signal?.throwIfAborted();
  const data = call.data as ExportCallData | null;
  const state = useDesignerStore.getState();
  if (
    data === null ||
    data.export === null ||
    state.itemKind !== 'bin' ||
    // A first save gives the design its id in the same session.
    (data.designId !== null && state.currentDesignId !== data.designId) ||
    state.designSession !== data.session
  ) {
    return { outcome: 'refused', reason: OTHER_DESIGN };
  }
  const prepared = prepareInDesigner(data.input);
  if (prepared.kind === 'refused') return prepared.data;
  const planned = prepared.export;
  if (JSON.stringify(planned) !== JSON.stringify(data.export)) {
    return { outcome: 'refused', reason: CHANGED };
  }
  if (state.exportFileNameConfig.format !== planned.format) {
    state.setExportFileNameConfig({ ...state.exportFileNameConfig, format: planned.format });
  }
  if (planned.sizes === undefined) state.setExportDialogOpen(true, planned.split ?? undefined);
  else {
    const { width, depth, height } = planned.sizes;
    state.openSizeExport({ width, depth, height });
  }
  return openedExport(planned, exportButtonPlace());
}
