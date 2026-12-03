import type { Cutout } from '@/features/bin-designer/types';
import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';

type SpacingChoice = 'bin' | 'apart' | 'overlap';

const CHOICES: SpacingChoice[] = ['bin', 'apart', 'overlap'];

interface CutoutSpacingChoiceProps {
  readonly cutout: Cutout;
  readonly onUpdate: (patch: Partial<Cutout>) => void;
  readonly disabled?: boolean;
}

/** Whether one cutout follows the bin's keep-apart rule, keeps apart, or may overlap. */
export function CutoutSpacingChoice({
  cutout,
  onUpdate,
  disabled = false,
}: CutoutSpacingChoiceProps) {
  const t = useTranslation();
  const value: SpacingChoice =
    cutout.keepApart === undefined ? 'bin' : cutout.keepApart ? 'apart' : 'overlap';
  const label = (choice: SpacingChoice): string => {
    switch (choice) {
      case 'bin':
        return t('binDesigner.cutouts.spacingBinDefault');
      case 'apart':
        return t('binDesigner.cutouts.spacingKeepApart');
      case 'overlap':
        return t('binDesigner.cutouts.spacingCanOverlap');
    }
  };
  return (
    <SegmentedControl
      size="sm"
      fullWidth
      aria-label={t('binDesigner.cutouts.section.spacing')}
      options={CHOICES.map((choice) => ({ value: choice, label: label(choice), disabled }))}
      value={value}
      onChange={(choice) =>
        onUpdate({ keepApart: choice === 'bin' ? undefined : choice === 'apart' })
      }
    />
  );
}
