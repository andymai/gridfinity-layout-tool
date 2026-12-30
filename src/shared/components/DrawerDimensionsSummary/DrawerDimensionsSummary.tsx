import { useCallback, useState } from 'react';
import { Button } from '@/design-system';
import { PlusIcon, RulerIcon, SparklesIcon, XIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import type { MeasuredDrawerMm } from '@/core/types';
import type { DrawerFitSuggestion, DrawerNoFit } from '@/shared/hooks/useDrawerSettings';
import type { DrawerCeilingFit } from '@/shared/utils/drawerCeiling';
import { OVERFLOW_EPSILON_MM, gridOverflowMm } from '@/shared/utils/gridOverflow';
import { setMeasureUnit, useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { EditableDimensions } from '../EditableDimensions';

interface DrawerDimensionsSummaryProps {
  /** The user's stored tape-measure reading, when one exists. */
  readonly measuredMm: MeasuredDrawerMm | undefined;
  /** Derived grid dimensions in mm. */
  readonly gridWidthMm: number;
  readonly gridDepthMm: number;
  readonly gridHeightMm: number;
  readonly minMm: number;
  readonly maxMm: number;
  readonly minHeightMm: number;
  readonly maxHeightMm: number;
  readonly onCommit: (widthMm: number, depthMm: number, heightMm?: number) => void;
  readonly suggestion: DrawerFitSuggestion | null | undefined;
  /** The baseplate reaches the walls, so no space is free. */
  readonly plateFillsGap: boolean;
  /** The same, once the suggestion is accepted. */
  readonly fitFillsGap: boolean;
  readonly noFit: DrawerNoFit | null;
  readonly onAcceptSuggestion: () => void;
  readonly onDismissSuggestion: () => void;
  readonly onClearMeasurement: () => void;
  /**
   * Height fit for the whole layout, or null when the drawer height is
   * unmeasured. Separate from the width/depth overflow above it because a
   * printed stack is not a grid dimension: it carries the lip and the plate,
   * neither of which `gridHeightMm` knows about.
   */
  readonly ceiling: DrawerCeilingFit | null;
  /** Platform variant: mobile enlarges tap targets. */
  readonly variant?: 'desktop' | 'mobile';
}

/**
 * The drawer-size line in the settings panels: a click-to-edit measured
 * size (same pattern as the baseplate panel), the derived grid fit + slack
 * beneath it, and a dismissible tighter-half-unit-fit suggestion. Without a
 * measurement it names the grid's own size and offers to add one, so a
 * grid-derived size is never read as the drawer. Rendered by both the desktop
 * Sidebar and the mobile settings sheet.
 */
export function DrawerDimensionsSummary({
  measuredMm,
  gridWidthMm,
  gridDepthMm,
  gridHeightMm,
  minMm,
  maxMm,
  minHeightMm,
  maxHeightMm,
  onCommit,
  suggestion,
  plateFillsGap,
  fitFillsGap,
  noFit,
  onAcceptSuggestion,
  onDismissSuggestion,
  onClearMeasurement,
  ceiling,
  variant = 'desktop',
}: DrawerDimensionsSummaryProps) {
  const t = useTranslation();
  const { unit, symbol, format: fmt, withUnit } = useMeasureUnit();

  const hasMeasurement = measuredMm !== undefined;
  const displayWidth = measuredMm?.width ?? gridWidthMm;
  const displayDepth = measuredMm?.depth ?? gridDepthMm;
  const displayHeight = measuredMm?.height ?? gridHeightMm;

  const overflow = gridOverflowMm({ width: gridWidthMm, depth: gridDepthMm }, measuredMm);
  const hasOverflow = overflow !== null;
  const overflowWidth = overflow?.width ?? 0;
  const overflowDepth = overflow?.depth ?? 0;

  // The height field is seeded with the derived grid height when no height
  // was measured. Committing that seed unchanged must not record it as a
  // measurement — only pass height through when the user measured one
  // before or actually edited the field.
  const measuredHeight = measuredMm?.height;
  const handleCommit = useCallback(
    (widthMm: number, depthMm: number, heightMm?: number) => {
      const heightWasSeeded =
        measuredHeight === undefined &&
        heightMm !== undefined &&
        Math.abs(heightMm - gridHeightMm) < OVERFLOW_EPSILON_MM;
      onCommit(widthMm, depthMm, heightWasSeeded ? undefined : heightMm);
    },
    [onCommit, measuredHeight, gridHeightMm]
  );

  const actionClass = variant === 'mobile' ? 'text-sm h-9' : 'text-xs h-7';
  const [adding, setAdding] = useState(false);
  const handleEditingChange = useCallback((open: boolean) => {
    if (!open) setAdding(false);
  }, []);

  return (
    <div className="space-y-1.5 pt-2">
      {hasMeasurement || adding ? (
        <div className="flex items-center justify-center gap-1 text-content-tertiary">
          <RulerIcon size="xs" className="flex-shrink-0" />
          <EditableDimensions
            widthMm={displayWidth}
            depthMm={displayDepth}
            heightMm={displayHeight}
            minMm={minMm}
            maxMm={maxMm}
            minHeightMm={minHeightMm}
            maxHeightMm={maxHeightMm}
            onCommit={handleCommit}
            variant="secondary"
            aria-label={t('drawerDims.editAria')}
            widthLabel={withUnit(t('drawerDims.widthLabel'))}
            depthLabel={withUnit(t('drawerDims.depthLabel'))}
            heightLabel={withUnit(t('drawerDims.heightLabel'))}
            unit={unit}
            unitSymbol={symbol}
            initialEditing={adding && !hasMeasurement}
            onEditingChange={handleEditingChange}
            onUnitChange={setMeasureUnit}
          />
          {hasMeasurement && (
            <Button
              variant="ghost"
              type="button"
              onClick={onClearMeasurement}
              aria-label={t('drawerDims.clear')}
              title={t('drawerDims.clear')}
              className="!p-0.5 hover:bg-transparent hover:text-content-secondary"
            >
              <XIcon size="xs" />
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-0.5">
          <p className="flex items-center justify-center gap-1 text-xs tabular-nums text-content-secondary">
            <RulerIcon size="xs" className="flex-shrink-0 text-content-tertiary" />
            {t('drawerDims.gridSize', {
              unit: symbol,
              width: fmt(gridWidthMm),
              depth: fmt(gridDepthMm),
            })}
          </p>
          <Button
            variant="ghost"
            type="button"
            onClick={() => setAdding(true)}
            className={`!px-1 !py-0.5 gap-1 text-accent hover:bg-transparent hover:underline ${variant === 'mobile' ? 'text-sm' : 'text-micro'}`}
          >
            <PlusIcon size="xs" />
            {t('drawerDims.addMeasured')}
          </Button>
        </div>
      )}

      {hasMeasurement &&
        (noFit !== null ? (
          <p className="text-center text-micro text-warning tabular-nums">
            {t('drawerDims.noFit', {
              unit: symbol,
              width: fmt(noFit.minWidthMm),
              depth: fmt(noFit.minDepthMm),
            })}
          </p>
        ) : hasOverflow ? (
          <p className="text-center text-micro text-warning">
            {t('drawerDims.overflow', {
              unit: symbol,
              width: fmt(Math.max(0, overflowWidth)),
              depth: fmt(Math.max(0, overflowDepth)),
            })}
          </p>
        ) : plateFillsGap ? (
          <div className="text-center text-micro text-content-tertiary tabular-nums">
            <p>
              {t('drawerDims.gridSize', {
                unit: symbol,
                width: fmt(gridWidthMm),
                depth: fmt(gridDepthMm),
              })}
            </p>
            <p>
              {t('drawerDims.plateFills', {
                unit: symbol,
                width: fmt(Math.max(0, measuredMm.width - gridWidthMm)),
                depth: fmt(Math.max(0, measuredMm.depth - gridDepthMm)),
              })}
            </p>
          </div>
        ) : (
          <p className="text-center text-micro text-content-tertiary tabular-nums">
            {t('drawerDims.fit', {
              unit: symbol,
              width: fmt(gridWidthMm),
              depth: fmt(gridDepthMm),
              freeWidth: fmt(Math.max(0, measuredMm.width - gridWidthMm)),
              freeDepth: fmt(Math.max(0, measuredMm.depth - gridDepthMm)),
            })}
          </p>
        ))}

      {/* An empty layout (tallestMm 0) has no stack to judge, so no fit claim. */}
      {ceiling === null ? (
        hasMeasurement && (
          <p className="text-center text-micro text-content-tertiary">
            {t('drawerCeiling.measurePrompt')}
          </p>
        )
      ) : ceiling.tallestMm === 0 ? null : ceiling.fits ? (
        <p className="text-center text-micro text-content-tertiary tabular-nums">
          {t('drawerCeiling.fits', { unit: symbol, slack: fmt(Math.max(0, ceiling.slackMm)) })}
        </p>
      ) : (
        <p className="text-center text-micro text-warning tabular-nums">
          {t('drawerCeiling.overflow', { unit: symbol, over: fmt(-ceiling.slackMm) })}
        </p>
      )}

      {suggestion !== null && suggestion !== undefined && (
        <div
          role="status"
          className="rounded-md border border-accent/40 bg-accent/5 p-2 space-y-1.5"
        >
          <div className="flex items-start gap-1.5">
            <SparklesIcon size="xs" className="mt-0.5 flex-shrink-0 text-accent" />
            <div className="flex-1 text-micro text-content-secondary">
              <div className="font-medium text-content">
                {t('drawerDims.suggestionTitle', {
                  width: String(suggestion.width),
                  depth: String(suggestion.depth),
                })}
              </div>
              <div>
                {fitFillsGap
                  ? t('drawerDims.plateFills', {
                      unit: symbol,
                      width: fmt(suggestion.slackWidthMm),
                      depth: fmt(suggestion.slackDepthMm),
                    })
                  : t('drawerDims.suggestionDetail', {
                      unit: symbol,
                      freeWidth: fmt(suggestion.slackWidthMm),
                      freeDepth: fmt(suggestion.slackDepthMm),
                    })}
              </div>
              {suggestion.isHalf && <div>{t('drawerDims.suggestionHalfNote')}</div>}
            </div>
            <Button
              variant="ghost"
              type="button"
              onClick={onDismissSuggestion}
              aria-label={t('drawerDims.suggestionDismiss')}
              className="!p-0.5 hover:bg-transparent"
            >
              <XIcon size="xs" />
            </Button>
          </div>
          <Button
            variant="secondary"
            fullWidth
            type="button"
            onClick={onAcceptSuggestion}
            className={actionClass}
          >
            {t('drawerDims.suggestionUse')}
          </Button>
        </div>
      )}
    </div>
  );
}
