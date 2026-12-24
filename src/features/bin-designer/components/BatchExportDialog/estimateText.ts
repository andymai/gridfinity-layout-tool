import type { useTranslation } from '@/i18n';
import type { BatchEstimate } from '@/features/bin-designer/batchExport/batchEstimate';

export function estimateText(
  { seconds, downloadMb }: BatchEstimate,
  t: ReturnType<typeof useTranslation>
): string {
  const size = Math.max(1, Math.round(downloadMb));
  return seconds < 55
    ? t('binDesigner.batchExport.estimateSeconds', {
        time: Math.max(5, Math.ceil(seconds / 5) * 5),
        size,
      })
    : t('binDesigner.batchExport.estimateMinutes', { time: Math.ceil(seconds / 60), size });
}
