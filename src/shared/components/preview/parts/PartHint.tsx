import { useSettingsStore } from '@/core/store/settings';
import { useTranslation } from '@/i18n';
import { HintCard } from '@/shared/components/preview/bars/HintCard';
import { useResponsive } from '@/shared/hooks/useResponsive';

const HINT_ID = 'model-parts';

/** For good: the reader closed it, or knows how to select a part. */
export function endPartHint(): void {
  const { settings, updateSetting } = useSettingsStore.getState();
  if (settings.dismissedHints.includes(HINT_ID)) return;
  updateSetting('dismissedHints', [...settings.dismissedHints, HINT_ID]);
}

/** Says that the parts of the model can be clicked, until the first one is selected. */
export function PartHint() {
  const t = useTranslation();
  const { isTouchDevice } = useResponsive();
  const isOver = useSettingsStore((s) => s.settings.dismissedHints.includes(HINT_ID));
  if (isOver) return null;
  return (
    <HintCard closeLabel={t('common.dismiss')} onClose={endPartHint}>
      {t(isTouchDevice ? 'previewBar.tapPart' : 'previewBar.clickPart')}
    </HintCard>
  );
}
