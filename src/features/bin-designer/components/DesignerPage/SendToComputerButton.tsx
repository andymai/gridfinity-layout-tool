import { useEffect, useRef } from 'react';
import { useToastStore } from '@/core/store/toast';
import { Button } from '@/design-system';
import { useDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';

const loadSender = () => import('@/features/bin-designer/utils/sendDesign');

export function SendToComputerButton() {
  const t = useTranslation();
  const previewActive = useDesignPreviewActive();
  const sending = useRef(false);

  useEffect(() => {
    loadSender().catch(() => undefined);
  }, []);

  const handleClick = (): void => {
    if (sending.current) return;
    sending.current = true;
    void loadSender()
      .then(({ sendDesign }) => sendDesign(t))
      .catch(() => {
        trackEvent('design_sent', { outcome: 'failed' });
        useToastStore.getState().addToast(t('community.detail.shareFailed'), 'error');
      })
      .finally(() => {
        sending.current = false;
      });
  };

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={handleClick}
      disabled={previewActive}
      title={previewActive ? t('binDesigner.preview.applyOrDiscardFirst') : undefined}
      className="text-accent"
    >
      {t('binDesigner.sendToComputer.action')}
    </Button>
  );
}
