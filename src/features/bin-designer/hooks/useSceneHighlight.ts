import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { getZoneColor } from '@/features/bin-designer/types/featureColors';
import { sceneHighlight } from '@/shared/utils/color';
import { usePreviewColor } from './usePreviewColor';

/** The highlight for ghosts and markers drawn over one part of the 3D bin. */
export function useSceneHighlight(zone: 'body' | 'lid' = 'body'): string {
  const previewColor = usePreviewColor();
  const zoneColor = useDisplayedDesigner((s) =>
    s.params.featureColors.enabled ? getZoneColor(s.params.featureColors, zone) : null
  );
  return sceneHighlight(zoneColor ?? previewColor);
}
