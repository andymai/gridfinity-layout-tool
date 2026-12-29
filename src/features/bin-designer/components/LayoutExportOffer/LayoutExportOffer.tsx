import { useState } from 'react';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';

export interface LayoutExportOfferProps {
  readonly count: number;
  readonly onOpen: () => Promise<void>;
}

export function LayoutExportOffer({ count, onOpen }: LayoutExportOfferProps) {
  const t = useTranslation();
  const [busy, setBusy] = useState(false);

  const handleClick = (): void => {
    setBusy(true);
    void onOpen().finally(() => setBusy(false));
  };

  return (
    <div className="mt-4 w-full rounded-lg border border-stroke-subtle bg-surface-secondary p-4">
      <p className="text-sm text-balance text-content-secondary">
        {t('binDesigner.layoutExportOffer.message')}
      </p>
      <Button variant="primary" fullWidth disabled={busy} onClick={handleClick} className="mt-3">
        {t('binDesigner.layoutExportOffer.action', { count })}
      </Button>
    </div>
  );
}
