import { useStore } from 'zustand';
import { useTranslation } from '@/i18n';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { AskAiIcon } from '@/shared/components/preview/bars/AskAiIcon';
import type { PreviewTool } from '@/shared/components/preview/bars/ToolBar';
import { ToolBar } from '@/shared/components/preview/bars/ToolBar';
import type { MeasureStore } from '@/shared/components/preview/measure/measureStore';
import { IconMeasure, IconSelect } from '@/shared/components/preview/previewIcons';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { PlateMeasureOverlay } from './PlateMeasure';

interface PlateToolBarProps {
  readonly measure: MeasureStore;
  /** Also closes the cut panel where only one of the two fits. */
  readonly onMeasure: () => void;
  /** A click on the plate can select a part of it. */
  readonly canPick: boolean;
  /** The bar of a selected part shows. */
  readonly partSelected: boolean;
}

export function PlateToolBar({ measure, onMeasure, canPick, partSelected }: PlateToolBarProps) {
  const t = useTranslation();
  const { isMobile } = useResponsive();
  const ask = useAskAiEntry((s) => s.ask);
  const measuring = useStore(measure.state, (s) => s.active);
  const select = useBaseplatePageStore((s) => s.setSelectedPart);

  const tools: PreviewTool[] = [
    ...(canPick
      ? [
          {
            id: 'select',
            label: t('binDesigner.select'),
            icon: <IconSelect />,
            active: true,
            onPress: () => select(null),
          },
        ]
      : []),
    {
      id: 'measure',
      label: t('binDesigner.measure.short'),
      icon: <IconMeasure />,
      active: false,
      onPress: onMeasure,
    },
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
      {measuring ? <PlateMeasureOverlay docked store={measure} /> : null}
    </ToolBar>
  );
}
