/**
 * Dimensions section: Width, Depth, Height with stepper controls,
 * half-bin mode toggle, and the grid and height units.
 *
 * Layout matches the bin inspector: width/depth on same row with swap button,
 * height on its own row.
 */

import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants';
import { IconButton, Stepper, showLabelProps } from '@/design-system';
import { FeatureToggle } from '../FeatureToggle';
import { ArrowLeftRightIcon, RulerIcon } from '@/design-system/Icon';
import { FractionalEdgeToggle } from '@/shared/components/FractionalEdgeToggle';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { formatCompactMm } from '@/features/bin-designer/utils/compartmentDimensions';
import { AssembledHeightBreakdown } from '../AssembledHeightBreakdown';
import { HALF_GRID_TARGET } from '@/features/bin-designer/search/controlAvailability';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import { useSplitOptionsSection } from '../SplitOptionsSection/useSplitOptionsSection';
import { DependencyHint, FieldLabel, Hint, LabelInfo, SubHeader } from '../shared';
import { useDimensionsSection } from './useDimensionsSection';
import { UnitsFold } from './UnitsFold';

export function DimensionsSection() {
  const { readout, mmTitle } = useMeasureUnit();
  const { state, handlers, t } = useDimensionsSection();
  const { isMobile } = useResponsive();
  const stepperSize = isMobile ? 'lg' : 'md';
  const { needsSplit, keptWhole, printBedSize } = useSplitOptionsSection();

  return (
    <div className="space-y-3">
      <SubHeader>{t('binDesigner.dimensions')}</SubHeader>
      {/* Two steppers and the swap button need about 240 px. In a narrower
          panel Depth wraps to its own row rather than each stepper squeezing
          below its buttons' width and painting them over its neighbour. */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-min flex-1 flex-col">
          <FieldLabel>{t('common.width')}</FieldLabel>
          <Stepper
            value={state.width}
            onChange={(v) => handlers.setParam('width', v)}
            onStep={handlers.handleWidthStep}
            min={state.minWidth}
            floor={state.dimensionFloor}
            max={state.maxWidth}
            step={state.dimensionStep}
            size={stepperSize}
            fullWidth
            aria-label={t('common.width')}
          />
        </div>

        {/* Swap button */}
        <IconButton
          type="button"
          variant="secondary"
          touchTarget={false}
          onClick={handlers.handleSwapDimensions}
          className={`${isMobile ? 'h-12 w-12' : 'h-8 w-8'} flex-shrink-0 text-content-tertiary`}
          title={t('inspector.swapDimensions')}
          aria-label={t('inspector.swapWidthAndDepth')}
        >
          <ArrowLeftRightIcon size={isMobile ? 'md' : 'xs'} />
        </IconButton>

        <div className="flex min-w-min flex-1 flex-col">
          <FieldLabel>{t('common.depth')}</FieldLabel>
          <Stepper
            value={state.depth}
            onChange={(v) => handlers.setParam('depth', v)}
            onStep={handlers.handleDepthStep}
            min={state.minDepth}
            floor={state.dimensionFloor}
            max={state.maxDepth}
            step={state.dimensionStep}
            size={stepperSize}
            fullWidth
            aria-label={t('common.depth')}
          />
        </div>
      </div>
      {state.sizeLimitHint !== undefined && <Hint>{state.sizeLimitHint}</Hint>}

      {/* Physical dimensions display — the printed body, excluding the stacking
          lip. AssembledHeightBreakdown below gives the seated height. */}
      <div className="flex items-center justify-center gap-1.5 text-xs text-content-tertiary">
        <RulerIcon size="xs" />
        {/* Whole millimetres before converting: 83.5 mm across reads as the nominal 84. */}
        <span
          className="tabular-nums"
          title={mmTitle(
            Math.round(state.widthMm),
            Math.round(state.depthMm),
            Math.round(state.heightMm)
          )}
        >
          {readout(
            Math.round(state.widthMm),
            Math.round(state.depthMm),
            Math.round(state.heightMm)
          )}
        </span>
      </div>

      {state.interior && (
        <div className="space-y-0.5 text-center">
          <div className="flex items-center justify-center gap-1.5 text-xs text-content-tertiary">
            <span>{t('binDesigner.interiorDimensions')}</span>
            <LabelInfo label={t('binDesigner.interiorDimensions')}>
              {t('binDesigner.interiorDimensionsHint')}
            </LabelInfo>
            <span
              className="tabular-nums"
              title={mmTitle(
                state.interior.widthMm,
                state.interior.depthMm,
                state.interior.heightMm
              )}
            >
              {readout(state.interior.widthMm, state.interior.depthMm, state.interior.heightMm)}
            </span>
          </div>
        </div>
      )}

      {/* Print fit sits at the end of the page, so a bin past the bed says so where its size is set. */}
      {(needsSplit || keptWhole) && (
        <DependencyHint
          reason={t(needsSplit ? 'binDesigner.printFit.splits' : 'binDesigner.printFit.keptWhole', {
            width: printBedSize.width,
            depth: printBedSize.depth,
          })}
          actionLabel={t('binDesigner.printFit.heading')}
          onAction={() => jumpToDesignerControl('bd-print-fit')}
        />
      )}

      <AssembledHeightBreakdown />

      {/* Half-unit foot placement — shown when a dimension is fractional. Lets a
          2.5×2 bin put its half foot on either side without rotating the print. */}
      {(state.hasFractionalWidth || state.hasFractionalDepth) && (
        <div className="space-y-1.5 text-xs">
          <div className="text-content-tertiary text-micro">
            {t('sidebar.halfUnitEdgePosition')}
          </div>
          {state.hasFractionalWidth && (
            <FractionalEdgeToggle
              axis="x"
              label={t('common.width')}
              value={state.fractionalEdgeX}
              onChange={handlers.handleFractionalEdgeChange}
              startTitle={t('sidebar.halfBinLeft')}
              startLabel={t('sidebar.left')}
              endTitle={t('sidebar.halfBinRight')}
              endLabel={t('sidebar.right')}
            />
          )}
          {state.hasFractionalDepth && (
            <FractionalEdgeToggle
              axis="y"
              label={t('common.depth')}
              value={state.fractionalEdgeY}
              onChange={handlers.handleFractionalEdgeChange}
              startTitle={t('sidebar.halfBinBottom')}
              startLabel={t('sidebar.bottom')}
              endTitle={t('sidebar.halfBinTop')}
              endLabel={t('sidebar.top')}
            />
          )}
        </div>
      )}

      {/* Height. Hidden for a base-only bin, whose wall is 0 and whose real
          height comes from `assembledHeight` — the stepper would move a number
          nothing reads. */}
      {state.heightApplies && (
        <div {...showLabelProps(t('common.height'), 'row')}>
          <div className="mb-1 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-content-tertiary">{t('common.height')}</span>
              <LabelInfo label={t('common.height')}>
                {t('binDesigner.heightUnitsDetail', { mm: formatCompactMm(state.heightUnitMm) })}
              </LabelInfo>
            </div>
            <span className="text-label tabular-nums text-content-tertiary">
              {state.height}u<span> · </span>
              <span title={mmTitle(state.heightMm)}>{readout(state.heightMm)}</span>
            </span>
          </div>
          <Stepper
            value={state.height}
            onChange={(v) => handlers.setParam('height', v)}
            onStep={handlers.handleHeightStep}
            min={state.minHeight}
            max={DESIGNER_CONSTRAINTS.MAX_HEIGHT}
            step={DESIGNER_CONSTRAINTS.HEIGHT_STEP}
            size={stepperSize}
            fullWidth
            aria-label={t('common.height')}
          />
        </div>
      )}

      {/* Extra wall height (collar): raises the exterior walls + stacking lip
          above the nominal height while the interior stays put — extra headroom
          that encloses tall contents and keeps a stacked bin off them (#2500). */}
      <div>
        <div className="mb-1 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-content-tertiary">
              {t('binDesigner.extraWallHeight')}
            </span>
            <LabelInfo label={t('binDesigner.extraWallHeight')}>
              {t('binDesigner.extraWallHeightDetail')}
            </LabelInfo>
          </div>
          <span className="text-label tabular-nums text-content-tertiary">
            {state.extraWallHeightMm} mm
          </span>
        </div>
        <Stepper
          value={state.extraWallHeightMm}
          onChange={(v) => handlers.setParam('extraWallHeightMm', v)}
          onStep={handlers.handleExtraWallHeightStep}
          min={DESIGNER_CONSTRAINTS.MIN_EXTRA_WALL_HEIGHT}
          max={DESIGNER_CONSTRAINTS.MAX_EXTRA_WALL_HEIGHT}
          step={DESIGNER_CONSTRAINTS.EXTRA_WALL_HEIGHT_STEP}
          size={stepperSize}
          fullWidth
          aria-label={t('binDesigner.extraWallHeight')}
        />
      </div>

      <FeatureToggle
        label={t('binDesigner.halfBinMode')}
        helpTarget={HALF_GRID_TARGET}
        info={t('binDesigner.halfBinModeHint')}
        checked={state.halfGridMode}
        onChange={handlers.toggleHalfGridMode}
      />

      <UnitsFold />
    </div>
  );
}
