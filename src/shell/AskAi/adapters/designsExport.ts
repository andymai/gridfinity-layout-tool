import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { OpenExportData } from '@/agent/contract/openExport';
import { openedExport, prepareDesignsExport } from '@/agent/reader/openExport';
import type { DesignsExportFacts, PreparedExport } from '@/agent/reader/openExport';
import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import { useSettingsStore } from '@/core/store/settings';
import { exportDataOf } from '@/features/ask-ai/utils/exportCalls';
import type { ExportCallData } from '@/features/ask-ai/utils/exportCalls';
import { listDesigns, useDesignerStore } from '@/features/bin-designer';
import type { SavedDesign } from '@/features/bin-designer';
import { planBatchExport } from '@/features/bin-designer/batchExport/batchPlan';
import { designEntry } from '@/features/bin-designer/batchExport/designEntries';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { batchOpeningFormat } from '@/features/bin-designer/batchExport/openingFormat';
import { exportButtonPlace } from './exportButtonPlace';

const CHANGED =
  'Nothing opened: the saved designs changed after the card showed, so the export window would differ from the card. Call open_export again.';
const UNSAVED =
  'Nothing opened: the edits to the open design did not save, so the export window would read older settings than the screen shows.';

export async function designsExportFacts(): Promise<DesignsExportFacts | null> {
  const listed = await listDesigns();
  if (!isOk(listed)) return null;
  const byId = new Map(listed.value.map((design) => [design.id as string, design]));
  const pick = (ids: readonly string[]): SavedDesign[] =>
    ids.flatMap((id) => {
      const design = byId.get(id);
      return design === undefined ? [] : [design];
    });
  // The bed of the open layout, as the window reads it (`useLayoutPrintBed`).
  const { printBedSize, printBedDepth } = useLayoutStore.getState().layout;
  const printBed = { widthMm: printBedSize, depthMm: printBedDepth ?? printBedSize };
  const { splitMode } = useSettingsStore.getState().settings;
  return {
    names: new Map(listed.value.map((design) => [design.id as string, design.name])),
    openingFormat: (ids) => batchOpeningFormat(pick(ids)),
    plan: (ids, format) => {
      const plan = planBatchExport(pick(ids).map(designEntry), { format, printBed, splitMode });
      return { ready: plan.jobs.length, skipped: plan.skipped.length };
    },
  };
}

// The window reads the library after the open design's edits save, so the card does too.
async function prepareStored(input: unknown): Promise<PreparedExport> {
  if (!(await settleDesignSaves())) {
    return { kind: 'refused', data: { outcome: 'refused', reason: UNSAVED } };
  }
  return prepareDesignsExport(await designsExportFacts(), input);
}

export async function prepareDesignsExportCall(call: BrowserCall): Promise<PreparedCall> {
  const prepared = await prepareStored(call.input);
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
    export: prepared.export,
  };
  return { id: call.id, kind: 'change', title: '', preview: null, data, unavailable: false };
}

export async function applyDesignsExportCall(
  call: PreparedCall,
  signal?: AbortSignal
): Promise<OpenExportData> {
  const data = exportDataOf(call);
  if (data === null || data.export === null) return { outcome: 'refused', reason: CHANGED };
  const prepared = await prepareStored(data.input);
  // From here to the store's setter nothing waits, so a Stop before this line opens nothing.
  signal?.throwIfAborted();
  if (prepared.kind === 'refused') return prepared.data;
  const planned = prepared.export;
  if (JSON.stringify(planned) !== JSON.stringify(data.export) || planned.designIds === undefined) {
    return { outcome: 'refused', reason: CHANGED };
  }
  useDesignerStore.getState().openBatchExport(planned.designIds, planned.format);
  return openedExport(planned, exportButtonPlace());
}
