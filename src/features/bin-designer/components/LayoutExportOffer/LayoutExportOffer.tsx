import { useRef, useState } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { useViewStore } from '@/core/store/view';
import { Button } from '@/design-system';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { countOfferedBins } from '@/features/bin-designer/utils/layoutExportOffer';
import type { LayoutDownloads } from '@/features/bin-designer/utils/layoutExportOffer';
import { useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { useResponsive } from '@/shared/hooks/useResponsive';
import type { ExportFileFormat } from '@/shared/types/bin';

export interface LayoutExportOfferProps {
  readonly downloads: LayoutDownloads;
  readonly format: ExportFileFormat;
  readonly onLeave: () => void;
}

export function LayoutExportOffer({ downloads, format, onLeave }: LayoutExportOfferProps) {
  const t = useTranslation();
  const { isMobile } = useResponsive();
  const { navigateToPlanner } = useDesignerRouting();
  const count = useLayoutStore((s) => countOfferedBins(downloads, s));
  const [busy, setBusy] = useState(false);
  const message = useRef<HTMLParagraphElement>(null);
  if (isMobile || count === 0) return null;

  const handleOpen = async (): Promise<void> => {
    trackEvent('layout_export_offer', { action: 'clicked', bins: count });
    setBusy(true);
    const saved = await settleDesignSaves().finally(() => setBusy(false));
    // The card can leave during the save, also because the designer closed.
    if (message.current === null) return;
    if (!saved) {
      useToastStore.getState().addToast(t('header.saveFailed'), 'error');
      return;
    }
    onLeave();
    navigateToPlanner();
    useViewStore.getState().setLayoutExportOpen(true, format);
  };
  const handleClick = (): void => void handleOpen();

  return (
    <div className="mt-4 w-full rounded-lg border border-stroke-subtle bg-surface-secondary p-4">
      <p ref={message} className="text-sm text-balance text-content-secondary">
        {t('binDesigner.layoutExportOffer.message')}
      </p>
      <Button variant="primary" fullWidth disabled={busy} onClick={handleClick} className="mt-3">
        {t('binDesigner.layoutExportOffer.action', { count })}
      </Button>
    </div>
  );
}
