import type { ReactNode } from 'react';
import type { PreparedCall } from '@/agent/client/session';
import type { PlannedExport } from '@/agent/reader/openExport';
import { useTranslation } from '@/i18n';
import type { TFunction, Translations } from '@/i18n';
import { exportDataOf } from '../../utils/exportCalls';

type Range = { readonly from: number; readonly to: number; readonly step: number };

const AXES: readonly {
  readonly axis: 'width' | 'depth' | 'height';
  readonly label: keyof Translations;
}[] = [
  { axis: 'width', label: 'common.width' },
  { axis: 'depth', label: 'common.depth' },
  { axis: 'height', label: 'common.height' },
];

const rangeText = ({ from, to, step }: Range, t: TFunction): string =>
  from === to ? String(from) : t('askAi.export.range', { from, to, step });

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <>
      <dt className="text-content-tertiary">{label}</dt>
      <dd className="text-content">{children}</dd>
    </>
  );
}

function ManyRows({ planned, t }: { readonly planned: PlannedExport; readonly t: TFunction }) {
  const { sizes } = planned;
  if (sizes === undefined) {
    return (
      <>
        <Row label={t('binDesigner.savedDesigns')}>{planned.designs ?? 0}</Row>
        {(planned.skipped ?? 0) > 0 && (
          <Row label={t('askAi.export.leftOut')}>{planned.skipped}</Row>
        )}
      </>
    );
  }
  return (
    <>
      {AXES.map(({ axis, label }) => (
        <Row key={axis} label={t(label)}>
          {rangeText(sizes[axis], t)}
        </Row>
      ))}
      <Row label={t('askAi.export.sizeBins')}>{sizes.bins}</Row>
    </>
  );
}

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
        {planned.kind === 'designs' || planned.sizes !== undefined ? (
          <ManyRows planned={planned} t={t} />
        ) : planned.kind === 'labelPlates' ? (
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
      {planned.sizes !== undefined && planned.sizes.unbuildable > 0 && (
        <p className="mt-2 text-xs text-content-secondary">
          {t('askAi.export.unbuildable', { count: planned.sizes.unbuildable })}
        </p>
      )}
      <p className="mt-2 text-xs text-content-tertiary">{t('askAi.export.note')}</p>
    </div>
  );
}
