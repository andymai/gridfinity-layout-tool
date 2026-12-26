import { Button } from '@/design-system';
import { CheckIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';

interface PrintedMarkProps {
  printed: number;
  total: number;
  onToggle: () => void;
}

export function PrintedMark({ printed, total, onToggle }: PrintedMarkProps) {
  const t = useTranslation();
  const done = total > 0 && printed >= total;
  const label = done ? t('print.row.unmarkPrinted') : t('print.row.markPrinted');

  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      aria-pressed={done}
      aria-label={label}
      title={label}
      className={`h-6 px-1.5 tabular-nums ${done ? 'text-success' : 'text-content-tertiary'}`}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
      }}
    >
      <CheckIcon size="xs" />
      {printed}/{total}
    </Button>
  );
}
