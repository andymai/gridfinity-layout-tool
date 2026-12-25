import type { RefObject } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { CATEGORY_COLOR_PALETTE } from '@/core/constants';
import type { LoosePart } from '@/shared/components/preview/bars/apartControl';
import type { SupportsControl } from '@/shared/components/preview/bars/DisplayMenu';
import { modelLook } from '@/shared/components/preview/bars/modelLook';
import type { FeatureListHandle } from '@/shared/components/preview/bars/ViewBar';
import { ViewBar } from '@/shared/components/preview/bars/ViewBar';
import type { SnowControl } from '@/shared/components/preview/Snow';
import { PreviewColorChoices } from '@/shared/components/preview/PreviewColorChoices';
import { savePreviewColor, usePreviewColor } from '@/features/bin-designer/hooks/usePreviewColor';
import {
  useDisplayedDesigner,
  useGetDisplayed,
} from '@/features/bin-designer/store/displayedDesign';
import type { HideablePart } from '@/features/bin-designer/types';
import { trackBinSplitView, trackBinTool } from '@/features/bin-designer/utils/binEvents';
import { getCompartmentCount } from '@/features/bin-designer/utils/compartments';
import { setPartHidden } from '@/features/bin-designer/utils/hidePart';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { useTranslation } from '@/i18n';
import { PART_OFFSET_MAX } from '@/features/bin-designer/components/PreviewCanvas/apartOffsets';
import { BinFeatureList } from './BinFeatureList';
import type { CanvasViewState } from './useCanvasViewState';

interface DesignerViewBarProps {
  readonly view: CanvasViewState;
  readonly cutPanelShown: boolean;
  /** The cut's button also ends a tool in use where only one of the two fits. */
  readonly onCutPress: () => void;
  /** Of a proposed design only the view is the reader's to change. */
  readonly isPreview: boolean;
  readonly hasLid: boolean;
  /** The angle that a hinged lid opens to. Null for a lid that lifts off. */
  readonly hingeStopDeg: number | null;
  readonly hasTray: boolean;
  readonly hasLooseFeet: boolean;
  readonly hasLooseRest: boolean;
  /** Too large for the print bed, so it prints in pieces. */
  readonly isSplit: boolean;
  readonly offersSizes: boolean;
  /** Absent for what cannot be checked for supports. */
  readonly supports?: Omit<SupportsControl, 'on' | 'onToggle'>;
  /** Absent for what is not a bin, and beside an editor that has a list of its own. */
  readonly features?: Pick<Parameters<typeof BinFeatureList>[0], 'onEndTool'>;
  readonly listHandle?: RefObject<FeatureListHandle | null>;
  /** Null out of season. */
  readonly snow?: SnowControl | null;
}

export function DesignerViewBar({
  view,
  cutPanelShown,
  onCutPress,
  isPreview,
  hasLid,
  hingeStopDeg,
  hasTray,
  hasLooseFeet,
  hasLooseRest,
  isSplit,
  offersSizes,
  supports,
  features,
  listHandle,
  snow,
}: DesignerViewBarProps) {
  const t = useTranslation();
  const { isMobile, isTouchDevice } = useResponsive();
  const color = usePreviewColor();
  const design = useDisplayedDesigner(
    useShallow((s) => ({
      isMultiColor: s.params.featureColors.enabled,
      hasCompartments: getCompartmentCount(s.params.compartments) > 1,
      showsSizes: s.ui.showAllCompartmentSizes,
      setShowsSizes: s.setShowAllCompartmentSizes,
      split: s.ui.splitViewMode,
      setSplit: s.setSplitViewMode,
      hiddenParts: s.ui.hiddenParts,
    }))
  );

  const { hiddenParts } = design;
  const getDisplayed = useGetDisplayed();
  const hideOf = (part: HideablePart): Pick<LoosePart, 'hide'> => {
    if (isPreview) return {};
    const onChange = (hidden: boolean): void => {
      trackBinTool('hide_part');
      setPartHidden(getDisplayed(), part, hidden);
    };
    return { hide: { hidden: hiddenParts.includes(part), onChange } };
  };
  const parts: LoosePart[] = [];
  if (hasLid) {
    parts.push({
      id: 'lid',
      name: t('binDesigner.lid.enable'),
      slide: {
        value: view.lidOffsetMm,
        max: hingeStopDeg ?? PART_OFFSET_MAX,
        unit: hingeStopDeg === null ? 'mm' : t('binDesigner.preview.degreeUnit'),
        together: t('binDesigner.preview.lidClosed'),
        apart: t('binDesigner.preview.lidOpen'),
        action: t(
          hingeStopDeg === null
            ? 'binDesigner.preview.lidExplodeSlider'
            : 'binDesigner.preview.lidHingeSlider'
        ),
        onChange: view.separateLid,
      },
      ...hideOf('lid'),
    });
  }
  // It rides up with the lid, so all that it has of its own is the button.
  if (hasTray && !isPreview) {
    parts.push({ id: 'tray', name: t('binDesigner.slideTray.title'), ...hideOf('tray') });
  }
  if (hasLooseFeet) {
    parts.push({
      id: 'feet',
      name: t('binDesigner.base.section.feet'),
      slide: {
        value: view.feetOffsetMm,
        max: PART_OFFSET_MAX,
        unit: 'mm',
        together: t('binDesigner.preview.feetAttached'),
        apart: t('binDesigner.preview.feetDetached'),
        action: t('binDesigner.preview.feetDetachSlider'),
        onChange: view.separateFeet,
      },
      ...hideOf('feet'),
    });
  }
  if (hasLooseRest) {
    parts.push({
      id: 'rest',
      name: t('binDesigner.knifeRest.title'),
      slide: {
        value: view.restOffsetMm,
        max: PART_OFFSET_MAX,
        unit: 'mm',
        together: t('binDesigner.preview.knifeRestMated'),
        apart: t('binDesigner.preview.knifeRestApart'),
        action: t('binDesigner.preview.knifeRestSlider'),
        onChange: view.separateRest,
      },
      ...hideOf('rest'),
    });
  }

  const { split, setSplit, showsSizes, setShowsSizes } = design;

  return (
    <ViewBar
      isMobile={isMobile}
      showKeys={!isTouchDevice}
      snow={snow}
      {...(view.isStartingView ? {} : { onReset: view.resetView })}
      views={{
        active: view.activePreset,
        onPreset: view.setCameraPreset,
        onSide: view.turnToSide,
        onFit: view.fitView,
        perspective: view.projection === 'perspective',
        onTogglePerspective: view.toggleProjection,
      }}
      cut={{
        on: view.cutView.on,
        panelOpen: cutPanelShown,
        onPress: onCutPress,
      }}
      display={{
        look: modelLook(view.xray, view.wireframe),
        onLook: view.setLook,
        ...(offersSizes && design.hasCompartments
          ? {
              compartmentSizes: {
                on: showsSizes,
                onToggle: () => {
                  trackBinTool('sizes');
                  setShowsSizes(!showsSizes);
                },
              },
            }
          : {}),
        ...(supports
          ? {
              supports: {
                ...supports,
                on: view.supportsShown,
                onToggle: view.toggleSupports,
              },
            }
          : {}),
        ...(isPreview
          ? {}
          : {
              colors: (
                <PreviewColorChoices
                  colors={CATEGORY_COLOR_PALETTE}
                  previewColor={color}
                  onColorSelect={(next) => {
                    trackBinTool('color');
                    savePreviewColor(next);
                  }}
                  label={t('binDesigner.previewColorOptions')}
                  backgroundOnly={design.isMultiColor}
                />
              ),
            }),
      }}
      apart={{
        parts,
        ...(isSplit
          ? {
              pieces: {
                apart: split === 'exploded',
                onChange: (apart: boolean) => {
                  const next = apart ? 'exploded' : 'assembled';
                  trackBinSplitView(split, next);
                  setSplit(next);
                },
              },
            }
          : {}),
      }}
      {...(features
        ? {
            features: {
              label: t('binDesigner.cutoutEditor.binFeatures'),
              handle: listHandle,
              list: (close: () => void) => (
                <BinFeatureList {...features} onLeave={isMobile ? close : null} />
              ),
            },
          }
        : {})}
    />
  );
}
