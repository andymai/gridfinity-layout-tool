import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/design-system';
import { PipetteIcon } from '@/design-system/Icon';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { trackBinTool } from '@/features/bin-designer/utils/binEvents';
import { useTranslation } from '@/i18n';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { AskAiIcon } from '@/shared/components/preview/bars/AskAiIcon';
import { DoneButton } from '@/shared/components/preview/bars/DoneButton';
import type { PreviewTool } from '@/shared/components/preview/bars/ToolBar';
import { ToolBar } from '@/shared/components/preview/bars/ToolBar';
import { IconMeasure, IconSelect } from '@/shared/components/preview/previewIcons';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { MeasureBar } from './MeasureOverlay';
import { useBannerCopy } from './useBannerCopy';

/** The bar at the bottom of the bin designer's 3D view, or the bar of the tool in use. */
export function DesignerToolBar({
  hasParts,
}: {
  /** The model has parts that a click can select. */
  readonly hasParts: boolean;
}) {
  const t = useTranslation();
  const { isMobile } = useResponsive();
  const ask = useAskAiEntry((s) => s.ask);
  const { measuring, colorTool, isMultiColor, partSelected, setMeasuring, setColorTool, letGo } =
    useDisplayedDesigner(
      useShallow((s) => ({
        measuring: s.ui.measure.active,
        colorTool: s.ui.colorTool,
        isMultiColor: s.params.featureColors.enabled,
        partSelected: s.ui.selectedPartKey !== null,
        setMeasuring: s.setMeasureActive,
        setColorTool: s.setColorTool,
        letGo: s.setSelectedPartKey,
      }))
    );

  const tools: PreviewTool[] = [
    ...(hasParts
      ? [
          {
            id: 'select',
            label: t('binDesigner.select'),
            icon: <IconSelect />,
            active: true,
            onPress: () => letGo(null),
          },
        ]
      : []),
    {
      id: 'measure',
      label: t('binDesigner.measure.short'),
      icon: <IconMeasure />,
      active: false,
      onPress: () => {
        trackBinTool('measure');
        setMeasuring(true);
      },
    },
    ...(isMultiColor
      ? [
          {
            id: 'recolor',
            label: t('previewBar.recolor'),
            icon: <PipetteIcon size="xs" />,
            active: false,
            onPress: () => setColorTool('eyedropper'),
          },
        ]
      : []),
    ...(ask
      ? [
          {
            id: 'ask',
            label: t('askAi.title'),
            icon: <AskAiIcon />,
            onPress: () => ask({ way: 'toolbar' }),
          },
        ]
      : []),
  ];

  return (
    <ToolBar tools={tools} isMobile={isMobile} givesWay={partSelected}>
      {measuring ? <MeasureBar /> : colorTool !== null && isMultiColor ? <RecolorBar /> : null}
    </ToolBar>
  );
}

function RecolorBar() {
  const t = useTranslation();
  const { colorTool, swapFirstZone, setColorTool, setPickerOverlay } = useDisplayedDesigner(
    useShallow((s) => ({
      colorTool: s.ui.colorTool,
      swapFirstZone: s.ui.swapFirstZone,
      setColorTool: s.setColorTool,
      setPickerOverlay: s.setPickerOverlay,
    }))
  );
  const copy = useBannerCopy(colorTool, swapFirstZone);
  return (
    <div className="flex items-center gap-2 pl-2 font-medium">
      <span className="min-w-0">{copy}</span>
      {colorTool === 'eyedropper' && (
        <Button
          size="sm"
          variant="ghost"
          touchTarget={false}
          className="h-7 shrink-0 whitespace-nowrap px-2 text-label pointer-coarse:min-h-[44px]"
          onClick={() => setColorTool('swap-pick-first')}
        >
          {t('previewBar.swapTwo')}
        </Button>
      )}
      <DoneButton
        onClick={() => {
          setPickerOverlay(null);
          setColorTool(null);
        }}
      />
    </div>
  );
}
