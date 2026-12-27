import { Suspense } from 'react';
import { CONSTRAINTS, DEFAULT_CATEGORY_COLOR, STAGING_ID } from '@/core/constants';
import { effectiveGridUnitMmY, mm, mmToHeightUnits, roundHeightUnits } from '@/core/types';
import { Button, IconButton, Select, Stepper, XIcon } from '@/design-system';
import {
  ArrowLeftRightIcon,
  CheckIcon,
  LockIcon,
  LockOpenIcon,
  RulerIcon,
} from '@/design-system/Icon';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { getBinLocationContext, isBinLocked } from '@/shared/utils/binLocation';
import { getUnevenlySupported } from '@/shared/utils/restingStack';
import { useRestingStack } from '@/shared/hooks/useRestingStack';
import {
  formatHeightUnits,
  isStandardStackHeight,
  LIP_PROTRUSION_MM,
  stackJunctionMm,
  stackPitchMm,
} from '@/shared/utils/heightUnits';
import type { UseBinInspectorReturn } from '@/features/bin-inspector/hooks/useBinInspector';
import { SplitWarning } from '../SplitWarning';
import { BinLabelField } from '../BinLabelField';
import { CustomPropertiesEditor } from '../CustomPropertiesEditor';
import { BinItemsEditor } from '../BinItemsEditor';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
import { ExtendAllEdgeBins } from '../ExtendAllEdgeBins';
import { ExtendToMarginToggle } from '../ExtendToMarginToggle';
import { ExpandedFootprint } from '../ExpandedFootprint';
import { BinSlantSection } from '../BinSlantSection';
import { useDrawerCeiling } from '@/shared/hooks/useDrawerCeiling';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { BackgroundMountBoundary } from '@/shared/components/BackgroundMountBoundary';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

const BinSizeSuggestion = lazyWithRetry(() =>
  import('@/features/bin-recommender/components/BinSizeSuggestion').then(
    namedExport('BinSizeSuggestion')
  )
);

const LinkedDesignSection = lazyWithRetry(() =>
  // oxlint-disable-next-line no-restricted-imports -- the barrel would put all of design-linking in this lazy chunk
  import('@/features/design-linking/components/LinkedDesignSection').then(
    namedExport('LinkedDesignSection')
  )
);

interface SingleBinInspectorProps {
  inspector: UseBinInspectorReturn;
  /** Platform variant affects touch targets and sizing */
  variant: 'desktop' | 'mobile';
  /** Optional: callback when close button is clicked */
  onClose?: () => void;
}

/**
 * Single bin property editor.
 * Matches original RightPanel design with separate inputs.
 */
export function SingleBinInspector({ inspector, variant, onClose }: SingleBinInspectorProps) {
  const {
    bin,
    category,
    layer,
    constraints,
    layout,
    categories,
    updateField,
    updateCustomProperties,
    updateItems,
    moveToLayer,
    requestDelete,
    moveToStaging,
    rotateBin,
    applySuggestedSize,
    canApplySuggestedSize,
    toggleLock,
    togglePrinted,
    existingPropertyKeys,
  } = inspector;

  const halfGridMode = useHalfGridModeStore((state) => state.halfGridMode);
  const ceiling = useDrawerCeiling();
  const restingStack = useRestingStack(layout.bins, layout.layers);
  const placesEnabled = useFeatureFlag('places');
  const t = useTranslation();
  const { symbol: measureSymbol, format: formatMeasure } = useMeasureUnit();

  if (!bin) return null;

  // Only the bins actually standing proud are listed, so a miss is a fit.
  const ceilingOverflowMm =
    ceiling?.overflowing.find((entry) => entry.binId === bin.id)?.overflowMm ?? null;

  const restingZ = restingStack.bins.get(bin.id)?.zStart ?? 0;
  const unevenlySupported = getUnevenlySupported(layout.bins, restingStack).has(bin.id);

  const isMobile = variant === 'mobile';
  const locationContext = getBinLocationContext(bin);
  const canMoveToStaging = locationContext.canMoveToStash;
  const locked = isBinLocked(bin);
  const printed = bin.printed === true;

  // Format dimensions - show decimal if fractional (half-bin mode)
  const formatDim = (val: number) => (val % 1 === 0 ? val.toString() : val.toFixed(1));
  // Format a raw mm value: up to 2 decimals, trailing zeros stripped (28, 30.59).
  const formatMmValue = (val: number) => String(Number(val.toFixed(2)));
  const heightMmAt = (units: number, offsetMm = 0) =>
    formatMmValue(units * layout.heightUnitMm + offsetMm);
  const minSize = halfGridMode ? 0.5 : 1;
  const stepSize = halfGridMode ? 0.5 : 1;

  // Sizing for mobile vs desktop
  const labelSize = isMobile ? 'text-sm mb-2' : 'text-xs mb-1';

  // Height meta: unit equivalent + mm limits, shown as one consolidated line.
  const heightEquiv = t('inspector.heightUnitsEquiv', { units: formatHeightUnits(bin.height) });
  const heading =
    bin.label.trim() ||
    t('inspector.bin', { width: formatDim(bin.width), depth: formatDim(bin.depth) });
  const minHeightHint = t('inspector.minHeightHintNoReason', {
    min: heightMmAt(constraints.minHeight),
  });
  const maxHeightHint = t('inspector.maxHeightHint', {
    max: heightMmAt(constraints.maxHeight),
    reason:
      constraints.maxHeightReason === 'remaining_space'
        ? t('inspector.heightReasonRemainingSpace')
        : t('inspector.heightReasonDrawerHeight'),
  });

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="flex items-center gap-2 mb-4">
        <div
          className="w-5 h-5 rounded flex-shrink-0 shadow-sm"
          style={{ backgroundColor: category?.color || DEFAULT_CATEGORY_COLOR }}
          aria-hidden="true"
        />
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-content" title={heading}>
          {heading}
        </h2>
        {onClose && (
          <IconButton
            size="sm"
            touchTarget={false}
            type="button"
            onClick={onClose}
            className="w-7 h-7"
            aria-label={t('inspector.deselectBin')}
          >
            <XIcon className="w-4 h-4" />
          </IconButton>
        )}
      </div>

      <div className="space-y-4">
        {/* Size inputs with flip button between */}
        <div className="flex items-end gap-2">
          {/* Width control */}
          <div className="flex min-w-0 flex-1 flex-col">
            <label className={`block ${labelSize} text-content-tertiary`}>
              {t('common.width')}
            </label>
            <Stepper
              value={bin.width}
              onChange={(val) => updateField('width', val)}
              onStep={(delta) => updateField('width', bin.width + delta * stepSize)}
              min={minSize}
              max={layout.drawer.width}
              step={stepSize}
              disabled={locked}
              size={isMobile ? 'lg' : 'md'}
              fullWidth
              aria-label={t('common.width')}
            />
          </div>

          {/* Flip button */}
          <IconButton
            variant={isMobile ? 'secondary' : 'ghost'}
            size={isMobile ? 'lg' : 'sm'}
            touchTarget={isMobile}
            type="button"
            onClick={rotateBin}
            disabled={locked}
            className={
              isMobile
                ? 'w-12 h-12 flex-shrink-0'
                : 'flex-shrink-0 h-8 w-8 rounded-sm border border-stroke-subtle bg-surface-elevated text-content-tertiary hover:bg-surface-hover hover:text-content'
            }
            title={t('inspector.swapDimensions')}
            aria-label={t('inspector.swapWidthAndDepth')}
          >
            <ArrowLeftRightIcon size={isMobile ? 'md' : 'xs'} />
          </IconButton>

          {/* Depth control */}
          <div className="flex min-w-0 flex-1 flex-col">
            <label className={`block ${labelSize} text-content-tertiary`}>
              {t('common.depth')}
            </label>
            <Stepper
              value={bin.depth}
              onChange={(val) => updateField('depth', val)}
              onStep={(delta) => updateField('depth', bin.depth + delta * stepSize)}
              min={minSize}
              max={layout.drawer.depth}
              step={stepSize}
              disabled={locked}
              size={isMobile ? 'lg' : 'md'}
              fullWidth
              aria-label={t('common.depth')}
            />
          </div>
        </div>

        {/* Real-world dimensions, with the size lock that freezes them.
            The lock sits on its own line rather than in the size row: at mobile
            sizing two steppers plus the flip button already fill a phone-width
            panel, and a fourth control would push the row past it. */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <div className="flex items-center gap-1.5 text-sm text-content-tertiary">
            <RulerIcon size="sm" />
            <span className="tabular-nums">
              {formatMmValue(bin.width * layout.gridUnitMm)} ×{' '}
              {formatMmValue(bin.depth * effectiveGridUnitMmY(layout))} ×{' '}
              {formatMmValue(bin.height * layout.heightUnitMm)} mm
            </span>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant={printed ? 'secondary' : 'ghost'}
              size="sm"
              type="button"
              onClick={togglePrinted}
              aria-pressed={printed}
              title={t('inspector.printedTooltip')}
              className={`${isMobile ? 'h-9' : ''} ${printed ? 'text-success' : ''}`}
            >
              <CheckIcon size="xs" />
              {printed ? t('inspector.printed') : t('inspector.markPrinted')}
            </Button>
            <Button
              variant={locked ? 'secondary' : 'ghost'}
              size="sm"
              type="button"
              onClick={toggleLock}
              aria-pressed={locked}
              title={t('inspector.lockSizeTooltip')}
              className={isMobile ? 'h-9' : ''}
            >
              {locked ? <LockIcon size="xs" /> : <LockOpenIcon size="xs" />}
              {locked ? t('inspector.unlockSize') : t('inspector.lockSize')}
            </Button>
          </div>
        </div>

        {locked && (
          <p className="-mt-2 text-micro leading-snug text-content-tertiary">
            {t('inspector.sizeLockedHint')}
          </p>
        )}

        {/* Height and Clearance - compact inline controls */}
        <div className="space-y-1.5">
          <div
            className={`grid gap-3 ${constraints.maxClearance > 0 ? 'grid-cols-2' : 'grid-cols-1'}`}
          >
            {/* Height control — entered in mm, stored as free fractional units */}
            <div>
              <label className={`block ${labelSize} text-content-tertiary`}>
                {t('common.heightMm')}
              </label>
              <Stepper
                value={bin.height * layout.heightUnitMm}
                onChange={(mmValue) =>
                  updateField('height', mmToHeightUnits(mm(mmValue), layout.heightUnitMm))
                }
                onStep={(delta) => updateField('height', roundHeightUnits(bin.height + delta))}
                min={constraints.minHeight * layout.heightUnitMm}
                max={constraints.maxHeight * layout.heightUnitMm}
                step={layout.heightUnitMm}
                inputDecimals={2}
                disabled={locked}
                size={isMobile ? 'lg' : 'md'}
                fullWidth
                aria-label={t('inspector.single.heightAria')}
              />
              <div className="mt-1 text-micro text-content-tertiary">{heightEquiv}</div>
            </div>

            {/* Clearance control */}
            {constraints.maxClearance > 0 && (
              <div>
                <label
                  className={`block ${labelSize} text-content-tertiary`}
                  title={t('inspector.clearanceTooltip')}
                >
                  {t('inspector.clearanceMmLabel')}
                </label>
                <Stepper
                  value={(bin.clearanceHeight || 0) * layout.heightUnitMm}
                  onChange={(mmValue) =>
                    updateField(
                      'clearanceHeight',
                      mmToHeightUnits(mm(mmValue), layout.heightUnitMm)
                    )
                  }
                  onStep={(delta) =>
                    updateField(
                      'clearanceHeight',
                      roundHeightUnits((bin.clearanceHeight || 0) + delta)
                    )
                  }
                  min={0}
                  max={constraints.maxClearance * layout.heightUnitMm}
                  step={layout.heightUnitMm}
                  inputDecimals={2}
                  size={isMobile ? 'lg' : 'md'}
                  fullWidth
                  aria-label={t('inspector.single.clearanceAria')}
                />
                <div className="mt-1 text-micro text-content-tertiary">
                  {t('inspector.heightUnitsEquiv', {
                    units: formatHeightUnits(bin.clearanceHeight || 0),
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Outside the grid: inside the narrow Height column these lines wrap far
              enough to stretch the row and strand the Clearance cell. */}
          <div className="space-y-0.5 text-micro text-content-tertiary">
            <div>{`${minHeightHint} · ${maxHeightHint}`}</div>
            <div>
              {t('inspector.printedAndStackHint', {
                printed: heightMmAt(bin.height, LIP_PROTRUSION_MM),
                pitch: formatMmValue(
                  stackPitchMm(
                    bin.height,
                    layout.heightUnitMm,
                    stackJunctionMm(layout.lowProfileBase)
                  )
                ),
              })}
            </div>
            {!isStandardStackHeight(bin.height, layout.heightUnitMm) && (
              <div className="text-warning">{t('inspector.nonStandardStackWarning')}</div>
            )}
            {restingZ > 0 && (
              <div>{t('inspector.restsAt', { height: formatHeightUnits(restingZ) })}</div>
            )}
            {unevenlySupported && (
              <div className="text-warning">{t('inspector.unevenSupport')}</div>
            )}
            {ceilingOverflowMm !== null && (
              <div className="text-warning">
                {t('drawerCeiling.binOverflow', {
                  over: formatMeasure(ceilingOverflowMm),
                  unit: measureSymbol,
                })}
              </div>
            )}
          </div>
        </div>

        {/* Split warning with print bed visualization */}
        <SplitWarning
          binWidth={bin.width}
          binDepth={bin.depth}
          maxGridUnits={constraints.maxGridUnits}
          gridUnitMm={layout.gridUnitMm}
          gridUnitMmY={effectiveGridUnitMmY(layout)}
          printBedSize={layout.printBedSize}
          printBedDepth={layout.printBedDepth ?? layout.printBedSize}
          overhangMm={constraints.overhangMm}
          compact={isMobile}
        />

        {/* Category */}
        <div>
          <label className={`block ${labelSize} text-content-tertiary`}>
            {t('common.category')}
          </label>
          <Select
            value={bin.category}
            onValueChange={(value) => updateField('category', value)}
            options={categories.map((c) => ({ id: c.id, name: c.name }))}
            colorSwatch={category?.color || DEFAULT_CATEGORY_COLOR}
            aria-label={t('inspector.single.categoryAria')}
            size={variant === 'mobile' ? 'lg' : 'md'}
            fullWidth
          />
        </div>

        {/* Layer - only show for bins on grid (not in staging) */}
        {bin.layerId !== STAGING_ID && layout.layers.length > 1 && (
          <div>
            <label className={`block ${labelSize} text-content-tertiary`}>
              {t('inspector.layer')}
            </label>
            <Select
              value={bin.layerId}
              onValueChange={moveToLayer}
              options={layout.layers.map((l) => ({
                id: l.id,
                name: l.name,
                suffix: l.id === layer?.id ? '(current)' : '',
              }))}
              aria-label={t('inspector.single.layerAria')}
              size={variant === 'mobile' ? 'lg' : 'md'}
              fullWidth
            />
          </div>
        )}

        {/* Label */}
        <div>
          <label className={`block ${labelSize} text-content-tertiary`}>{t('common.label')}</label>
          <BinLabelField
            bin={bin}
            bins={layout.bins}
            onChange={(value) => updateField('label', value)}
            variant={variant}
          />
          <BackgroundMountBoundary mountName="BinSizeSuggestion">
            <BinSizeSuggestion
              label={bin.label}
              drawer={{
                width: layout.drawer.width,
                depth: layout.drawer.depth,
                height: layout.drawer.height,
              }}
              current={{ width: bin.width, depth: bin.depth, height: bin.height }}
              onApply={applySuggestedSize}
              canFit={canApplySuggestedSize}
            />
          </BackgroundMountBoundary>
        </div>

        {placesEnabled && (
          <BinItemsEditor
            key={bin.id}
            items={bin.items}
            label={bin.label}
            onChange={updateItems}
            variant={variant}
          />
        )}

        {/* Linked Design */}
        <Suspense fallback={null}>
          <LinkedDesignSection bin={bin} variant={variant} />
        </Suspense>

        <ExtendToMarginToggle bin={bin} layout={layout} variant={variant} />
        <ExtendAllEdgeBins selected={[bin]} variant={variant} />

        {/* Explicit per-placement overhang, when the bin carries one */}
        <ExpandedFootprint bin={bin} layout={layout} />

        <BinSlantSection key={`slant:${bin.id}`} bin={bin} layout={layout} variant={variant} />

        {/* Notes */}
        <div>
          <label className={`block ${labelSize} text-content-tertiary`}>{t('common.notes')}</label>
          <textarea
            value={bin.notes}
            onChange={(e) =>
              updateField('notes', e.target.value.slice(0, CONSTRAINTS.NOTES_MAX_LENGTH))
            }
            className="input w-full"
            placeholder={t('inspector.notesPlaceholder')}
            aria-label={t('inspector.binNotes')}
            rows={3}
            style={{ resize: 'vertical', minHeight: '60px' }}
          />
          <div className="text-right mt-1 text-micro text-content-tertiary">
            {bin.notes.length}/{CONSTRAINTS.NOTES_MAX_LENGTH}
          </div>
        </div>

        <CustomPropertiesEditor
          customProperties={bin.customProperties}
          onChange={updateCustomProperties}
          variant={variant}
          suggestedKeys={existingPropertyKeys}
        />

        {/* Actions */}
        <div className="flex gap-2">
          {canMoveToStaging && (
            <Button
              variant="secondary"
              type="button"
              onClick={moveToStaging}
              className={`flex-1 ${isMobile ? 'h-12' : ''}`}
            >
              {t('inspector.toStash')}
            </Button>
          )}
          <Button
            variant="danger"
            type="button"
            onClick={requestDelete}
            className={`flex-1 ${isMobile ? 'h-12' : ''}`}
          >
            {t('common.delete')}
          </Button>
        </div>
      </div>
    </div>
  );
}
