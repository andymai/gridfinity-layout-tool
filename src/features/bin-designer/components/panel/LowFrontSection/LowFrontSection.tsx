/**
 * Low front: lowers one wall to a short front, with the walls beside it and the
 * dividers sloping up from there, like a parts bin on a workshop shelf.
 */

import { SliderInput } from '@/design-system';
import {
  LOW_FRONT_MAX_ANGLE_DEG,
  LOW_FRONT_MIN_ANGLE_DEG,
  LOW_FRONT_MIN_HEIGHT_MM,
  LOW_FRONT_SIDES,
} from '@/features/bin-designer/types/lowFront';
import { ExperimentalBadge } from '@/shared/components/ExperimentalBadge';
import { FeatureTip } from '../../FeatureTip';
import { FeatureToggle } from '../FeatureToggle';
import { FieldLabel, Hint, SideSelector } from '../shared';
import { useLowFrontSection } from './useLowFrontSection';

export function LowFrontSection() {
  const { state, meta, handlers, t } = useLowFrontSection();

  const sides = LOW_FRONT_SIDES.map((side) => ({
    side,
    label: t(`binDesigner.overhang.side.${side}`),
  }));

  return (
    <FeatureToggle
      label={t('binDesigner.lowFront.title')}
      checked={state.enabled}
      onChange={handlers.toggle}
      // A low front already set stays switchable, so a blocked one can be removed.
      disabledReason={state.enabled ? undefined : meta.unavailable}
      badge={
        <>
          <FeatureTip
            tip="lowFront"
            feature={t('binDesigner.lowFront.title')}
            detail={t('binDesigner.lowFront.aboutDetail')}
          />
          <ExperimentalBadge />
        </>
      }
      primaryControls={
        state.enabled && meta.unavailable ? (
          <Hint>{meta.unavailable}</Hint>
        ) : (
          <div className="space-y-3">
            <div>
              <FieldLabel>{t('binDesigner.lowFront.side')}</FieldLabel>
              <SideSelector
                mode="single"
                sides={sides}
                value={state.side}
                onSelect={handlers.setSide}
                ariaLabel={t('binDesigner.lowFront.side')}
              />
            </div>
            <SliderInput
              label={t('binDesigner.lowFront.height')}
              value={state.heightMm}
              onChange={handlers.setHeight}
              min={LOW_FRONT_MIN_HEIGHT_MM}
              max={meta.maxHeightMm}
              disabled={meta.maxHeightMm <= LOW_FRONT_MIN_HEIGHT_MM}
              unit="mm"
            />
            <SliderInput
              label={t('binDesigner.lowFront.angle')}
              value={state.angleDeg}
              onChange={handlers.setAngle}
              min={LOW_FRONT_MIN_ANGLE_DEG}
              max={LOW_FRONT_MAX_ANGLE_DEG}
              unit="°"
            />
            {state.builtAngleDeg !== null && (
              <Hint>{t('binDesigner.lowFront.steepened', { angle: state.builtAngleDeg })}</Hint>
            )}
            {state.opensLip && (
              <Hint info={t('binDesigner.lowFront.stackingDetail')}>
                {t('binDesigner.lowFront.stacking')}
              </Hint>
            )}
          </div>
        )
      }
    />
  );
}
