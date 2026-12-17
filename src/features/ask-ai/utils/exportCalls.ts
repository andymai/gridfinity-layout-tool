import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { PlannedExport } from '@/agent/reader/openExport';
import type { TFunction } from '@/i18n';

/** What an export card carries to the card and to its button. */
export interface ExportCallData {
  readonly tool: 'export';
  /** The model's own input, which the button prepares again on the design as it is then. */
  readonly input: unknown;
  /** The open design that the card is for, and the designer's session that tells two unsaved designs apart. */
  readonly designId: string | null;
  readonly session: number | null;
  /** Null when this browser could not prepare the export. */
  readonly export: PlannedExport | null;
}

export const isExportCall = (call: PreparedCall): boolean =>
  (call.data as { tool?: unknown } | null)?.tool === 'export';

export const exportDataOf = (call: PreparedCall): ExportCallData | null =>
  isExportCall(call) ? (call.data as ExportCallData) : null;

/** An export that the tool on screen could not prepare. */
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

/** The card's title, which also names the row that replaces it. */
export function exportTitle(call: PreparedCall, t: TFunction): string {
  const planned = exportDataOf(call)?.export;
  if (planned === undefined || planned === null) return t('askAi.export.titleUnknown');
  return planned.kind === 'labelPlates'
    ? t('askAi.export.titlePlates', { name: planned.name })
    : t('askAi.export.titleDesign', { name: planned.name });
}
