import { z } from 'zod';

export { SEND_REPORT } from './toolNames';

export const REPORT_KINDS = ['problem', 'request'] as const;
export const REPORT_TEXT_MAX = 1000;

// oxlint-disable-next-line no-control-regex -- stripping control bytes is the point
const CONTROL = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

export const sendReportInput = z
  .object({
    kind: z
      .enum(REPORT_KINDS)
      .describe('problem: something is broken or wrong. request: something that the app lacks.'),
    // The card and the server parse with this field, so the reader sees the text that goes out.
    text: z
      .string()
      .overwrite((text) => text.replace(CONTROL, ''))
      .trim()
      .min(1)
      .max(REPORT_TEXT_MAX)
      .describe(
        `The report, ${REPORT_TEXT_MAX} characters at most: what the reader did, what happened and what they expected, or what they want and why.`
      ),
  })
  .strict();
export type Report = z.infer<typeof sendReportInput>;

export const sendReportData = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('sent') }).strict(),
  z
    .object({
      outcome: z.literal('refused'),
      reason: z.string().max(400),
      /** The reader clicked Send, so the chat keeps a row that says it was not sent. */
      tried: z.literal(true).optional(),
    })
    .strict(),
  /** No clear answer came back: the report may have arrived, so nothing sends it again. */
  z.object({ outcome: z.literal('unconfirmed') }).strict(),
]);
export type SendReportData = z.infer<typeof sendReportData>;

export const SEND_REPORT_DECLINED =
  'The reader chose not to send the report, so nothing was sent. Do not offer it again in this chat.';
export const SEND_REPORT_UNAVAILABLE =
  'The app could not show the report. Nothing was sent. An app that was open since before an update does not have this step yet, so tell the reader to reload the page and ask again.';

export function formatSendReport(data: SendReportData): string {
  if (data.outcome === 'refused') {
    return `The app refused this: ${JSON.stringify(data.reason)}. Nothing was sent, so never say that it was.`;
  }
  if (data.outcome === 'unconfirmed') {
    return 'The reader clicked Send, but the app could not confirm that the report arrived. Say that in one line. A second report could be a copy of it, so write one only when the reader asks for it.';
  }
  return 'The reader sent the report, and the developers read it next to this chat. They cannot reply to it, so promise no answer, fix or date. Say in one line that it was sent.';
}
