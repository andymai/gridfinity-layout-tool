import { useId } from 'react';
import { CONSTRAINTS } from '@/core/constants';
import { Stepper } from '@/design-system';
import { useTranslation } from '@/i18n';
import { DrawerDimensionsSummary } from '@/shared/components/DrawerDimensionsSummary';
import { FeatureToggle } from '@/shared/components/FeatureToggle';
import { FractionalEdgeToggle } from '@/shared/components/FractionalEdgeToggle';
import { useDrawerCeiling } from '@/shared/hooks/useDrawerCeiling';
import type { UseDrawerSettingsReturn } from '@/shared/hooks/useDrawerSettings';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { LENGTH_DECIMALS, fromMm, toMm } from '@/shared/utils/lengthUnit';

interface DrawerSizeFieldsProps {
  readonly settings: UseDrawerSettingsReturn;
  readonly variant?: 'desktop' | 'mobile';
}

const VARIANTS = {
  desktop: {
    root: 'space-y-2',
    sizes: 'grid grid-cols-3 gap-1.5',
    sizesTarget: 'drawer-size',
    height: undefined,
    heightLabel: 'common.height',
    label: 'block text-content-tertiary mb-1',
    stepper: { size: 'sm', fullWidth: true },
    halfGrid: 'pt-2',
    halfGridLabel: 'sidebar.halfBinMode',
    halfGridInfo: 'sidebar.halfBinTooltip',
    halfGridShortcut: 'H',
    halfGridTarget: 'half-bin-mode',
    halfGridHint: undefined,
    edges: 'pt-2 space-y-1.5',
    edgesTitle: 'text-content-tertiary text-micro mb-1',
  },
  // No help targets: a help jump cannot open the phone panel.
  mobile: {
    root: undefined,
    sizes: 'grid grid-cols-2 gap-3 mb-1',
    sizesTarget: undefined,
    height: 'col-span-2',
    heightLabel: 'sidebar.drawerHeight',
    label: 'block text-sm mb-1 text-content-tertiary',
    stepper: { size: 'lg', fullWidth: false },
    halfGrid: 'pt-6',
    halfGridLabel: 'mobile.settings.halfBinMode',
    halfGridInfo: undefined,
    halfGridShortcut: undefined,
    halfGridTarget: undefined,
    halfGridHint: 'mobile.settings.allow05UnitPrecision',
    edges: 'py-3 space-y-2 text-sm',
    edgesTitle: 'text-content-tertiary',
  },
} as const;

/** The drawer size, half-grid and half-column controls of the desktop sidebar and the phone panel. */
export function DrawerSizeFields({ settings, variant = 'desktop' }: DrawerSizeFieldsProps) {
  const t = useTranslation();
  const { unit, withUnit } = useMeasureUnit();
  const ceiling = useDrawerCeiling();
  const fieldId = useId();
  const look = VARIANTS[variant];
  const {
    drawer,
    fractionalEdges,
    hasFractionalWidth,
    hasFractionalDepth,
    heightUnitMm,
    realWorldDimensions,
  } = settings;
  const drawerHeightLabel = withUnit(t('sidebar.drawerHeight'));

  return (
    <div className={look.root}>
      <div data-help-target={look.sizesTarget} className={look.sizes}>
        <div>
          <label
            htmlFor={`${fieldId}-width`}
            className={look.label}
            title={t('sidebar.widthStepTitle', { step: settings.widthStep })}
          >
            {t('common.widthUnits')}
          </label>
          <Stepper
            {...look.stepper}
            id={`${fieldId}-width`}
            value={drawer.width}
            onChange={settings.handleDrawerWidthInput}
            onStep={settings.handleDrawerWidthChange}
            min={settings.drawerMinWidth}
            max={CONSTRAINTS.GRID_MAX}
            step={settings.widthStep}
            aria-label={t('sidebar.drawerWidthAria')}
          />
        </div>
        <div>
          <label
            htmlFor={`${fieldId}-depth`}
            className={look.label}
            title={t('sidebar.depthStepTitle', { step: settings.depthStep })}
          >
            {t('common.depthUnits')}
          </label>
          <Stepper
            {...look.stepper}
            id={`${fieldId}-depth`}
            value={drawer.depth}
            onChange={settings.handleDrawerDepthInput}
            onStep={settings.handleDrawerDepthChange}
            min={settings.drawerMinDepth}
            max={CONSTRAINTS.GRID_MAX}
            step={settings.depthStep}
            aria-label={t('sidebar.drawerDepthAria')}
          />
        </div>
        <div className={look.height}>
          <label htmlFor={`${fieldId}-height`} className={look.label} title={drawerHeightLabel}>
            {withUnit(t(look.heightLabel))}
          </label>
          <Stepper
            size={look.stepper.size}
            fullWidth
            id={`${fieldId}-height`}
            value={fromMm(settings.drawerHeightDisplayMm, unit)}
            onChange={(value) => settings.handleDrawerHeightInput(toMm(value, unit))}
            onStep={settings.handleDrawerHeightChange}
            min={fromMm(CONSTRAINTS.MIN_LAYER_HEIGHT * heightUnitMm, unit)}
            max={fromMm(CONSTRAINTS.GRID_MAX * heightUnitMm, unit)}
            step={fromMm(heightUnitMm, unit)}
            inputDecimals={LENGTH_DECIMALS[unit]}
            aria-label={drawerHeightLabel}
          />
        </div>
      </div>

      <DrawerDimensionsSummary
        measuredMm={settings.measuredMm}
        gridWidthMm={realWorldDimensions.width}
        gridDepthMm={realWorldDimensions.depth}
        gridHeightMm={realWorldDimensions.height}
        minMm={CONSTRAINTS.MEASURED_MM_MIN}
        maxMm={CONSTRAINTS.MEASURED_MM_MAX}
        minHeightMm={CONSTRAINTS.MIN_LAYER_HEIGHT * heightUnitMm}
        maxHeightMm={CONSTRAINTS.GRID_MAX * heightUnitMm}
        onCommit={settings.handleMeasuredCommit}
        suggestion={settings.drawerFitSuggestion}
        plateFillsGap={settings.plateFillsGap}
        fitFillsGap={settings.fitFillsGap}
        noFit={settings.drawerNoFit}
        onAcceptSuggestion={settings.acceptDrawerFitSuggestion}
        onDismissSuggestion={settings.dismissDrawerFitSuggestion}
        onClearMeasurement={settings.clearMeasurement}
        ceiling={ceiling}
        variant={variant}
      />

      <div className={look.halfGrid}>
        <FeatureToggle
          label={t(look.halfGridLabel)}
          checked={settings.halfGridMode}
          onChange={settings.handleHalfBinToggle}
          ariaLabel={t('sidebar.toggleHalfBinMode')}
          variant={variant}
          info={look.halfGridInfo && t(look.halfGridInfo)}
          shortcut={look.halfGridShortcut}
          helpTarget={look.halfGridTarget}
        />
        {look.halfGridHint && (
          <p className="text-xs text-content-tertiary">{t(look.halfGridHint)}</p>
        )}
      </div>

      {(hasFractionalWidth || hasFractionalDepth) && (
        <div className={look.edges}>
          <div className={look.edgesTitle}>{t('sidebar.halfUnitEdgePosition')}</div>
          {hasFractionalWidth && (
            <FractionalEdgeToggle
              axis="x"
              label={t('common.width')}
              value={fractionalEdges.x}
              onChange={settings.handleFractionalEdgeChange}
              startTitle={t('sidebar.halfBinLeft')}
              startLabel={t('sidebar.left')}
              endTitle={t('sidebar.halfBinRight')}
              endLabel={t('sidebar.right')}
              variant={variant}
            />
          )}
          {hasFractionalDepth && (
            <FractionalEdgeToggle
              axis="y"
              label={t('common.depth')}
              value={fractionalEdges.y}
              onChange={settings.handleFractionalEdgeChange}
              startTitle={t('sidebar.halfBinBottom')}
              startLabel={t('sidebar.bottom')}
              endTitle={t('sidebar.halfBinTop')}
              endLabel={t('sidebar.top')}
              variant={variant}
            />
          )}
        </div>
      )}
    </div>
  );
}
