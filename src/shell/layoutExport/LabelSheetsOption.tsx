import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store';
import { CheckboxRow } from '@/design-system';
import { useTranslation } from '@/i18n';

/** Whether each design's label plates get their own sheets in a layout export. */
export function LabelSheetsOption() {
  const t = useTranslation();
  const { perDesign, updateSetting } = useSettingsStore(
    useShallow((state) => ({
      perDesign: state.settings.labelSheets === 'perDesign',
      updateSetting: state.updateSetting,
    }))
  );
  return (
    <div>
      <CheckboxRow
        label={t('layoutExport.labelSheets.perDesign')}
        checked={perDesign}
        onChange={(next) => updateSetting('labelSheets', next ? 'perDesign' : 'mixed')}
      />
      <p className="text-label text-content-tertiary">{t('layoutExport.labelSheets.hint')}</p>
    </div>
  );
}
