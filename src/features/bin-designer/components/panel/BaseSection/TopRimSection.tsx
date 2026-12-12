/**
 * Top rim: the stacking lip and how its peak is finished. The fields live in
 * `base` because the lip mates with the next bin's feet, but the controls sit in
 * the Top group beside the lid, the other part on top of the bin.
 */

import { SegmentedControl, SliderInput } from '@/design-system';
import { LIP_TIP_STYLES } from '@/features/bin-designer/types';
import { useTranslation } from '@/i18n';
import type { LipNotchBlocker } from '@/shared/utils/lipNotchPlan';
import { FeatureTip } from '../../FeatureTip';
import { FeatureToggle } from '../FeatureToggle';
import { FieldLabel, OptionNotes, SubHeader } from '../shared';
import { useBaseSection } from './useBaseSection';

/** `noLip` has no entry: the toggle is only rendered while the lip is on. */
const LIP_NOTCH_BLOCKED = {
  lid: 'binDesigner.base.lipNotches.blockedLid',
  shape: 'binDesigner.base.lipNotches.blockedShape',
  overhang: 'binDesigner.base.lipNotches.blockedOverhang',
  lattice: 'binDesigner.base.lipNotches.blockedLattice',
  size: 'binDesigner.base.lipNotches.blockedSize',
  singleCell: 'binDesigner.base.lipNotches.blockedSingleCell',
} as const satisfies Record<Exclude<LipNotchBlocker, 'noLip'>, string>;

export function TopRimSection() {
  const { state, handlers } = useBaseSection();
  const t = useTranslation();

  return (
    <div className="space-y-2">
      <SubHeader>{t('binDesigner.base.section.stacking')}</SubHeader>
      {/* Shares the assembled-height breakdown's noun (the same lip, named
          once) rather than duplicating the string across every locale. */}
      <FeatureToggle
        label={t('assembledHeight.stackingLip')}
        checked={state.base.stackingLip}
        onChange={handlers.toggleStackingLip}
        badge={
          <FeatureTip
            tip="stackingLip"
            feature={t('assembledHeight.stackingLip')}
            detail={t('binDesigner.base.stackingLip.hint')}
          />
        }
        disabledReason={state.slanted ? t('binDesigner.slant.noStackingLip') : undefined}
      />
      {!state.base.stackingLip && (
        <FeatureToggle
          label={t('binDesigner.base.rimFillet')}
          checked={state.base.rimFillet ?? false}
          onChange={handlers.toggleRimFillet}
          disabledReason={
            state.rimFilletAvailable ? undefined : t('binDesigner.base.rimFillet.unavailable')
          }
          info={t('binDesigner.base.rimFillet.hint')}
          primaryControls={
            <SliderInput
              label={t('binDesigner.base.rimFillet.radius')}
              value={state.rimFilletRadius}
              onChange={handlers.setRimFilletRadius}
              min={0.1}
              max={state.rimFilletMax}
              step={0.05}
              unit="mm"
            />
          }
        />
      )}
      {state.base.stackingLip && (
        <div className="space-y-1 pt-1">
          <FieldLabel
            info={
              <OptionNotes
                options={LIP_TIP_STYLES.map((tip) => ({
                  label: t(`binDesigner.base.lipTip.${tip}`),
                  note: t(`binDesigner.base.lipTip.${tip}.hint`),
                }))}
              />
            }
          >
            {t('binDesigner.base.lipTip')}
          </FieldLabel>
          <SegmentedControl
            options={LIP_TIP_STYLES.map((tip) => ({
              value: tip,
              label: t(`binDesigner.base.lipTip.${tip}`),
            }))}
            value={state.lipTip}
            onChange={handlers.setLipTip}
            aria-label={t('binDesigner.base.lipTip')}
            size="sm"
            fullWidth
          />
        </div>
      )}
      {state.base.stackingLip && (
        <FeatureToggle
          label={t('binDesigner.base.lipNotches')}
          checked={state.lipNotches}
          onChange={handlers.toggleLipNotches}
          badge={
            <FeatureTip
              tip="lipNotches"
              feature={t('binDesigner.base.lipNotches')}
              detail={t('binDesigner.base.lipNotchesDetail')}
            />
          }
          disabledReason={
            state.lipNotchBlocker === null || state.lipNotchBlocker === 'noLip'
              ? undefined
              : t(LIP_NOTCH_BLOCKED[state.lipNotchBlocker])
          }
        />
      )}
    </div>
  );
}
