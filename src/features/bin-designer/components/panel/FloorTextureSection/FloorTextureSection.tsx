/** Raised points or bars on the floor, so a fingertip gets under small flat parts. */

import { FeatureTip } from '../../FeatureTip';
import { FeatureToggle } from '../FeatureToggle';
import { Hint } from '../shared';
import { TextureControls } from '../TextureControls';
import { useFloorTextureSection } from './useFloorTextureSection';

export function FloorTextureSection() {
  const { state, unavailable, handlers, t } = useFloorTextureSection();
  const title = t('binDesigner.floorTexture.title');

  return (
    <FeatureToggle
      label={title}
      checked={state.texture !== undefined}
      onChange={handlers.toggle}
      // A texture already set stays switchable, so a blocked one can be removed.
      disabledReason={state.texture ? undefined : unavailable}
      badge={<FeatureTip tip="floorTexture" feature={title} />}
      experimental
      primaryControls={
        state.texture &&
        (unavailable ? (
          <Hint>{unavailable}</Hint>
        ) : (
          <div className="space-y-3">
            <TextureControls texture={state.texture} onChange={handlers.write} />
            <Hint>
              {state.fits
                ? t('binDesigner.floorTexture.hint', { height: state.heightMm.toFixed(1) })
                : t('binDesigner.floorTexture.tooSmall')}
            </Hint>
          </div>
        ))
      }
    />
  );
}
