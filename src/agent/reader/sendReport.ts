import { REPORT_TEXT_MAX, sendReportInput } from '../contract/sendReport';
import type { Report, SendReportData } from '../contract/sendReport';
import { problemFields } from './problemFields';

export type RefusedReport = Extract<SendReportData, { readonly outcome: 'refused' }>;

export const refusedReport = (reason: string): RefusedReport => ({
  outcome: 'refused',
  reason: reason.slice(0, 400),
});

export function readReport(
  input: unknown
): { readonly report: Report } | { readonly refused: SendReportData } {
  const parsed = sendReportInput.safeParse(input);
  if (parsed.success) return { report: parsed.data };
  return {
    refused: refusedReport(
      `A report takes kind, which is "problem" or "request", and text of 1 to ${REPORT_TEXT_MAX} characters, and nothing else.${problemFields(parsed.error)}`
    ),
  };
}
