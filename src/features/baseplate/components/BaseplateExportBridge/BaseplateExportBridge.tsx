import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';

export interface BaseplateExportBridgeProps {
  onPlaceBins: () => void;
}

export function BaseplateExportBridge({ onPlaceBins }: BaseplateExportBridgeProps) {
  const t = useTranslation();
  return (
    <div className="mt-4 w-full rounded-lg border border-stroke-subtle bg-surface-secondary p-4">
      <p className="text-sm text-balance text-content-secondary">
        {t('baseplate.exportBridge.message')}
      </p>
      <Button variant="primary" fullWidth onClick={onPlaceBins} className="mt-3">
        {t('baseplate.exportBridge.action')}
      </Button>
    </div>
  );
}
