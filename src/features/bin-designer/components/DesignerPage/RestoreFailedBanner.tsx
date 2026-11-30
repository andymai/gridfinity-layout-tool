import { Alert, AlertTriangleIcon, Button } from '@/design-system';
import { useTranslation } from '@/i18n';

interface RestoreFailedBannerProps {
  retrying: boolean;
  onRetry: () => void;
}

export function RestoreFailedBanner({ retrying, onRetry }: RestoreFailedBannerProps) {
  const t = useTranslation();
  return (
    <Alert
      intent="error"
      icon={<AlertTriangleIcon size="sm" />}
      className="items-center rounded-none border-x-0 border-t-0 px-4 py-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1">{t('binDesigner.restoreFailed')}</span>
        <Button variant="secondary" size="sm" loading={retrying} onClick={onRetry}>
          {t('binDesigner.retry')}
        </Button>
      </div>
    </Alert>
  );
}
