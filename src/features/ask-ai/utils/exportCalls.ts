import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { PlannedExport } from '@/agent/reader/openExport';
import type { TFunction } from '@/i18n';
import type { AskAiMode } from './askAiMode';

export interface ExportCallData {
  readonly tool: 'export';
  /** The model's own input, which the button prepares again on the design as it is then. */
  readonly input: unknown;
  /** The open design that the card is for, and the designer's session that tells two unsaved designs apart. */
  readonly designId: string | null;
  readonly session: number | null;
  /** The open layout that a layout or baseplate export is for. */
  readonly layoutId?: string;
  /** Null when this browser could not prepare the export. */
  readonly export: PlannedExport | null;
}

export const isExportCall = (call: PreparedCall): boolean =>
  (call.data as { tool?: unknown } | null)?.tool === 'export';

export const exportDataOf = (call: PreparedCall): ExportCallData | null =>
  isExportCall(call) ? (call.data as ExportCallData) : null;

export function exportUnavailable(call: BrowserCall): PreparedCall {
  const data: ExportCallData = {
    tool: 'export',
    input: call.input,
    designId: null,
    session: null,
    export: null,
  };
  return { id: call.id, kind: 'change', title: '', preview: null, data, unavailable: true };
}

export function exportToolOf(call: PreparedCall): AskAiMode {
  const kind = (exportDataOf(call)?.input as { kind?: unknown } | null)?.kind;
  return kind === 'layout' || kind === 'baseplate' ? kind : 'designer';
}

export function exportElsewhereNote(tool: AskAiMode | null, t: TFunction): string {
  if (tool === 'layout') return t('askAi.export.layoutOnly', { tool: t('toolSwitcher.layout') });
  if (tool === 'baseplate') {
    return t('askAi.export.baseplateOnly', { tool: t('toolSwitcher.baseplateGenerator') });
  }
  return t('askAi.export.designerOnly', { tool: t('toolSwitcher.binDesigner') });
}

function unpreparedTitle(input: unknown, t: TFunction): string {
  const asked = input as { kind?: unknown; designIds?: unknown } | null | undefined;
  if (asked?.kind === 'layout') return t('layoutExport.title');
  if (asked?.kind === 'baseplate') return t('askAi.export.titleOpenBaseplate');
  if (asked?.kind === 'designs' && Array.isArray(asked.designIds)) {
    return t('binDesigner.batchExport.title', { count: asked.designIds.length });
  }
  return t('askAi.export.titleUnknown');
}

/** The card's title, which also names the row that replaces it. */
export function exportTitle(call: PreparedCall, t: TFunction): string {
  const data = exportDataOf(call);
  const planned = data?.export;
  if (planned === undefined || planned === null) return unpreparedTitle(data?.input, t);
  switch (planned.kind) {
    case 'labelPlates':
      return t('askAi.export.titlePlates', { name: planned.name });
    case 'layout':
      return t('askAi.export.titleLayout', { name: planned.name });
    case 'baseplate':
      return t('askAi.export.titleBaseplate', { name: planned.name });
    case 'designs':
      return t('binDesigner.batchExport.title', { count: planned.designIds?.length ?? 0 });
    case 'design':
      return planned.sizes === undefined
        ? t('askAi.export.titleDesign', { name: planned.name })
        : t('askAi.export.titleSizes', { name: planned.name });
  }
}
