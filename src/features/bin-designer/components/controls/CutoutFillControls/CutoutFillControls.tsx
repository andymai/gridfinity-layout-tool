/**
 * Fill level for a cutout bin, shown in both cutout editors.
 *
 * One component rather than a slider in each, because the sidebar editor grew
 * the control and the workspace never did, which is what made a shipped feature
 * look like a missing one (#3697).
 *
 * The slider swaps which end it measures from rather than offering two numbers:
 * `topOffset` is the only stored value, so a second input would be a second
 * source of truth for one plane. The unselected reading is shown underneath so
 * the conversion is never a mystery.
 *
 * Both readings are of the fill as built. The slider keeps its whole range where
 * the lip or the lid magnets hold the fill lower, so that its steps stay on round
 * numbers. A value in that part means "as high as the bin lets it", and is stored
 * as the rim.
 */

import { useShallow } from 'zustand/react/shallow';
import { SegmentedControl, SliderInput } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store';
import { CUTOUT_FILL_REFERENCES } from '@/features/bin-designer/types';
import {
  CUTOUT_FILL_STEP_MM,
  MIN_CUTOUT_FILL_MM,
  cutoutFillHeightMm,
  cutoutWallHeightMm,
  fillSeatMm,
  maxCutoutTopOffsetMm,
  solidFillOffsetMm,
  stackSeatMm,
  topOffsetForFillHeight,
} from '@/shared/utils/cutoutFill';

const round2 = (mm: number): number => Math.round(mm * 100) / 100;

function fmt(mm: number): string {
  return `${round2(mm)}mm`;
}

export function CutoutFillControls() {
  const t = useTranslation();
  const { topOffset, stored, seat, stackSeat, fillReference, wallHeight } = useDesignerStore(
    useShallow((s) => ({
      topOffset: round2(solidFillOffsetMm(s.params)),
      stored: s.params.cutoutConfig.topOffset,
      seat: fillSeatMm(s.params),
      stackSeat: stackSeatMm(s.params),
      fillReference: s.params.cutoutConfig.fillReference ?? 'rim',
      // Derived here rather than passed in, so the two editors cannot disagree
      // about the height the slider is bounded by.
      wallHeight: cutoutWallHeightMm(s.params),
    }))
  );
  const updateCutoutConfig = useDesignerStore((s) => s.updateCutoutConfig);

  const fillHeight = round2(cutoutFillHeightMm(wallHeight, topOffset));
  const fromFloor = fillReference === 'floor';

  const setOffset = (next: number): void => {
    const asked = next > seat ? next : 0;
    if (asked !== stored) updateCutoutConfig({ topOffset: asked });
  };

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <span className="block text-micro text-content-tertiary">
          {t('binDesigner.cutouts.fillMeasuredFrom')}
        </span>
        <SegmentedControl
          size="sm"
          aria-label={t('binDesigner.cutouts.fillMeasuredFrom')}
          options={CUTOUT_FILL_REFERENCES.map((reference) => ({
            value: reference,
            label:
              reference === 'rim'
                ? t('binDesigner.cutouts.fillFromRim')
                : t('binDesigner.cutouts.fillFromFloor'),
          }))}
          value={fillReference}
          onChange={(reference) => updateCutoutConfig({ fillReference: reference })}
        />
      </div>

      {fromFloor ? (
        <SliderInput
          label={t('binDesigner.cutouts.fillHeight')}
          value={fillHeight}
          onChange={(next) => setOffset(topOffsetForFillHeight(wallHeight, next))}
          min={MIN_CUTOUT_FILL_MM}
          max={wallHeight}
          step={CUTOUT_FILL_STEP_MM}
          unit="mm"
          info={t('binDesigner.cutouts.fillBelowRim', { mm: fmt(topOffset) })}
        />
      ) : (
        <SliderInput
          label={t('binDesigner.cutouts.topOffset')}
          value={topOffset}
          onChange={setOffset}
          min={0}
          max={maxCutoutTopOffsetMm(wallHeight)}
          step={CUTOUT_FILL_STEP_MM}
          unit="mm"
          info={t('binDesigner.cutouts.fillAboveFloor', { mm: fmt(fillHeight) })}
        />
      )}

      {seat > stored && (
        <p className="text-micro leading-relaxed text-content-tertiary">
          {seat > stackSeat
            ? t('binDesigner.cutouts.fillMagnetHint')
            : t('binDesigner.cutouts.fillSeatHint')}
        </p>
      )}
      <p className="text-micro leading-relaxed text-content-disabled">
        {fromFloor ? t('binDesigner.cutouts.fillHintFloor') : t('binDesigner.cutouts.fillHintRim')}
      </p>
    </div>
  );
}
