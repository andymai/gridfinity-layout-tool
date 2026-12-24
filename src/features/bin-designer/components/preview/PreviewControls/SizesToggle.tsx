import { useShallow } from 'zustand/react/shallow';
import { Button, IconButton } from '@/design-system';
import { useTranslation } from '@/i18n';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { IconSizes } from '@/shared/components/preview/previewIcons';
import { TOOLBAR_OFF, TOOLBAR_ON } from '@/shared/components/preview/toolbarStyles';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { getCompartmentCount } from '@/features/bin-designer/utils/compartments';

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
    onClick: () => {
      trackViewToolUsed('designer', 'sizes');
      setShowAll(!showAll);
    },
    title: t('binDesigner.compartmentSizes.toggle'),
    'aria-label': t('binDesigner.compartmentSizes.toggleAria'),
  };
  return compact ? (
    <IconButton
      {...common}
      pressed={showAll}
      className={`flex items-center justify-center rounded-none min-w-[44px] min-h-[44px] p-2 transition-colors touch-manipulation ${showAll ? TOOLBAR_ON : TOOLBAR_OFF}`}
    >
      <IconSizes />
    </IconButton>
  ) : (
    <Button
      {...common}
      variant="ghost"
      size="sm"
      aria-pressed={showAll}
      className={`flex items-center gap-1 rounded-none px-2.5 py-1.5 text-label font-medium transition-colors min-h-[28px] touch-manipulation ${showAll ? TOOLBAR_ON : TOOLBAR_OFF}`}
    >
      <IconSizes />
      <span className={labelClass}>{t('binDesigner.compartmentSizes.short')}</span>
    </Button>
  );
}
