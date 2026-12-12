/**
 * Vertical label slots in the outer walls, with the plates they take. Lives in
 * Interior after the label tabs; the slot itself is cut through a wall.
 */

import { Stepper } from '@/design-system';
import { MAX_WALL_LABEL_SLOT_PITCH_CELLS, WALL_PATTERN_SIDES } from '@/features/bin-designer/types';
import { useWallsSection } from './useWallsSection';
import { FeatureToggle } from '../FeatureToggle';
import { FeatureTip } from '../../FeatureTip';
import { LabelPlatesControls } from '../LabelTabsSection/LabelPlatesControls';
import { FieldLabel, Hint, Readout, SideSelector, type SideState } from '../shared';

export function LabelSlotsSection() {
  const { state, handlers, t } = useWallsSection();

  const labelSlotSideStates: SideState[] = WALL_PATTERN_SIDES.map((side) => ({
    side,
    label: t(`binDesigner.lid.side.${side}`),
    active: state.labelSlotSides[side],
    disabled: state.labelSlotSideBlocked[side],
    title: state.labelSlotSideBlocked[side]
      ? t('binDesigner.walls.labelSlots.sides.narrow')
      : undefined,
  }));

  return (
    <FeatureToggle
      label={t('binDesigner.walls.labelSlots.heading')}
      checked={state.labelSlotsEnabled}
      onChange={handlers.toggleLabelSlots}
      disabledReason={state.labelSlotsDisabledReason}
      badge={
        <FeatureTip
          tip="labelSlots"
          feature={t('binDesigner.walls.labelSlots.heading')}
          detail={t('binDesigner.walls.labelSlots.hint')}
        />
      }
      primaryControls={
        <>
          <div>
            <FieldLabel>{t('binDesigner.walls.labelSlots.sides')}</FieldLabel>
            <SideSelector
              sides={labelSlotSideStates}
              onToggle={handlers.toggleLabelSlotSide}
              ariaLabel={t('binDesigner.walls.labelSlots.sides')}
            />
            {state.labelSlotSidesNote && (
              <p className="mt-1 text-label leading-relaxed text-content-tertiary">
                {state.labelSlotSidesNote}
              </p>
            )}
          </div>
          <div>
            <FieldLabel>{t('binDesigner.walls.labelSlots.spacing')}</FieldLabel>
            <Stepper
              aria-label={t('binDesigner.walls.labelSlots.spacing')}
              value={state.labelSlotEveryCells}
              onStep={handlers.stepLabelSlotEveryCells}
              min={1}
              max={MAX_WALL_LABEL_SLOT_PITCH_CELLS}
              displayValue={
                state.labelSlotEveryCells === 1
                  ? t('binDesigner.walls.labelSlots.everyCell')
                  : t('binDesigner.walls.labelSlots.everyNCells', {
                      count: state.labelSlotEveryCells,
                    })
              }
              size="sm"
              fullWidth
            />
          </div>
          {state.labelSlotCount > 0 && (
            <Readout>
              {t('binDesigner.walls.labelSlots.count', { count: state.labelSlotCount })}
            </Readout>
          )}
          {state.labelSlotNotes.map((note) => (
            <Hint key={note}>{note}</Hint>
          ))}
          {state.labelSlotPlatesHere && <LabelPlatesControls />}
        </>
      }
    />
  );
}
