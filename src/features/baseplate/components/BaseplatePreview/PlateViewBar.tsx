import type { RefObject } from 'react';
import { FILAMENT_COLORS } from '@/core/constants';
import { useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { trackSplitView, trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import type { ApartControl } from '@/shared/components/preview/bars/apartControl';
import { modelLook } from '@/shared/components/preview/bars/modelLook';
import type { FeatureListHandle } from '@/shared/components/preview/bars/ViewBar';
import { ViewBar } from '@/shared/components/preview/bars/ViewBar';
import { PreviewColorChoices } from '@/shared/components/preview/PreviewColorChoices';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { PlateFeatureList } from './PlateFeatureList';
import type { BaseplateViewState } from './useBaseplateViewState';

/** How far the plates of a stack go from each other in the view, in mm. */
const STACK_SEPARATION_MAX = 60;

interface PlateViewBarProps {
  readonly view: BaseplateViewState;
  readonly cutPanelShown: boolean;
  /** The cut's button also ends a measurement where only one of the two fits. */
  readonly onCutPress: () => void;
  /** Too large for the print bed, so it prints in pieces. Not for a stack of them. */
  readonly isSplit: boolean;
  /** Absent without a stack on screen. */
  readonly stack?: {
    readonly mm: number;
    readonly onSeparate: (mm: number) => void;
    readonly towers: readonly { readonly copies: number }[];
  };
  /** Absent while the plate shows settings that are not its own. */
  readonly features?: Omit<Parameters<typeof PlateFeatureList>[0], 'onLeave'>;
  readonly listHandle?: RefObject<FeatureListHandle | null>;
}

export function PlateViewBar({
  view,
  cutPanelShown,
  onCutPress,
  isSplit,
  stack,
  features,
  listHandle,
}: PlateViewBarProps) {
  const t = useTranslation();
  const { isMobile, isTouchDevice } = useResponsive();
  const color = useSettingsStore((s) => s.settings.baseplateFilamentColor);
  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const split = useBaseplatePageStore((s) => s.splitViewMode);
  const setSplit = useBaseplatePageStore((s) => s.setSplitViewMode);

  const apart: ApartControl = {
    parts: stack?.towers.some((tower) => tower.copies > 1)
      ? [
          {
            id: 'stack',
            name: t('baseplate.stackPrint.enable'),
            slide: {
              value: stack.mm,
              max: STACK_SEPARATION_MAX,
              unit: 'mm',
              together: t('previewBar.together'),
              apart: t('previewBar.apart'),
              action: t('baseplate.stackPrint.separationSlider'),
              onChange: stack.onSeparate,
            },
          },
        ]
      : [],
    ...(isSplit
      ? {
          pieces: {
            apart: split === 'exploded',
            onChange: (isApart: boolean) => {
              const next = isApart ? 'exploded' : 'assembled';
              trackSplitView('baseplate', split, next);
              setSplit(next);
            },
          },
        }
      : {}),
  };

  return (
    <ViewBar
      isMobile={isMobile}
      showKeys={!isTouchDevice}
      {...(view.isStartingView ? {} : { onReset: view.resetView })}
      views={{
        active: view.activePreset,
        onPreset: view.setCameraPreset,
        onSide: view.turnToSide,
        onFit: view.fitView,
        perspective: view.projection === 'perspective',
        onTogglePerspective: view.toggleProjection,
      }}
      cut={{ on: view.cutView.on, panelOpen: cutPanelShown, onPress: onCutPress }}
      display={{
        look: modelLook(view.xray, view.wireframe),
        onLook: view.setLook,
        colors: (
          <PreviewColorChoices
            colors={FILAMENT_COLORS}
            previewColor={color}
            onColorSelect={(next) => {
              trackViewToolUsed('baseplate', 'color');
              updateSetting('baseplateFilamentColor', next);
            }}
            label={t('baseplate.filamentColor')}
          />
        ),
      }}
      apart={apart}
      {...(features
        ? {
            features: {
              label: t('baseplate.features'),
              handle: listHandle,
              list: (close: () => void) => (
                <PlateFeatureList {...features} onLeave={isMobile ? close : null} />
              ),
            },
          }
        : {})}
    />
  );
}
