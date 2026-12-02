import { useShallow } from 'zustand/react/shallow';
import { Button, IconButton } from '@/design-system';
import { useTranslation } from '@/i18n';
import { IconSizes } from '@/shared/components/preview/previewIcons';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { getCompartmentCount } from '@/features/bin-designer/utils/compartments';

const ON = 'bg-accent text-on-accent hover:bg-accent';
const OFF = 'text-content-secondary hover:bg-surface-hover hover:text-content';

/** Shows every compartment's size in the 3D preview; nothing to show in a one-compartment bin. */
export function SizesToggle({
  compact,
  labelClass,
}: {
  readonly compact: boolean;
  readonly labelClass?: string;
}) {
  const t = useTranslation();
  const { showAll, setShowAll, many } = useDisplayedDesigner(
    useShallow((s) => ({
      showAll: s.ui.showAllCompartmentSizes,
      setShowAll: s.setShowAllCompartmentSizes,
      many: getCompartmentCount(s.params.compartments) > 1,
    }))
  );
  if (!many) return null;
  const common = {
    type: 'button' as const,
    touchTarget: false,
    onClick: () => setShowAll(!showAll),
    title: t('binDesigner.compartmentSizes.toggle'),
    'aria-label': t('binDesigner.compartmentSizes.toggleAria'),
  };
  return compact ? (
    <IconButton
      {...common}
      pressed={showAll}
      className={`flex items-center justify-center rounded-none min-w-[44px] min-h-[44px] p-2 transition-colors touch-manipulation ${showAll ? ON : OFF}`}
    >
      <IconSizes />
    </IconButton>
  ) : (
    <Button
      {...common}
      variant="ghost"
      size="sm"
      aria-pressed={showAll}
      className={`flex items-center gap-1 rounded-none px-2.5 py-1.5 text-label font-medium transition-colors min-h-[28px] touch-manipulation ${showAll ? ON : OFF}`}
    >
      <IconSizes />
      <span className={labelClass}>{t('binDesigner.compartmentSizes.short')}</span>
    </Button>
  );
}
