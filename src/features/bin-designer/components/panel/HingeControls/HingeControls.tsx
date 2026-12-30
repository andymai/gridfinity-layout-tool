/**
 * Hinged-lid controls: which wall the lid swings from, and what holds it shut.
 *
 * Its own file for the reason `SlideControls` and `LidGripControls` are: these
 * are the knobs of one attachment mode, and inlining them puts a section the
 * other four modes never render in the middle of a panel that renders for all
 * five.
 *
 * Two knobs and a readout, and the readout is the point. The pin is user-
 * supplied hardware — a filament offcut — so the one number nobody can measure
 * off the model is the length to cut it to, and it changes every time the bin
 * is resized. Quoting it here and again in the export dialog is what makes the
 * hinge assemblable without a ruler.
 *
 * The running fit is deliberately NOT here: it lives under the panel's Advanced
 * disclosure with the other millimetre knobs, because it is the one hinge
 * number with a right answer for a given printer and no right answer in
 * general. Same placement, and the same argument, as the sliding clearance.
 */

import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import { LID_HINGE_CATCHES, LID_HINGE_PIN_MM, LID_RAIL_SIDES } from '@/features/bin-designer/types';
import { splitMagnetHole } from '@/shared/utils/magnetFit';
import { FieldLabel, OptionNotes, Readout, SideSelector } from '../shared';
import { useLidHinge } from './useLidHinge';

export function HingeControls() {
  const t = useTranslation();
  const { hinge, magnet, pinLengths, setSide, setCatch } = useLidHinge();
  const magnetName = t('common.magnetFit.summary', {
    diameter: splitMagnetHole(magnet.diameter, magnet.clearance).magnet,
    depth: magnet.depth,
  });

  return (
    <div className="space-y-2">
      <div>
        <FieldLabel info={t('binDesigner.lid.hinge.sideHint')}>
          {t('binDesigner.lid.hinge.side')}
        </FieldLabel>
        <SideSelector
          mode="single"
          ariaLabel={t('binDesigner.lid.hinge.side')}
          value={hinge.side}
          onSelect={setSide}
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
              options={LID_HINGE_CATCHES.map((mode) => ({
                label: t(`binDesigner.lid.hinge.catch.${mode}`),
                note: t(`binDesigner.lid.hinge.catch.${mode}Hint`),
              }))}
            />
          }
        >
          {t('binDesigner.lid.hinge.catch')}
        </FieldLabel>
        <SegmentedControl
          aria-label={t('binDesigner.lid.hinge.catch')}
          activeStyle="accent"
          fullWidth
          size="sm"
          value={hinge.catchMode}
          onChange={setCatch}
          options={LID_HINGE_CATCHES.map((mode) => ({
            value: mode,
            label: t(`binDesigner.lid.hinge.catch.${mode}`),
          }))}
        />
      </div>

      {hinge.catchMode === 'magnets' && (
        <Readout>
          {t('binDesigner.lid.hinge.magnetSize', {
            magnet: magnetName,
            fold: t('binDesigner.lid.advanced'),
          })}
        </Readout>
      )}

      {/* The plan's own numbers, never the panel's. A run per unbroken stretch
          of wall, so a bin whose hinge wall is split by a cutout genuinely
          needs two offcuts — and saying "1 pin" there would be wrong in the
          one case the segmentation exists to handle. */}
      {pinLengths.length === 1 && (
        <Readout>
          {t('binDesigner.lid.hinge.pinOne', {
            diameter: LID_HINGE_PIN_MM.toFixed(2),
            length: pinLengths[0].toFixed(1),
          })}
        </Readout>
      )}
      {pinLengths.length > 1 && (
        <Readout>
          {t('binDesigner.lid.hinge.pinMany', {
            count: pinLengths.length,
            diameter: LID_HINGE_PIN_MM.toFixed(2),
            lengths: pinLengths.map((mm) => mm.toFixed(1)).join(' + '),
          })}
        </Readout>
      )}
    </div>
  );
}
