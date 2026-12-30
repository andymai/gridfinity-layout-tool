/** Raised points or bars on the floor, so a fingertip gets under small flat parts. */

import { SliderInput } from '@/design-system';
import { TEXTURE_PATTERNS } from '@/features/bin-designer/types/texture';
import { FeatureTip } from '../../FeatureTip';
import { FeatureToggle } from '../FeatureToggle';
import { FieldLabel, Hint, ShapePicker } from '../shared';
import { useFloorTextureSection } from './useFloorTextureSection';

const PATTERN_LABELS = {
  diamond: 'binDesigner.walls.pattern.diamond',
  ribs: 'binDesigner.texture.ribs',
} as const;

export function FloorTextureSection() {
  const { state, unavailable, handlers, t } = useFloorTextureSection();
  const title = t('binDesigner.floorTexture.title');

  return (
    <FeatureToggle
      label={title}
      checked={state.enabled}
      onChange={handlers.toggle}
      // A texture already set stays switchable, so a blocked one can be removed.
      disabledReason={state.enabled ? undefined : unavailable}
      badge={<FeatureTip tip="floorTexture" feature={title} />}
      experimental
      primaryControls={
        state.enabled && unavailable ? (
          <Hint>{unavailable}</Hint>
        ) : (
          <div className="space-y-3">
            <div>
              <FieldLabel>{t('binDesigner.texture.pattern')}</FieldLabel>
              <ShapePicker
                options={TEXTURE_PATTERNS.map((value) => ({
                  value,
                  label: t(PATTERN_LABELS[value]),
                }))}
                value={state.pattern}
                onChange={handlers.setPattern}
                ariaLabel={t('binDesigner.texture.pattern')}
              />
            </div>
            <SliderInput
              label={t('binDesigner.texture.size')}
              value={state.scalePercent}
              onChange={handlers.setScalePercent}
              min={0}
              max={100}
              step={5}
              unit="%"
              info={t('binDesigner.texture.sizeHint')}
            />
            <Hint>
              {state.fits
                ? t('binDesigner.floorTexture.hint', { height: state.heightMm.toFixed(1) })
                : t('binDesigner.floorTexture.tooSmall')}
            </Hint>
          </div>
        )
      }
    />
  );
}
