import type { ReactNode } from 'react';
import { MAGNET_CLEARANCE_MAX_MM } from '@/core/baseplateDefaults';
import { SliderInput } from '@/design-system';
import { useTranslation } from '@/i18n';
import { Readout } from '@/shared/components/PanelText';
import { saveMagnetClearance } from '@/shared/utils/magnetClearanceMemory';
import { MAGNET_DIAMETER_STEP_MM } from '@/shared/utils/magnetDiameter';
import {
  clearanceRange,
  diameterBetweenRibs,
  joinMagnetFit,
  RIBBED_CLEARANCE_MIN_MM,
  splitMagnetHole,
  withClearance,
  withMagnet,
} from '@/shared/utils/magnetFit';
import type { HoleLimits, MagnetFit, MagnetHole } from '@/shared/utils/magnetFit';

interface MagnetFitFieldsProps {
  readonly label: string;
  readonly labelAddon?: ReactNode;
  readonly hole: number;
  readonly clearance: number | undefined;
  readonly limits: HoleLimits;
  readonly crushRibs: boolean;
  readonly onChange: (hole: MagnetHole) => void;
  readonly onCommit?: () => void;
}

/** The magnet size, the clearance added to it, and the hole that the two make. */
export function MagnetFitFields({
  label,
  labelAddon,
  hole,
  clearance,
  limits,
  crushRibs,
  onChange,
  onCommit,
}: MagnetFitFieldsProps) {
  const t = useTranslation();
  const fit = splitMagnetHole(hole, clearance);
  const clearances = clearanceRange(fit.magnet, limits);
  // The slider goes past the limit, and a write that changes nothing would
  // still add an undo step and clear redo.
  const change = (next: MagnetFit): void => {
    if (next.magnet === fit.magnet && next.clearance === fit.clearance) return;
    onChange(joinMagnetFit(next));
  };

  return (
    <>
      <SliderInput
        label={label}
        labelAddon={labelAddon}
        value={fit.magnet}
        onChange={(magnet) => change(withMagnet(fit, magnet, limits))}
        onCommit={onCommit}
        // Fixed ends, so that the thumb stays still while the clearance moves.
        min={Math.max(MAGNET_DIAMETER_STEP_MM, limits.min - MAGNET_CLEARANCE_MAX_MM)}
        max={limits.max}
        step={MAGNET_DIAMETER_STEP_MM}
        unit="mm"
      />
      <SliderInput
        label={t('common.magnetFit.clearance')}
        value={fit.clearance}
        onChange={(value) => {
          const next = withClearance(fit, value, limits);
          saveMagnetClearance(next.clearance);
          change(next);
        }}
        onCommit={onCommit}
        min={clearances.min}
        max={Math.max(clearances.max, clearances.min + MAGNET_DIAMETER_STEP_MM)}
        step={MAGNET_DIAMETER_STEP_MM}
        unit="mm"
        info={t('common.magnetFit.clearanceInfo')}
        disabled={clearances.max <= clearances.min}
      />
      <Readout>
        {crushRibs
          ? t('common.magnetFit.holeRibs', { hole, ribs: diameterBetweenRibs(hole) })
          : t('common.magnetFit.hole', { hole })}
      </Readout>
      {crushRibs && fit.clearance < RIBBED_CLEARANCE_MIN_MM && (
        <p className="text-label leading-relaxed text-warning">
          {t('common.magnetFit.ribsTight', { min: RIBBED_CLEARANCE_MIN_MM })}
        </p>
      )}
    </>
  );
}
