import { useTranslation } from '@/i18n';
import type { PrintEstimate } from '@/shared/printSettings';
import { formatPrintTime } from '@/shared/printSettings/formatPrintTime';

interface EstimateLineProps {
  readonly estimate: Pick<PrintEstimate, 'printTimeMinutes' | 'gramsFilament'>;
  readonly withoutLid?: boolean;
}

export function EstimateLine({ estimate, withoutLid = false }: EstimateLineProps) {
  const t = useTranslation();
  const values = {
    time: formatPrintTime(estimate.printTimeMinutes),
    weight: Math.round(estimate.gramsFilament),
  };
  return (
    <p
      data-at-bottom=""
      className="rounded-md bg-surface-elevated/80 px-2 py-1 text-label tabular-nums text-content-secondary"
    >
      {withoutLid ? t('previewBar.estimateWithoutLid', values) : t('previewBar.estimate', values)}
    </p>
  );
}
