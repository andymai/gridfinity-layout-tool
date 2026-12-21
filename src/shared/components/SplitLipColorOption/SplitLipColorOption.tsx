import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store';
import { CheckboxRow } from '@/design-system';
import { useTranslation } from '@/i18n';

export function SplitLipColorOption() {
  const t = useTranslation();
  const { checked, updateSetting } = useSettingsStore(
    useShallow((state) => ({
      checked: state.settings.extendLipColorAcrossSplits,
      updateSetting: state.updateSetting,
    }))
  );
  return (
    <div>
      <CheckboxRow
        label={t('splitMode.extendLipColor')}
        checked={checked}
        onChange={(next) => updateSetting('extendLipColorAcrossSplits', next)}
      />
      <p className="text-label text-content-tertiary">{t('splitMode.extendLipColorHint')}</p>
    </div>
  );
}
