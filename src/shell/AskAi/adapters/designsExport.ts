import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { OpenExportData } from '@/agent/contract/openExport';
import { openedExport, prepareDesignsExport } from '@/agent/reader/openExport';
import type { DesignsExportFacts } from '@/agent/reader/openExport';
import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import { useSettingsStore } from '@/core/store/settings';
import { exportDataOf } from '@/features/ask-ai/utils/exportCalls';
import type { ExportCallData } from '@/features/ask-ai/utils/exportCalls';
import { listDesigns, useDesignerStore } from '@/features/bin-designer';
import type { SavedDesign } from '@/features/bin-designer';
import { planBatchExport } from '@/features/bin-designer/batchExport/batchPlan';
import { designEntry } from '@/features/bin-designer/batchExport/designEntries';
import { batchOpeningFormat } from '@/features/bin-designer/batchExport/openingFormat';

const CHANGED =
  'Nothing opened: the saved designs changed after the card showed, so the export window would differ from the card. Call open_export again.';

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

export async function prepareDesignsExportCall(call: BrowserCall): Promise<PreparedCall> {
  const prepared = prepareDesignsExport(await designsExportFacts(), call.input);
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
  const facts = await designsExportFacts();
  // From here to the store's setter nothing waits, so a Stop before this line opens nothing.
  signal?.throwIfAborted();
  const prepared = prepareDesignsExport(facts, data.input);
  if (prepared.kind === 'refused') return prepared.data;
  const planned = prepared.export;
  if (JSON.stringify(planned) !== JSON.stringify(data.export) || planned.designIds === undefined) {
    return { outcome: 'refused', reason: CHANGED };
  }
  useDesignerStore.getState().openBatchExport(planned.designIds, planned.format);
  return openedExport(planned);
}
