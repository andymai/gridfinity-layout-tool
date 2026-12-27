/**
 * Sliding-lid controls: where the channel sits, which wall it opens through,
 * how you get hold of it, and whether it clicks shut.
 *
 * Its own file for the reason `LidGripControls` is: these are the knobs of one
 * attachment mode, and inlining them puts a section the other three modes never
 * render in the middle of the panel that renders for all four.
 *
 * The sliding clearance is deliberately NOT here — it lives under the panel's
 * Advanced disclosure with the other millimetre knobs, because it is the one
 * number with a right answer for a given printer and no right answer in
 * general, and that is a tuning job rather than a choice.
 */

import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import {
  LID_RAIL_SIDES,
  LID_SLIDE_PLACEMENTS,
  LID_SLIDE_PULLS,
} from '@/features/bin-designer/types';
import { SLIDE_SAG_SPAN_MM } from '@/shared/utils/slideLidPlan';
import { FeatureToggle } from '../FeatureToggle';
import { FieldLabel, OptionNotes, Readout, SideSelector } from '../shared';
import { useLidSlide } from './useLidSlide';

export function SlideControls() {
  const t = useTranslation();
  const { slide, freeSpanMm, sagThicknessMm, setPlacement, setEntrySide, setPull, toggleDetent } =
    useLidSlide();

  return (
    <div className="space-y-2">
      <div>
        <FieldLabel
          info={
            <OptionNotes
              options={LID_SLIDE_PLACEMENTS.map((mode) => ({
                label: t(`binDesigner.lid.slide.placement.${mode}`),
                note: t(`binDesigner.lid.slide.placement.${mode}Hint`),
              }))}
            />
          }
        >
          {t('binDesigner.lid.slide.placement')}
        </FieldLabel>
        <SegmentedControl
          aria-label={t('binDesigner.lid.slide.placement')}
          activeStyle="accent"
          fullWidth
          size="sm"
          value={slide.placement}
          onChange={setPlacement}
          options={LID_SLIDE_PLACEMENTS.map((mode) => ({
            value: mode,
            label: t(`binDesigner.lid.slide.placement.${mode}`),
          }))}
        />
      </div>

      <div>
        <FieldLabel info={t('binDesigner.lid.slide.entrySideHint')}>
          {t('binDesigner.lid.slide.entrySide')}
        </FieldLabel>
        <SideSelector
          mode="single"
          ariaLabel={t('binDesigner.lid.slide.entrySide')}
          value={slide.entrySide}
          onSelect={setEntrySide}
          sides={LID_RAIL_SIDES.map((side) => ({
            side,
            label: t(`binDesigner.lid.side.${side}`),
          }))}
        />
      </div>

      <div>
        <FieldLabel
          info={
            <OptionNotes
              options={LID_SLIDE_PULLS.map((mode) => ({
                label: t(`binDesigner.lid.slide.pull.${mode}`),
                note: t(`binDesigner.lid.slide.pull.${mode}Hint`),
              }))}
            />
          }
        >
          {t('binDesigner.lid.slide.pull')}
        </FieldLabel>
        <SegmentedControl
          aria-label={t('binDesigner.lid.slide.pull')}
          activeStyle="accent"
          fullWidth
          size="sm"
          value={slide.pull}
          onChange={setPull}
          options={LID_SLIDE_PULLS.map((mode) => ({
            value: mode,
            label: t(`binDesigner.lid.slide.pull.${mode}`),
          }))}
        />
      </div>

      <FeatureToggle
        label={t('binDesigner.lid.slide.detent')}
        checked={slide.detent}
        onChange={toggleDetent}
        info={t('binDesigner.lid.slide.detentHint')}
      />

      {/* The plan's own account of the span, so the sag advice names a real
          number rather than a rule of thumb. */}
      {freeSpanMm !== null && (
        <Readout>
          {t('binDesigner.lid.slide.spanReadout', {
            span: freeSpanMm.toFixed(1),
          })}
        </Readout>
      )}
      {/* Same gate as the `slideLongSpan` warning, so the number that answers
          it appears exactly when the warning does. */}
      {freeSpanMm !== null && freeSpanMm > SLIDE_SAG_SPAN_MM && sagThicknessMm !== null && (
        <Readout>
          {t('binDesigner.lid.slide.sagThicknessReadout', {
            thickness: sagThicknessMm.toFixed(1),
          })}
        </Readout>
      )}
    </div>
  );
}
