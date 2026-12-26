import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { Report, SendReportData } from '@/agent/contract';
import { readReport, refusedReport } from '@/agent/reader/sendReport';
import { useSettingsStore } from '@/core/store/settings';
import type { TFunction } from '@/i18n';

export interface ReportCallData extends Report {
  readonly tool: 'report';
}

export const reportData = (call: PreparedCall): ReportCallData | null => {
  const data = call.data as { tool?: unknown } | null;
  return data?.tool === 'report' ? (call.data as ReportCallData) : null;
};

export const isReportCall = (call: PreparedCall): boolean => reportData(call) !== null;

// The privacy page promises that Ask AI sends PostHog nothing with this setting off.
const NOT_SHARING = refusedReport(
  'The setting Help improve suggestions is off in Settings, so Ask AI sends nothing to the developers. The reader can turn it on and ask again, or write in the Q&A forum.'
);
const NOT_ARRIVED = refusedReport(
  'The report did not arrive: the server did not take it. The reader can try again later, or write in the Q&A forum.'
);

const isSharing = (): boolean => useSettingsStore.getState().settings.analyticsEnabled;

export function prepareReportCall(call: BrowserCall, t: TFunction): PreparedCall {
  const base = {
    id: call.id,
    kind: 'change' as const,
    title: t('askAi.report.problem'),
    preview: null,
    data: null,
    unavailable: false,
  };
  const read = readReport(call.input);
  if ('refused' in read) return { ...base, settled: read.refused };
  if (!isSharing()) return { ...base, settled: NOT_SHARING };
  const data: ReportCallData = { tool: 'report', ...read.report };
  return {
    ...base,
    title: data.kind === 'problem' ? base.title : t('askAi.report.request'),
    data,
  };
}

export async function applyReportCall(
  call: PreparedCall,
  send: (callId: string, report: Report) => Promise<boolean>
): Promise<SendReportData> {
  const data = reportData(call);
  if (data === null) return NOT_ARRIVED;
  if (!isSharing()) return NOT_SHARING;
  const { kind, text } = data;
  return (await send(call.id, { kind, text })) ? { outcome: 'sent' } : NOT_ARRIVED;
}
