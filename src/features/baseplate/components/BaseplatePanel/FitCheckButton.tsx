import { RulerIcon } from '@/design-system/Icon';
import { SampleExportButton } from '@/shared/components/SampleExportButton';
import { useTranslation } from '@/i18n';
import {
  useFitCheckExport,
  FIT_CHECK_BASE_NAME,
} from '@/features/baseplate/hooks/useFitCheckExport';
import { fitCheckExtension } from '@/features/baseplate/utils/fitCheckExport';

export function FitCheckButton() {
  const t = useTranslation();
  const { available, ...sample } = useFitCheckExport();
  if (!available) return null;
  return (
    <div className="px-3 pt-2">
      <SampleExportButton
        {...sample}
        defaultBaseName={FIT_CHECK_BASE_NAME}
        extensionFor={fitCheckExtension}
        label={t('baseplate.fitCheck.button')}
        leftIcon={<RulerIcon className="h-4 w-4" />}
        dialogTitle={t('baseplate.fitCheck.dialogTitle')}
        dialogDescription={t('baseplate.fitCheck.dialogDescription')}
        exportCompleteMessage={t('baseplate.fitCheck.exportComplete')}
      />
    </div>
  );
}
