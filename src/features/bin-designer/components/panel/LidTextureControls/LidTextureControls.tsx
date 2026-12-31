/** Pits or grooves cut into the top of the lid, for grip and looks. */

import { LID_TEXTURE_PLATE_MM } from '@/shared/utils/lidTexturePlan';
import { FeatureTip } from '../../FeatureTip';
import { FeatureToggle } from '../FeatureToggle';
import { DependencyHint, Hint } from '../shared';
import { TextureControls } from '../TextureControls';
import { useLidTexture } from './useLidTexture';

export function LidTextureControls() {
  const { state, unavailable, handlers, t } = useLidTexture();
  const title = t('binDesigner.lidTexture.title');
  const thickness = LID_TEXTURE_PLATE_MM;

  const fitNote = (): string | null => {
    if (!state.hasRoom) return t('binDesigner.lidTexture.noRoom');
    if (state.depthMm === null) return null;
    return t('binDesigner.lidTexture.hint', { depth: state.depthMm.toFixed(1) });
  };
  const note = fitNote();

  return (
    <section data-help-target="bd-lid-texture" className="space-y-2">
      <FeatureToggle
        label={title}
        checked={state.texture !== undefined}
        onChange={handlers.toggle}
        // A texture already set stays switchable, so a blocked one can be removed.
        disabledReason={state.texture ? undefined : unavailable}
        badge={<FeatureTip tip="lidTexture" feature={title} />}
        experimental
        primaryControls={
          state.texture &&
          (unavailable ? (
            <Hint>{unavailable}</Hint>
          ) : (
            <div className="space-y-3">
              <TextureControls texture={state.texture} onChange={handlers.write} />
              {note && <Hint>{note}</Hint>}
              {state.raisedFromMm !== null && (
                <Hint>
                  {t('binDesigner.lidTexture.raised', { from: state.raisedFromMm, thickness })}
                </Hint>
              )}
              {state.thin && (
                <DependencyHint
                  reason={t('binDesigner.lidTexture.thin', { thickness })}
                  actionLabel={t('binDesigner.lidTexture.thicken', { thickness })}
                  onAction={handlers.thicken}
                />
              )}
            </div>
          ))
        }
      />
      {unavailable && (
        <DependencyHint
          actionLabel={t('binDesigner.lid.stackLipOnly')}
          onAction={handlers.keepLipOnly}
        />
      )}
    </section>
  );
}
