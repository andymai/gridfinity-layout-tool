import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';

export interface BinExportBridgeProps {
  onPlaceBin: () => void;
}

export function BinExportBridge({ onPlaceBin }: BinExportBridgeProps) {
  const t = useTranslation();
  return (
    <div className="mt-4 w-full rounded-lg border border-stroke-subtle bg-surface-secondary p-4">
      <p className="text-sm text-balance text-content-secondary">
        {t('binDesigner.exportBridge.message')}
      </p>
      <Button variant="primary" fullWidth onClick={onPlaceBin} className="mt-3">
        {t('binDesigner.exportBridge.action')}
      </Button>
    </div>
  );
}
