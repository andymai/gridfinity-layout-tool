/**
 * Top rim: the stacking lip and how its peak is finished. The fields live in
 * `base` because the lip mates with the next bin's feet, but the controls sit in
 * the Top group beside the lid, the other part on top of the bin.
 */

import { SegmentedControl, SliderInput } from '@/design-system';
import { STACKING_LIP_TARGET } from '@/features/bin-designer/search/controlAvailability';
import { LIP_TIP_STYLES } from '@/features/bin-designer/types';
import { useTranslation } from '@/i18n';
import { FeatureTip } from '../../FeatureTip';
import { FeatureToggle } from '../FeatureToggle';
import { FieldLabel, OptionNotes, SubHeader } from '../shared';
import { useBaseSection } from './useBaseSection';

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
        helpTarget={STACKING_LIP_TARGET}
        checked={state.base.stackingLip}
        onChange={handlers.toggleStackingLip}
        badge={
          <FeatureTip
            tip="stackingLip"
            feature={t('assembledHeight.stackingLip')}
            detail={t('binDesigner.base.stackingLip.hint')}
          />
        }
        disabledReason={state.stackingLipLock}
      />
      {!state.base.stackingLip && (
        <FeatureToggle
          label={t('binDesigner.base.rimFillet')}
          checked={state.base.rimFillet ?? false}
          onChange={handlers.toggleRimFillet}
          disabledReason={state.rimFilletLock}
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
          disabledReason={state.lipNotchesLock}
        />
      )}
    </div>
  );
}
