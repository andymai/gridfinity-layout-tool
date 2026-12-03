/**
 * The keep-apart rule for a bin's cutouts, shown in both cutout editors. The
 * gap and the edge stay in view with the switch off, because a cutout set to
 * keep apart on its own still uses them.
 */

import { SegmentedControl, Stepper, Switch } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store';
import {
  CUTOUT_SPACING_EDGES,
  DEFAULT_CUTOUT_SPACING,
  MAX_CUTOUT_GAP_MM,
  MIN_CUTOUT_GAP_MM,
  type CutoutSpacing,
} from '@/features/bin-designer/types';
import { clamp } from '@/shared/utils/math';

const GAP_STEP_MM = 0.2;

export function CutoutSpacingControls() {
  const t = useTranslation();
  const spacing = useDesignerStore((s) => s.params.cutoutConfig.spacing) ?? DEFAULT_CUTOUT_SPACING;
  const updateCutoutConfig = useDesignerStore((s) => s.updateCutoutConfig);
  const update = (patch: Partial<CutoutSpacing>): void =>
    updateCutoutConfig({ spacing: { ...spacing, ...patch } });
  const toGap = (mm: number): number =>
    clamp(Number(mm.toFixed(2)), MIN_CUTOUT_GAP_MM, MAX_CUTOUT_GAP_MM);
  const gapLabel = t('binDesigner.cutouts.spacingGap');

  return (
    <div className="space-y-2">
      <Switch
        size="sm"
        checked={spacing.keepApart}
        onChange={(keepApart) => update({ keepApart })}
        label={t('binDesigner.cutouts.keepApart')}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-content-secondary">
          {gapLabel}
          <span className="ml-1 text-content-tertiary">mm</span>
        </span>
        <Stepper
          size="sm"
          value={spacing.gapMm}
          onChange={(mm) => update({ gapMm: toGap(mm) })}
          onStep={(delta) => update({ gapMm: toGap(spacing.gapMm + delta * GAP_STEP_MM) })}
          min={MIN_CUTOUT_GAP_MM}
          max={MAX_CUTOUT_GAP_MM}
          step={GAP_STEP_MM}
          inputDecimals={2}
          aria-label={gapLabel}
        />
      </div>
      <div className="space-y-1">
        <span className="block text-micro text-content-tertiary">
          {t('binDesigner.cutouts.spacingMeasureFrom')}
        </span>
        <SegmentedControl
          size="sm"
          aria-label={t('binDesigner.cutouts.spacingMeasureFrom')}
          options={CUTOUT_SPACING_EDGES.map((edge) => ({
            value: edge,
            label:
              edge === 'feature'
                ? t('binDesigner.cutouts.spacingFeatureEdge')
                : t('binDesigner.cutouts.spacingHoleEdge'),
          }))}
          value={spacing.measureFrom}
          onChange={(measureFrom) => update({ measureFrom })}
        />
      </div>
      <p className="text-micro leading-relaxed text-content-disabled">
        {t('binDesigner.cutouts.spacingHint')}
      </p>
    </div>
  );
}
