/** Points or bars cut into the outside of the walls, for grip and looks. */

import { WALL_TEXTURE_WALL_MM } from '@/shared/utils/wallTexturePlan';
import { WALL_PATTERN_SIDES } from '@/features/bin-designer/types';
import { FeatureTip } from '../../FeatureTip';
import { FeatureToggle } from '../FeatureToggle';
import { DependencyHint, FieldLabel, Hint, SideSelector } from '../shared';
import { TextureControls } from '../TextureControls';
import { useWallTextureSection } from './useWallTextureSection';

export function WallTextureSection() {
  const { state, unavailable, handlers, t } = useWallTextureSection();
  const title = t('binDesigner.wallTexture.title');
  const thickness = WALL_TEXTURE_WALL_MM;

  const fitNote = (): string | null => {
    if (state.noSide) return t('binDesigner.wallTexture.noSide');
    if (state.depthMm === null) return null;
    if (state.hasRoom)
      return t('binDesigner.wallTexture.hint', { depth: state.depthMm.toFixed(1) });
    return state.hasHoles ? null : t('binDesigner.wallTexture.noRoom');
  };
  const note = fitNote();

  return (
    <FeatureToggle
      label={title}
      checked={state.texture !== undefined}
      onChange={handlers.toggle}
      // A texture already set stays switchable, so a blocked one can be removed.
      disabledReason={state.texture ? undefined : unavailable}
      badge={<FeatureTip tip="wallTexture" feature={title} />}
      experimental
      primaryControls={
        state.texture &&
        (unavailable ? (
          <Hint>{unavailable}</Hint>
        ) : (
          <div className="space-y-3">
            <TextureControls texture={state.texture} onChange={handlers.write} />
            <div>
              <FieldLabel>{t('binDesigner.wallTexture.sides')}</FieldLabel>
              <SideSelector
                sides={WALL_PATTERN_SIDES.map((side) => ({
                  side,
                  label: t(`binDesigner.overhang.side.${side}`),
                  active: state.sides[side],
                }))}
                onToggle={handlers.toggleSide}
                ariaLabel={t('binDesigner.wallTexture.sides')}
              />
            </div>
            {note && <Hint>{note}</Hint>}
            {state.raisedFromMm !== null && (
              <Hint>
                {t('binDesigner.wallTexture.raised', { from: state.raisedFromMm, thickness })}
              </Hint>
            )}
            {state.tooThin && (
              <DependencyHint
                reason={t('binDesigner.wallTexture.thinWall', { thickness })}
                actionLabel={t('binDesigner.wallTexture.thicken', { thickness })}
                onAction={handlers.thicken}
              />
            )}
            {state.hasHoles && <Hint>{t('binDesigner.wallTexture.holes')}</Hint>}
          </div>
        ))
      }
    />
  );
}
