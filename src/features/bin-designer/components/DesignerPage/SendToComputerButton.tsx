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
  const sender = useRef<Awaited<ReturnType<typeof loadSender>> | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    loadSender().then(
      (loaded) => {
        sender.current = loaded;
      },
      () => undefined
    );
  }, []);

  const start = async (): Promise<void> => {
    const { sendDesign } = sender.current ?? (await loadSender());
    await sendDesign(t);
  };

  const handleClick = (): void => {
    if (sending.current) return;
    sending.current = true;
    void start()
      .catch(() => {
        trackEvent('design_sent', { outcome: 'failed' });
        useToastStore.getState().addToast(t('binDesigner.sendToComputer.failed'), 'error');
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
