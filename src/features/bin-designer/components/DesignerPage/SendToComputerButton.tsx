import { useEffect, useRef, useState } from 'react';
import { createLogger } from '@/core/logger';
import { useToastStore } from '@/core/store/toast';
import { Button } from '@/design-system';
import { useDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import { watchLeaving } from '@/shared/pwa/pageLeave';
import { isChunkLoadError, recoverStaleBundle } from '@/shared/pwa/staleRecovery';

const logger = createLogger('SendDesign');
const loadSender = () => watchLeaving(import('@/features/bin-designer/utils/sendDesign'));

export function SendToComputerButton() {
  const t = useTranslation();
  const previewActive = useDesignPreviewActive();
  const sending = useRef(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void loadSender()
      .catch(() => undefined) // The tap loads the code again and reports the error.
      .finally(() => setLoading(false));
  }, []);

  const handleClick = (): void => {
    if (sending.current) return;
    sending.current = true;
    void loadSender()
      .then(({ sendDesign }) => sendDesign(t))
      .catch((error: unknown) => {
        logger.warn('Design was not sent', { error: String(error) });
        trackEvent('design_sent', { outcome: 'failed' });
        useToastStore.getState().addToast(t('community.publish.error.generic'), 'error');
        if (isChunkLoadError(error)) void recoverStaleBundle('send_design_chunk_load');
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
      disabled={loading || previewActive}
      title={previewActive ? t('binDesigner.preview.applyOrDiscardFirst') : undefined}
      className="text-accent"
    >
      {t('binDesigner.sendToComputer.action')}
    </Button>
  );
}
