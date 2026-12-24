import { FILL_LIGHT, KEY_LIGHT, SKY_LIGHT } from '@/shared/components/preview/previewLights';
import { useThreeColors } from '@/shared/hooks/useThreeColors';

/** The lights of every single-object preview. Must be inside a Canvas. */
export function SceneLighting() {
  const colors = useThreeColors();
  return (
    <>
      <hemisphereLight args={[SKY_LIGHT.color, colors.groundBounce, SKY_LIGHT.intensity]} />
      <directionalLight {...KEY_LIGHT} />
      <directionalLight {...FILL_LIGHT} />
    </>
  );
}
