import type { PreparedCall } from '@/agent/client/session';
import { useTranslation } from '@/i18n';
import { exportDataOf } from '../../utils/exportCalls';

export interface AskAiExportCardProps {
  readonly call: PreparedCall;
}

export function AskAiExportCard({ call }: AskAiExportCardProps) {
  const t = useTranslation();
  const planned = exportDataOf(call)?.export ?? null;
  if (planned === null) {
    return (
      <p className="border-t border-stroke-subtle px-3.5 py-3 text-sm text-content-secondary">
        {t('askAi.export.unavailable')}
      </p>
    );
  }
  return (
    <div className="border-t border-stroke-subtle px-3.5 py-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-content-tertiary">{t('export.format')}</dt>
        <dd className="font-medium text-content">{planned.format.toUpperCase()}</dd>
        {planned.kind === 'labelPlates' ? (
          <>
            <dt className="text-content-tertiary">{t('binDesigner.plates.title')}</dt>
            <dd className="text-content">{planned.plates ?? 0}</dd>
          </>
        ) : planned.kind === 'layout' ? (
          <>
            <dt className="text-content-tertiary">{t('askAi.export.bins')}</dt>
            <dd className="text-content">{planned.bins ?? 0}</dd>
            {(planned.skipped ?? 0) > 0 && (
              <>
                <dt className="text-content-tertiary">{t('askAi.export.notLinked')}</dt>
                <dd className="text-content">{planned.skipped}</dd>
              </>
            )}
          </>
        ) : (
          <>
            <dt className="text-content-tertiary">{t('askAi.export.pieces')}</dt>
            <dd className="text-content">
              {planned.stacked === true
                ? t('askAi.export.stacked')
                : planned.split === true
                  ? t('binDesigner.splitToFitBed')
                  : t('askAi.export.whole')}
            </dd>
          </>
        )}
      </dl>
      <p className="mt-2 text-xs text-content-tertiary">{t('askAi.export.note')}</p>
    </div>
  );
}
