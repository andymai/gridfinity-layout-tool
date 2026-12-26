import type { PreparedCall } from '@/agent/client/session';
import { useTranslation } from '@/i18n';
import { reportData } from '../../utils/reportCalls';

interface AskAiReportProps {
  readonly call: PreparedCall;
}

/** Shows the text as it goes out, so that the reader sends no word that they did not see. */
export function AskAiReport({ call }: AskAiReportProps) {
  const t = useTranslation();
  const data = reportData(call);
  if (data === null) return null;
  return (
    <div className="space-y-2 border-t border-stroke-subtle px-3.5 py-3 text-sm">
      <div
        role="region"
        aria-label={t('askAi.report.eyebrow')}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the keyboard scrolls a long text only while it has the focus
        tabIndex={0}
        className="max-h-60 overflow-auto rounded-md bg-surface p-2.5 [overflow-wrap:anywhere] whitespace-pre-wrap text-content"
      >
        {data.text}
      </div>
      <p className="text-xs text-content-secondary">{t('askAi.report.note')}</p>
    </div>
  );
}
