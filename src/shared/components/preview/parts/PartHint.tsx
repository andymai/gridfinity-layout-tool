import { useTranslation } from '@/i18n';
import { HintCard } from '@/shared/components/preview/bars/HintCard';
import { endPartHint, usePartHintIsOver } from '@/shared/components/preview/parts/partHintState';
import { useResponsive } from '@/shared/hooks/useResponsive';

/** Says that the parts of the model can be clicked, until the first one is selected. */
export function PartHint() {
  const t = useTranslation();
  const { isTouchDevice } = useResponsive();
  if (usePartHintIsOver()) return null;
  return (
    <HintCard closeLabel={t('common.dismiss')} onClose={endPartHint}>
      {t(isTouchDevice ? 'previewBar.tapPart' : 'previewBar.clickPart')}
    </HintCard>
  );
}
