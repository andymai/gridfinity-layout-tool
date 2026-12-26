import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { Report, SendReportData } from '@/agent/contract';
import { readReport, refusedReport } from '@/agent/reader/sendReport';
import { useSettingsStore } from '@/core/store/settings';
import type { TFunction } from '@/i18n';
import type { ReportDelivery } from './askAiChat';

export interface ReportCallData extends Report {
  readonly tool: 'report';
}

export const reportData = (call: PreparedCall): ReportCallData | null => {
  const data = call.data as { tool?: unknown } | null;
  return data?.tool === 'report' ? (call.data as ReportCallData) : null;
};

export const isReportCall = (call: PreparedCall): boolean => reportData(call) !== null;

// An answer after a tool result links only to this site, so name a control and not the forum.
const BY_HAND =
  'or click Feedback in the header of the app, which opens the issue tracker. On a narrow screen, it is in the More links menu.';

// The privacy page promises that Ask AI sends PostHog nothing with this setting off.
const NOT_SHARING = refusedReport(
  `The setting Help improve suggestions is off in Settings, so Ask AI sends nothing to the developers. The reader can turn it on and ask again, ${BY_HAND}`
);
const NOT_ARRIVED: SendReportData = {
  ...refusedReport(
    `The report did not arrive: the server did not take it. The reader can try again later, ${BY_HAND}`
  ),
  tried: true,
};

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
  send: (callId: string, report: Report) => Promise<ReportDelivery>
): Promise<SendReportData> {
  const data = reportData(call);
  if (data === null) return NOT_ARRIVED;
  if (!isSharing()) return { ...NOT_SHARING, tried: true };
  const { kind, text } = data;
  const delivery = await send(call.id, { kind, text });
  return delivery === 'refused' ? NOT_ARRIVED : { outcome: delivery };
}
